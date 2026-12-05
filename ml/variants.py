"""Quale variante è: l'eroe di ogni stendardo, il guardiano nel santuario.

Il rilevatore dice solo "stendardo" o "santuario". Qui ogni oggetto viene confrontato (correlazione normalizzata,
a colori) con le immagini delle sue varianti:
- stendardi: i disegni del pacchetto; si sceglie l'abbinamento migliore sapendo che nello stesso villaggio un eroe
  non può stare in due stendardi;
- santuario: la base di pietra è sempre uguale, cambia la figura sopra. I modelli sono ritagli veri (mediana di più
  screenshot di allenamento) in data/varianti/guardian/<guardiano>.png, a 32 pixel per cella. Un guardiano senza
  modello non può essere riconosciuto: il punteggio resta basso e viene segnato incerto.
Il risultato va in o["variant"]; o["variant_doubt"] segnala quelli incerti.
"""
import itertools
from typing import NamedTuple

import numpy as np
import torch
from PIL import Image

from synth import ROOT, SPR

CELL = 32                                  # la finestra viene portata a questa larghezza di cella
SIZE = (128, 128)                          # dimensione delle trasformate: copre la finestra senza giri


class Kind(NamedTuple):
    footprint: int      # lato in celle
    folder: object      # un'immagine RGBA per variante
    widths: object      # immagine -> larghezze da provare, in pixel a CELL per cella
    top: float          # parte alta del modello usata nel confronto
    box: tuple          # finestra attorno al centro della base, in celle
    sure: float         # sotto questo punteggio la variante è incerta
    margin: float       # e anche con un distacco inferiore dalla seconda


KINDS = {
    # degli stendardi si confronta la bandiera: sotto è più spesso coperta. Soglie scelte sulle 32 prove di data/mai_viste
    'HB': Kind(2, SPR / 'army-buildings' / 'hero-banner',
               lambda image: [round(2 * CELL * f) for f in (.46, .50, .54, .58, .62, .66)], .62, (-1.4, -2.2, 1.4, 1.0), .5, .1),
    # i modelli sono già alla scala giusta: si prova solo l'errore di stima della griglia. La finestra ha margine
    # in alto: il tronco del Logger è alto e con la griglia stimata un po' più in basso uscirebbe
    'GU': Kind(3, ROOT / 'data' / 'varianti' / 'guardian',
               lambda image: [round(image.width * f) for f in (.92, .96, 1.0, 1.04, 1.08)], 1.0, (-2.0, -3.1, 2.0, 0.9), .5, .1),
}
_banks = {}


def bank(kind, device):
    """Modelli pronti: nomi, trasformate di immagine e maschera, numero di punti, energia, dimensioni. None se mancano."""
    key = kind, device
    if key not in _banks:
        spec, names, parts = KINDS[kind], [], []
        for f in sorted(spec.folder.glob('*.png')):
            full = Image.open(f).convert('RGBA')
            full = full.crop(full.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox())
            for w in spec.widths(full):
                h = round(w * full.height / full.width)
                a = np.array(full.resize((w, h), Image.LANCZOS))[:round(h * spec.top)]
                a = torch.from_numpy(a).permute(2, 0, 1).float().to(device) / 255
                mask = (a[3] > .9).float()
                n = mask.sum()
                zero = (a[:3] - (a[:3] * mask).sum((1, 2), keepdim=True) / n) * mask
                names.append(f.stem)
                parts.append((torch.fft.rfft2(zero, s=SIZE).conj(), torch.fft.rfft2(mask, s=SIZE).conj(), n,
                              (zero ** 2).sum(), a.shape[1], a.shape[2]))
        _banks[key] = (names, torch.stack([p[0] for p in parts]), torch.stack([p[1] for p in parts]),
                       torch.stack([p[2] for p in parts]), torch.stack([p[3] for p in parts]),
                       [(p[4], p[5]) for p in parts]) if parts else None
    return _banks[key]


