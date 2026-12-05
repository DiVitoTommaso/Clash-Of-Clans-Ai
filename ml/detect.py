"""Riconoscimento: più modelli (+ specchio), scala automatica, vincoli di gioco, aggancio alla griglia 44x44."""
import cmath
import json
import math
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image

from model import WEIGHTS, Detector, peaks
from synth import CATALOG, CLASSES, RATIO, TILE_W

GRID = 44
# due rilevazioni sono lo stesso oggetto se distano meno di SAME*cella*(lato1+lato2). Due oggetti che si
# toccano distano 0.354*cella*(lato1+lato2): la soglia deve restare ben sotto, o i muri vicini si cancellano
SAME = .25
# muri e trappole sono piccoli e il modello li dà con poca sicurezza: basta meno per accettarli
THRESHOLDS = {'W': .12, **{c: .18 for c in ('BM', 'SP', 'GB', 'AB', 'SM', 'SK', 'TN', 'GG')}}
MAX_PIXELS = 3_600_000   # limite per stare nella memoria di una GPU piccola
WEAK_WALL = .06   # un muro così incerto vale solo se continua una fila di muri già accettati
# zone dubbie ("?" nel visualizzatore). Soglie scelte sulle tre immagini di prova con la v4
SURE_WALL = .45    # un muro messo con meno sicurezza è segnato come dubbio
ASK_WALL = .06     # una cella libera con almeno questo indizio di muro viene chiesta all'utente
SURE_OBJECT = .45  # per gli edifici e le trappole; soglia non misurata
# con il modello a celle: indizio = NET_WEIGHT * modello a celle + (1 - NET_WEIGHT) * rilevatore.
# Valori scelti sulle tre immagini di prova (a rotazione: precisione 0.942, richiamo 0.944)
NET_WEIGHT, NET_WALL, NET_SURE, NET_ASK = .8, .2, .45, .05
EVIDENCE = .02     # soglia minima delle rilevazioni che contano come indizio di muro
SIZES = {code: spec[0] for code, spec in CLASSES.items()}
# trappole che chi attacca non vede (la giga bomba, GG, è visibile anche in attacco)
HIDDEN_TRAPS = {e['codice'] for e in CATALOG if e.get('nascosta')}
UNIQUE = {e['codice'] for e in CATALOG if e.get('unico')}
ALTERNATIVE = .12   # sicurezza minima per ripiegare sulla seconda classe quando la prima è al completo


# quantità massima di ogni oggetto in un villaggio (catalogo.json, campo "limite")
CAPS = {e['codice']: e['limite'] for e in CATALOG if e.get('limite')}


class Recognizer:
    """Un singolo modello."""

    def __init__(self, checkpoint=None, device=None):
        self.device = device or ('cuda' if torch.cuda.is_available() else 'cpu')
        data = torch.load(checkpoint or WEIGHTS / 'rilevatore.pt', map_location=self.device, weights_only=True)
        self.codes, self.step = data['codes'], data.get('step')
        self.net = Detector(len(self.codes), width=data.get('width', 96), arch=data.get('arch', 'resnet18'))
        self.net.load_state_dict(data['model'])
        self.net.to(self.device).eval()

    @torch.no_grad()
    def run(self, image, tile, threshold, flip=False):
        """tile: larghezza di una cella nell'immagine. Restituisce (classe, x, y, punteggio) in pixel originali."""
        k = TILE_W / tile
        w, h = max(64, round(image.width * k)), max(64, round(image.height * k))
        small = image.resize((w, h), Image.BILINEAR)
        if flip:
            small = small.transpose(Image.FLIP_LEFT_RIGHT)
        x = torch.from_numpy(np.array(small)).permute(2, 0, 1)[None].float() / 255
        x = F.pad(x, (0, -w % 32, 0, -h % 32), value=.4).to(self.device)
        with torch.autocast('cuda', enabled=self.device == 'cuda'):
            out = self.net(x)[0]
        return [(self.codes[c], ((w - px) if flip else px) / k, py / k, s)
                for c, px, py, s in peaks(out, threshold) if px < w and py < h]


