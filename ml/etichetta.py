"""Auto-etichettatura delle immagini nuove (Municipi 17 e superiori), in aggiunta a quelle già etichettate.

Edifici e trappole vengono dall'unione del modello in uso e di quello precedente, con le quantità massime del
gioco. I muri vengono dal sistema migliore disponibile (modello in uso più modello a celle): sicuri sopra
NET_SURE, dubbi (ignorati) tra NET_ASK e NET_SURE. Le etichette già presenti, comprese quelle corrette a mano,
non si toccano. Le immagini di prova non vengono mai lette.   python etichetta.py [massimo di immagini nuove]
"""
import json
import random
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

from collage import separators
from detect import CAPS, NET_ASK, NET_SURE, NET_WEIGHT, SIZES, Pipeline, apply_caps, fit_grid, merge, wall_scores
from model import WEIGHTS
from synth import ROOT, TILE_W

OUT = ROOT / 'data' / 'real5'
SMALL = {'BM', 'SP', 'GB', 'AB', 'SM', 'SK', 'TN', 'GG'}


def excluded():
    """Immagini riservate alle prove."""
    names = set(json.loads((ROOT / 'ml' / 'holdout.json').read_text()))
    for folder in ('nuove', 'mai_viste'):
        names |= {f.name.removeprefix('basemelon_') for f in (ROOT / 'data' / folder).glob('*.jpg')}
    hand = json.loads((ROOT / 'ml' / 'walls_hand.json').read_text(encoding='utf-8'))
    return names | {k for k, v in hand.items() if not k.startswith('_') and v['uso'] == 'prova'}


def sources():
    """Prima i Municipi più alti (i più rari)."""
    files = [f for d in ('th19_real', 'sites_th17', 'real_raw') for f in sorted((ROOT / 'data' / d).rglob('*.jpg'))]
    level = {f: int(m[1]) for f in files if (m := re.match(r'th(\d+)_', f.name))}
    files = [f for f in files if level.get(f, 0) >= 17]
    random.Random(51).shuffle(files)
    return sorted(files, key=lambda f: -level[f])


def label(image, main, second):
    """(cella in pixel, bersagli, disposizione) oppure None se la griglia non è affidabile."""
    tile = main.find_tile(image)
    raw, passes, merged = [], [], []
    for pipe, evidence in ((main, True), (second, False)):
        if pipe is None:
            continue
        model = pipe.models[0][0]
        runs = []
        for flip in (False, True):
            found = model.run(image, tile, .02, flip)
            raw += found
            if evidence:
                passes.append(found)
            runs.append(([d for d in found if d[3] >= .1], set(model.codes), 1.0))
        merged.append(runs)
    # gli oggetti: voto comune dei modelli (il primo pesa il doppio), con le quantità del gioco
    runs = [(d, codes, 2.0 if i == 0 else 1.0) for i, group in enumerate(merged) for d, codes, _ in group]
    objects = [d for d in merge(runs, tile, .12, CAPS) if d[0] != 'W']
    sure = [d for d in objects if d[3] >= (.25 if d[0] in SMALL else .4)]
    # griglia stimata con oggetti sicuri e muri del primo modello
    walls = [d for d in apply_caps(merge(merged[0], tile, .32)) if d[0] == 'W']
    result = fit_grid(sure + walls, tile)
    if result['fit'] < .68 or len(result['objects']) < 40:
        return None
    if sum(o['type'] != 'W' for o in result['objects']) < 20:      # disegni di soli muri
        return None
    evidence = wall_scores(result['quad'], passes)
    if main.walls:
        evidence = NET_WEIGHT * main.walls.read(image, result['quad'], result['tile']) + (1 - NET_WEIGHT) * evidence
    tile = result['tile']
    k = TILE_W / tile
    good = {o['index'] for o in result['objects'] if o['error'] < .45}
    q = np.array(result['quad'])
    eu, ev = (q[1] - q[0]) / 44, (q[3] - q[0]) / 44
    used = np.zeros((44, 44), bool)
    for o in result['objects']:
        if o['type'] != 'W':
            s = SIZES[o['type']]
            used[o['y']:o['y'] + s, o['x']:o['x'] + s] = True

    def target(code, x, y, ignore):
        return [code, float(x * k), float(y * k), SIZES[code] * TILE_W, ignore]

    targets = [target(d[0], d[1], d[2], 0 if j in good else 1) for j, d in enumerate(sure)]
    layout = [[o['type'], o['x'], o['y']] for o in result['objects'] if o['type'] != 'W' and o['score'] >= .25]
    cells = sorted(((evidence[v, u], u, v) for v in range(44) for u in range(44) if not used[v, u] and evidence[v, u] >= NET_ASK),
                   reverse=True)
    for n, (e, u, v) in enumerate(cells):
        x, y = q[0] + eu * (u + .5) + ev * (v + .5)
        certain = e >= NET_SURE and n < CAPS['W']
        targets.append(target('W', x, y, 0 if certain else 1))
        if certain:
            layout.append(['W', u, v])
    # zone dubbie: rilevazioni deboli lontane da quelle certe (né oggetto né sfondo)
    seen = set()
    for d in sorted(raw, key=lambda d: -d[3]):
        if d[0] == 'W' or d[3] < (.04 if d[0] in SMALL else .15):
            continue
        key = (d[0], round(d[1] / tile * 2), round(d[2] / tile * 2))
        if key in seen or any(abs(d[1] - s[1]) < .5 * tile and abs(d[2] - s[2]) < .4 * tile for s in sure):
            continue
        seen.add(key)
        targets.append(target(d[0], d[1], d[2], 1))
    return tile, targets, layout