def match(kind, window, device):
    """Punteggio migliore di ogni variante dentro la finestra: {nome: punteggio}."""
    names, zero, mask, n, energy, shapes = bank(kind, device)
    x = torch.from_numpy(np.array(window)).permute(2, 0, 1).float().to(device) / 255
    h, w = x.shape[1:]
    fi, fi2 = torch.fft.rfft2(x, s=SIZE), torch.fft.rfft2(x ** 2, s=SIZE)
    num = torch.fft.irfft2((fi[None] * zero).sum(1), s=SIZE)
    s1 = torch.fft.irfft2(fi[None] * mask[:, None], s=SIZE)
    s2 = torch.fft.irfft2(fi2[None] * mask[:, None], s=SIZE)
    var = (s2 - s1 ** 2 / n[:, None, None, None]).sum(1)
    var = torch.maximum(var, n[:, None, None] * .004)
    score = num / torch.sqrt(var * energy[:, None, None])
    best = {}
    for i, (th, tw) in enumerate(shapes):
        value = float(score[i, :h - th + 1, :w - tw + 1].max())
        best[names[i]] = max(value, best.get(names[i], -1.0))
    return best


def window(image, quad, o, kind):
    """La zona dell'immagine attorno all'oggetto, portata a CELL pixel per cella."""
    spec = KINDS[kind]
    tile = abs(quad[1][0] - quad[3][0]) / 44
    half = spec.footprint / 2
    cx, cy = (quad[0][i] + (quad[1][i] - quad[0][i]) * (o['x'] + half) / 44 + (quad[3][i] - quad[0][i]) * (o['y'] + half) / 44
              for i in (0, 1))
    box = (cx + spec.box[0] * tile, cy + spec.box[1] * tile, cx + spec.box[2] * tile, cy + spec.box[3] * tile)
    size = (round((spec.box[2] - spec.box[0]) * CELL), round((spec.box[3] - spec.box[1]) * CELL))
    # prima un ritaglio a pixel interi con margine (accetta anche oggetti sul bordo dell'immagine),
    # poi il ridimensionamento sul riquadro esatto
    left, top = int(np.floor(box[0])) - 4, int(np.floor(box[1])) - 4
    patch = image.crop((left, top, int(np.ceil(box[2])) + 4, int(np.ceil(box[3])) + 4))
    return patch.resize(size, Image.BICUBIC, box=(box[0] - left, box[1] - top, box[2] - left, box[3] - top))


def assign(scores):
    """Una variante per stendardo, la somma dei punteggi più alta; solo "empty" può ripetersi."""
    names = list(scores[0])
    # bastano le quattro migliori di ciascuno: le combinazioni restano poche
    options = [sorted(names, key=lambda k: -s[k])[:5] + ['empty'] for s in scores]
    best = None
    for choice in itertools.product(*options):
        heroes = [c for c in choice if c != 'empty']
        if len(heroes) != len(set(heroes)):
            continue
        total = sum(s[c] for s, c in zip(scores, choice))
        if best is None or total > best[0]:
            best = total, choice
    return list(best[1])


def mark(o, scores, name, kind):
    """Scrive la variante scelta; è incerta se il punteggio è basso o se un'altra è quasi altrettanto buona (o
    migliore: succede quando la regola "un eroe solo" ha scelto diversamente dalla prima ipotesi)."""
    spec = KINDS[kind]
    others = [v for k, v in scores.items() if k != name]
    o['variant'] = name
    o['variant_score'] = round(scores[name], 3)
    o['variant_doubt'] = bool(scores[name] < spec.sure or (others and scores[name] - max(others) < spec.margin))


def identify(image, result, device=None):
    """Aggiunge "variant", "variant_score" e "variant_doubt" a stendardi e santuario di un risultato di detect()."""
    if not result['quad']:
        return result
    device = device or ('cuda' if torch.cuda.is_available() else 'cpu')
    for kind in KINDS:
        found = sorted((o for o in result['objects'] if o['type'] == kind), key=lambda o: -o.get('score', 0))[:6]
        if not found or bank(kind, device) is None:
            continue
        scores = [match(kind, window(image, result['quad'], o, kind), device) for o in found]
        names = assign(scores) if kind == 'HB' else [max(s, key=s.get) for s in scores]
        for o, s, name in zip(found, scores, names):
            mark(o, s, name, kind)
    return result
