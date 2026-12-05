"""Cerca negli screenshot TH19 un edificio di cui si ha solo un ritaglio vero (data/crops/<classe>_*.png).

Serve quando i disegni disponibili non somigliano a quello in gioco: il modello non lo trova e quindi le etichette
automatiche lo saltano. Se ne cercano fino a due per immagine.
python find_crop.py cerca CLASSE uscita.json foglio.jpg
python find_crop.py applica CLASSE uscita.json soglia
"""
import json
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw

from find_missing import DATA, HALF, TOP, load, tensor
from find_rt import best_match, only, village
from synth import CLASSES, REAL_TILE, ROOT, TILE_W

FACTORS = (.92, .96, 1.0, 1.04, 1.08)
COPIES = 2


def templates(code, device):
    out = []
    for f in sorted((ROOT / 'data' / 'crops').glob(f'{code}_*.png')):
        full = Image.open(f).convert('RGBA')
        for factor in FACTORS:
            bw = full.width / REAL_TILE * HALF * factor
            bh = bw * full.height / full.width
            part = full.resize((round(bw), round(bh)), Image.LANCZOS).crop((0, 0, round(bw), round(bh * TOP)))
            a = torch.from_numpy(np.array(part)).permute(2, 0, 1).float().to(device) / 255
            mask = (a[3] > .9).float()
            n = mask.sum()
            zero = (a[:3] - (a[:3] * mask).sum((1, 2), keepdim=True) / n) * mask
            out.append((f'{f.stem}|{factor}', bw, bh, mask, zero, n, float((zero ** 2).sum())))
    return out


def search(code, out, sheet_path):
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    labels = json.loads((DATA / 'labels.json').read_text())
    names = only(sorted(n for n in labels if n.removeprefix('fix_').removeprefix('mano_').startswith('th19')))
    if not names:
        Path(out).write_text('[]')
        return print('nessuna immagine da controllare')
    bank = templates(code, device)
    results = []
    for i, name in enumerate(names):
        x = tensor(load(DATA / name), device)
        crowd = village(x.shape[1:], [[t[0], t[1] / 2, t[2] / 2] for t in labels[name]], device, HALF)
        for _ in range(COPIES):
            m = best_match(x, bank, crowd)
            if not m or m[0] < 0:
                break
            score, sprite, cx, cy, _ = m
            results.append({'name': name, 'score': score, 'sprite': sprite, 'x': cx * 2, 'y': cy * 2})
            # la seconda copia va cercata altrove
            r = int(2 * HALF)
            crowd[max(0, int(cy) - r):int(cy) + r, max(0, int(cx) - r):int(cx) + r] = 0
        if i % 20 == 0:
            print(f'{i}/{len(names)}', flush=True)
    Path(out).write_text(json.dumps(results))
    ranked = sorted(results, key=lambda r: -r['score'])
    scores = [r['score'] for r in ranked]
    print('immagini', len(names), 'candidati', len(ranked), 'percentili',
          np.percentile(scores, [10, 25, 50, 75, 90]).round(3).tolist())
    print('candidati sopra soglia', {t: sum(s >= t for s in scores) for t in (.4, .45, .5, .55, .6, .65, .7)})
    side = int(CLASSES[code][0] * TILE_W * 1.5)
    sheet = Image.new('RGB', (12 * 150, ((len(ranked) + 11) // 12) * 164), (0, 0, 0))
    draw = ImageDraw.Draw(sheet)
    for k, r in enumerate(ranked):
        x, y = r['x'], r['y']
        crop = Image.open(DATA / r['name']).crop((int(x - side / 2), int(y - side * .68), int(x + side / 2), int(y + side * .32)))
        px, py = k % 12 * 150, k // 12 * 164
        sheet.paste(crop.resize((148, 148)), (px, py + 14))
        draw.text((px + 2, py + 2), f"{k} {r['score']:.2f}", fill=(255, 255, 0))
    sheet.save(sheet_path, quality=90)
    print('FINE', flush=True)


def apply(code, path, threshold):
    results = json.loads(Path(path).read_text())
    labels = json.loads((DATA / 'labels.json').read_text())
    size = CLASSES[code][0]
    # le etichette certe già presenti restano; quelle dubbie della stessa classe si rifanno da capo
    for name in {r['name'] for r in results}:
        labels[name] = [t for t in labels[name] if not (t[0] == code and t[4])]
    added = removed = doubtful = shaded = 0
    for r in results:
        name, x, y = r['name'], r['x'], r['y']
        # le etichette dentro il rombo dell'edificio
        inside = lambda t: abs(t[1] - x) / (size * .43 * TILE_W) + abs(t[2] - y) / (size * .32 * TILE_W) <= 1
        if r['score'] >= threshold:
            if any(t[0] == code and not t[4] and abs(t[1] - x) < 1.5 * TILE_W and abs(t[2] - y) < TILE_W for t in labels[name]):
                continue
            before = len(labels[name])
            labels[name] = [t for t in labels[name] if not inside(t)]
            removed += before - len(labels[name])
            labels[name].append([code, x, y, size * TILE_W, 0])
            added += 1
            if code == 'PK':
                # la colonna della torre copre quello che sta dietro: i "muri" visti lì non sono affidabili
                for t in labels[name]:
                    if t[0] == 'W' and not t[4] and abs(t[1] - x) < .7 * TILE_W and -2.8 * TILE_W < t[2] - y < -.7 * TILE_W:
                        t[4] = 1
                        shaded += 1
        elif r['score'] >= threshold - .06 and not any(t[0] != 'W' and not t[4] and inside(t) for t in labels[name]):
            labels[name].append([code, x, y, size * TILE_W, 1])
            doubtful += 1
    (DATA / 'labels.json').write_text(json.dumps(labels))
    print(f'FINE {code}: {added} aggiunte, {removed} etichette in conflitto tolte, {doubtful} segnate dubbie, {shaded} muri dietro la torre resi dubbi')


if __name__ == '__main__':
    if sys.argv[1] == 'cerca':
        search(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        apply(sys.argv[2], sys.argv[3], float(sys.argv[4]))