def suppress(found, tile):
    """Un solo oggetto per posizione, anche tra classi diverse."""
    keep = []
    taken = np.empty((len(found), 3))   # x, y/rapporto, lato degli oggetti già tenuti
    for d in sorted(found, key=lambda d: -d[3]):
        x, y, size = d[1], d[2] / RATIO, SIZES[d[0]]
        t = taken[:len(keep)]
        if not np.any((t[:, 0] - x) ** 2 + (t[:, 1] - y) ** 2 < (SAME * tile * (size + t[:, 2])) ** 2):
            taken[len(keep)] = x, y, size
            keep.append(d)
    return keep


def merge(runs, tile, threshold, caps=None):
    """Fonde le rilevazioni di più passate: ogni passata vota la classe di un oggetto.

    runs: lista di (rilevazioni, classi note a quel modello, peso).
    caps: quantità massime per classe. Se la classe preferita di un oggetto è già al completo, si usa la
    seconda ipotesi del modello invece di scartarlo (o di metterne più di quante il gioco ne permetta).
    """
    pool = sorted(((s, code, x, y, i) for i, (found, _, _) in enumerate(runs) for code, x, y, s in found), reverse=True)
    clusters = []
    centres = np.empty((len(pool), 3))
    for s, code, x, y, i in pool:
        size = SIZES[code]
        t = centres[:len(clusters)]
        near = np.flatnonzero((t[:, 0] - x) ** 2 + (t[:, 1] - y / RATIO) ** 2 < (SAME * tile * (size + t[:, 2])) ** 2)
        if len(near):
            clusters[near[0]]['votes'].setdefault(code, {}).setdefault(i, (s, x, y))
        else:
            centres[len(clusters)] = x, y / RATIO, size
            clusters.append({'votes': {code: {i: (s, x, y)}}})
    ranked = []                       # per ogni oggetto, le classi possibili dalla più sicura
    for c in clusters:
        options = []
        for code, votes in c['votes'].items():
            known = sum(w for _, codes, w in runs if code in codes)
            total = sum(runs[i][2] * v[0] for i, v in votes.items())
            x = sum(runs[i][2] * v[0] * v[1] for i, v in votes.items()) / total
            y = sum(runs[i][2] * v[0] * v[2] for i, v in votes.items()) / total
            options.append((total / known, code, x, y))
        ranked.append(sorted(options, key=lambda o: -o[0]))
    enough = lambda o: o[0] >= min(threshold, THRESHOLDS.get(o[1], threshold))
    kept = suppress([(r[0][1], r[0][2], r[0][3], min(1.0, r[0][0])) for r in ranked if enough(r[0])], tile)
    if caps is None:
        return kept
    # assegnazione con le quantità: prima gli oggetti più sicuri, che occupano il posto nella loro classe
    chosen = {(d[1], d[2]) for d in kept}
    count, out = {}, []
    for options in sorted((r for r in ranked if (r[0][2], r[0][3]) in chosen), key=lambda r: -r[0][0]):
        for k, (score, code, x, y) in enumerate(options):
            if k and score < min(ALTERNATIVE, THRESHOLDS.get(code, ALTERNATIVE)):
                continue
            if count.get(code, 0) < caps.get(code, 12):
                count[code] = count.get(code, 0) + 1
                out.append((code, x, y, min(1.0, score)))
                break
    return out


def apply_caps(found):
    count, keep = {}, []
    for d in sorted(found, key=lambda d: -d[3]):
        count[d[0]] = count.get(d[0], 0) + 1
        if count[d[0]] <= CAPS.get(d[0], 12):
            keep.append(d)
    return keep