def read(name, empty):
    path = OUT / name
    return json.loads(path.read_text()) if path.exists() else empty


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    first = Pipeline(checkpoints=[(WEIGHTS / 'rilevatore.pt', 1.0)],
                     walls=WEIGHTS / 'muri.pt' if (WEIGHTS / 'muri.pt').exists() else None)
    older = WEIGHTS / 'rilevatore_precedente.pt'
    second = Pipeline(checkpoints=[(older, 1.0)]) if older.exists() else None
    labels, layouts = read('labels.json', {}), read('layouts.json', {})
    # già viste: etichettate (anche corrette a mano), tolte perché collage, o scartate in un giro precedente
    seen = {n.removeprefix('fix_').removeprefix('mano_') for n in [*labels, *read('collage.json', {}), *read('scartate.json', [])]}
    skip = excluded()
    files = [f for f in sources() if f.name not in seen and f.name not in skip]
    files = list({f.name: f for f in files}.values())[:int(sys.argv[1]) if len(sys.argv) > 1 else 4000]
    print(f'{len(labels)} già etichettate, {len(files)} immagini nuove da guardare', flush=True)
    added, rejected, start = [], read('scartate.json', []), time.time()

    def save():
        (OUT / 'labels.json').write_text(json.dumps(labels))
        (OUT / 'layouts.json').write_text(json.dumps(layouts))
        (OUT / 'scartate.json').write_text(json.dumps(rejected))
        (OUT / 'nuove.json').write_text(json.dumps(added))

    def load(f):
        try:
            return f, Image.open(f).convert('RGB')
        except Exception:
            return f, None

    with ThreadPoolExecutor(2) as ex:
        for begin in range(0, len(files), 6):
            for f, image in ex.map(load, files[begin:begin + 6]):
                out = None
                if image is not None and image.width >= 640 and not separators(image):     # niente collage
                    out = label(image, first, second)
                if out is not None:
                    tile, targets, layout = out
                    k = TILE_W / tile
                    size = (round(image.width * k), round(image.height * k))
                    if min(size) >= 448:
                        image.resize(size, Image.LANCZOS).save(OUT / f.name, quality=92)
                        labels[f.name], layouts[f.name] = targets, layout
                        added.append(f.name)
                        continue
                rejected.append(f.name)
            if begin % 96 == 0:
                save()
                print(f'{begin}/{len(files)} aggiunte {len(added)} ({(time.time() - start) / 60:.1f} min)', flush=True)
    save()
    print(f'FINE: {len(added)} immagini nuove, {len(labels)} in tutto, {(time.time() - start) / 60:.1f} min', flush=True)


if __name__ == '__main__':
    main()