def grow_walls(found, weak, tile, low=WEAK_WALL):
    """Completa le file di muri: un candidato debole è accettato se confina con un muro già accettato.

    weak: rilevazioni grezze (anche ripetute) a soglia bassa. Restituisce found più i muri aggiunti.
    """
    result = fit_grid(found, tile)
    if not result['quad']:
        return found
    q = np.array(result['quad'])
    to_cells = np.linalg.inv(np.column_stack([(q[1] - q[0]) / GRID, (q[3] - q[0]) / GRID]))
    used = np.zeros((GRID, GRID), bool)
    front = []
    for o in result['objects']:
        size = SIZES[o['type']]
        used[o['y']:o['y'] + size, o['x']:o['x'] + size] = True
        if o['type'] == 'W':
            front.append((o['x'], o['y']))
    candidates = {}
    for code, x, y, score in weak:
        if code != 'W' or score < low:
            continue
        g = to_cells @ (np.array([x, y]) - q[0])
        u, v = (int(c) for c in np.floor(g))
        if 0 <= u < GRID and 0 <= v < GRID and max(abs(g[0] - u - .5), abs(g[1] - v - .5)) < .4:
            if (u, v) not in candidates or score > candidates[u, v][3]:
                candidates[u, v] = (code, x, y, score)
    added = []
    while front:
        u, v = front.pop()
        for cell in ((u + 1, v), (u - 1, v), (u, v + 1), (u, v - 1)):
            if cell in candidates and not used[cell[1], cell[0]]:
                used[cell[1], cell[0]] = True
                added.append(candidates[cell])
                front.append(cell)
    return found + added


def merge_walls(result, evidence, threshold=NET_WALL):
    """Rimette i muri decidendo cella per cella: è muro ogni cella libera con indizio combinato sopra soglia.

    evidence: matrice 44x44 [y, x] che unisce modello a celle e rilevatore.
    """
    if not result['quad']:
        return result
    others = [o for o in result['objects'] if o['type'] != 'W']
    used = np.zeros((GRID, GRID), bool)
    for o in others:
        size = SIZES[o['type']]
        used[o['y']:o['y'] + size, o['x']:o['x'] + size] = True
    walls = [{'type': 'W', 'x': x, 'y': y, 'score': round(float(evidence[y, x]), 3)}
             for y in range(GRID) for x in range(GRID) if not used[y, x] and evidence[y, x] >= threshold]
    walls = sorted(walls, key=lambda o: -o['score'])[:CAPS['W']]
    return {**result, 'objects': others + walls}


def wall_scores(quad, passes):
    """Indizio di muro per cella, matrice 44x44 [y, x]: media tra le passate del punteggio più alto nella cella."""
    q = np.array(quad)
    to_cells = np.linalg.inv(np.column_stack([(q[1] - q[0]) / GRID, (q[3] - q[0]) / GRID]))
    scores = np.zeros((len(passes), GRID, GRID))
    for i, found in enumerate(passes):
        for code, x, y, s in found:
            if code == 'W':
                g = to_cells @ (np.array([x, y]) - q[0])
                u, v = (int(c) for c in np.floor(g))
                if 0 <= u < GRID and 0 <= v < GRID:
                    scores[i, v, u] = max(scores[i, v, u], s)
    return scores.mean(0)


def mark_doubts(result, scores, sure=SURE_WALL, ask=ASK_WALL):
    """Segna cosa è incerto.

    Aggiunge "doubt" agli oggetti messi con poca sicurezza e result["doubts"]: le celle libere che potrebbero
    essere un muro (nascosto, coperto o troppo incerto per metterlo).
    """
    used = np.zeros((GRID, GRID), bool)
    for o in result['objects']:
        size = SIZES[o['type']]
        used[o['y']:o['y'] + size, o['x']:o['x'] + size] = True
        if o['type'] == 'W':
            o['score'] = round(float(scores[o['y'], o['x']]), 3)
        o['doubt'] = bool(o['score'] < (sure if o['type'] == 'W' else SURE_OBJECT))
    result['doubts'] = [{'x': x, 'y': y, 'score': round(float(scores[y, x]), 3)}
                        for y in range(GRID) for x in range(GRID) if not used[y, x] and scores[y, x] >= ask]
    return result


class Pipeline:
    """Il modello principale sceglie la scala; poi tutti i modelli votano, anche sull'immagine specchiata."""

    def __init__(self, device=None, checkpoints=None, walls=None):
        """walls: pesi del modello a celle per i muri; con i modelli predefiniti lo si usa se presente."""
        if walls is None and checkpoints is None and (WEIGHTS / 'muri.pt').exists():
            walls = WEIGHTS / 'muri.pt'
        if checkpoints is None:
            # un modello solo: nelle misure le unioni non miglioravano
            current = WEIGHTS / 'rilevatore.pt'
            checkpoints = [(current, 1.0)] if current.exists() else []
        if not checkpoints:
            raise FileNotFoundError('nessun modello in ml/weights')
        self.models = [(Recognizer(p, device), w) for p, w in checkpoints]
        self.step = self.models[0][0].step
        self.walls = None
        if walls:
            from wallnet import WallReader
            self.walls = WallReader(walls, device)

    @staticmethod
    def clamp(image, tile):
        """La cella più piccola che si può analizzare senza superare il limite di pixel."""
        return max(tile, TILE_W / math.sqrt(MAX_PIXELS / (image.width * image.height)))

    def find_tile(self, image, coarse=(32, 38, 44, 50, 56, 64, 74), fine=(.9, .95, 1.05, 1.1)):
        """Vince la scala con più rilevazioni sicure che si allineano a una griglia."""
        primary = self.models[0][0]
        tried = {}

        def attempt(tile):
            tile = self.clamp(image, tile)
            if tile not in tried:
                found = suppress(primary.run(image, tile, .35), tile)
                result = fit_grid(found, tile, (97, 3))
                # contano solo gli oggetti che trovano posto in griglia: i doppioni non premiano una scala
                tried[tile] = sum(o['score'] for o in result['objects']) * result['fit'] ** 2

        for n in coarse:
            attempt(image.width / n)
        best = max(tried, key=tried.get)
        for factor in fine:
            attempt(best * factor)
        return max(tried, key=tried.get)

    def search(self, image, threshold=.32, tta=True, traps=True):
        """traps=False: schermata d'attacco, dove le trappole nascoste non si vedono; trovarne sarebbe un errore."""
        tile = self.find_tile(image)
        runs, weak, passes = [], [], []
        for model, weight in self.models:
            for flip in ((False, True) if tta else (False,)):
                raw = model.run(image, tile, min(.1, WEAK_WALL, EVIDENCE), flip)
                if not traps:
                    raw = [d for d in raw if d[0] not in HIDDEN_TRAPS]
                weak += raw
                passes.append(raw)
                runs.append(([d for d in raw if d[3] >= .1], set(model.codes), weight))
        found = apply_caps(grow_walls(merge(runs, tile, threshold, CAPS), weak, tile))
        result = fit_grid(found, tile)
        if result['quad']:
            result['evidence'] = wall_scores(result['quad'], passes)
            mark_doubts(result, result['evidence'])
        return tile, found, result

    def detect(self, image, traps=True):
        image = image.convert('RGB')
        result = self.search(image, traps=traps)[2]
        evidence = result.pop('evidence', None)
        if self.walls and result['quad']:
            probability = self.walls.read(image, result['quad'], result['tile'])
            evidence = NET_WEIGHT * probability + (1 - NET_WEIGHT) * evidence
            result = mark_doubts(merge_walls(result, evidence), evidence, NET_SURE, NET_ASK)
        from varianti import identify              # quale eroe c'è negli stendardi, quale guardiano nel santuario
        return identify(image, result, self.models[0][0].device)


def centre_shift(start, size, weight):
    """Spostamento che tiene più oggetti dentro la mappa; a parità, il villaggio sta al centro.

    Un falso rilevamento lontano non deve trascinare fuori mappa il resto del villaggio.
    """
    shifts = np.arange(math.floor(-start.max()) - 1, math.ceil(GRID - start.min()) + 2)
    placed = start[None] + shifts[:, None]
    inside = (np.round(placed) >= 0) & (np.round(placed) + size[None] <= GRID)
    score = inside @ weight
    best = shifts[score >= score.max() - 1e-9]
    kept = inside[np.flatnonzero(shifts == best[len(best) // 2])[0]]
    middle = round(float((GRID - (start + size)[kept].max() - start[kept].min()) / 2))
    return middle if middle in best else int(best[np.argmin(np.abs(best - middle))])


def fit_grid(found, tile, steps=(193, 11)):
    """Stima passo e origine della griglia dai centri, poi assegna le celle senza sovrapposizioni."""
    if len(found) < 3:
        return {'objects': [], 'quad': None, 'tile': tile, 'fit': 0.0}
    xs = np.array([d[1] for d in found])
    ys = np.array([d[2] for d in found])
    half = np.array([SIZES[d[0]] / 2 for d in found])
    weight = np.array([d[3] * (2 if d[0] == 'W' else 1) for d in found])
    cx, cy = xs.mean(), ys.mean()
    # tutte le coppie (passo, rapporto) in un colpo solo
    widths, ratios = np.meshgrid(tile * np.linspace(.88, 1.12, steps[0]), np.linspace(.725, .775, steps[1]), indexing='ij')
    widths, ratios = widths.ravel()[:, None], ratios.ravel()[:, None]
    a, b = (xs - cx) / (widths / 2), (ys - cy) / (widths * ratios / 2)
    pu = np.exp(2j * np.pi * ((a + b) / 2 - half)) @ weight
    pv = np.exp(2j * np.pi * ((b - a) / 2 - half)) @ weight
    qualities = (np.abs(pu) + np.abs(pv)) / (2 * weight.sum())
    i = int(np.argmax(qualities))
    quality, tw, ratio = float(qualities[i]), float(widths[i, 0]), float(ratios[i, 0])
    u, v = (a[i] + b[i]) / 2, (b[i] - a[i]) / 2
    off_u, off_v = cmath.phase(pu[i]) / (2 * math.pi), cmath.phase(pv[i]) / (2 * math.pi)
    fu, fv = u - half - off_u, v - half - off_v   # angolo continuo di ogni oggetto, in celle
    # origine assoluta ignota: si centra il villaggio nella mappa
    shift_u, shift_v = centre_shift(fu, 2 * half, weight), centre_shift(fv, 2 * half, weight)
    used = np.zeros((GRID, GRID), bool)
    objects = []
    for i in sorted(range(len(found)), key=lambda i: -found[i][3]):
        code, score = found[i][0], found[i][3]
        size = SIZES[code]
        gx, gy = fu[i] + shift_u, fv[i] + shift_v
        options = sorted(((math.hypot(x - gx, y - gy), x, y)
                          for x in range(round(gx) - 1, round(gx) + 2) for y in range(round(gy) - 1, round(gy) + 2)))
        for dist, x, y in options:
            if dist <= 1.1 and 0 <= x <= GRID - size and 0 <= y <= GRID - size and not used[y:y + size, x:x + size].any():
                used[y:y + size, x:x + size] = True
                objects.append({'type': code, 'x': int(x), 'y': int(y), 'score': round(float(score), 3),
                                'index': i, 'error': round(float(math.hypot(x - gx, y - gy)), 3)})
                break

    def pixel(gx, gy):
        a, b = gx - shift_u + off_u, gy - shift_v + off_v
        return [float(cx + (a - b) * tw / 2), float(cy + (a + b) * tw * ratio / 2)]

    return {'objects': objects, 'quad': [pixel(0, 0), pixel(GRID, 0), pixel(GRID, GRID), pixel(0, GRID)],
            'tile': tw, 'fit': quality, 'dropped': len(found) - len(objects)}
