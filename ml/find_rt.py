"""Cerca la torre della vendetta (in tutte le sue forme) negli screenshot etichettati e corregge le etichette.

Le etichette automatiche la scambiavano per torre infernale, tesla o torre incantesimi. La si trova per
confronto diretto con le immagini note (correlazione normalizzata sulla parte alta: cupola e canne).

python find_rt.py cerca uscita.json foglio.jpg
python find_rt.py applica uscita.json soglia
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw

from synth import ROOT, SPR, TILE_W

DATA = ROOT / 'data' / 'real5'
FACTORS = (.74, .78, .82)      # misurato sugli screenshot: circa .78
TOP = .62          # frazione alta dello sprite usata per il confronto (la base è spesso coperta)


def only(names):
    """Se la variabile d'ambiente SOLO indica un elenco (json), si guardano soltanto quelle immagini."""
    listed = os.environ.get('SOLO')
    if not listed:
        return names
    keep = set(json.loads(Path(listed).read_text()))
    return [n for n in names if n in keep]


def templates(device):
    out = []
    for stage in ('normal', 'stage-1', 'stage-2', 'stage-3'):
        for f in sorted((SPR / 'defenses' / 'revenge-tower' / stage).glob('*.png')):
            full = Image.open(f).convert('RGBA')
            full = full.crop(full.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox())
            for factor in FACTORS:
                bw = 3 * TILE_W * factor
                bh = bw * full.height / full.width
                part = full.resize((round(bw), round(bh)), Image.LANCZOS).crop((0, 0, round(bw), round(bh * TOP)))
                a = torch.from_numpy(np.array(part)).permute(2, 0, 1).float().to(device) / 255
                mask = (a[3] > .9).float()
                n = mask.sum()
                rgb = a[:3]
                zero = (rgb - (rgb * mask).sum((1, 2), keepdim=True) / n) * mask
                out.append((f'{stage}/{f.stem}', bw, bh, mask, zero, n, float((zero ** 2).sum())))
    return out


def village(shape, labels, device, tile=TILE_W):
    """Quanti oggetti etichettati ci sono attorno a ogni pixel: fuori dal villaggio sono pochi o nessuno."""
    h, w = shape
    points = torch.zeros(1, 1, h, w, device=device)
    for t in labels:
        x, y = int(t[1]), int(t[2])
        if 0 <= x < w and 0 <= y < h:
            points[0, 0, y, x] += 1
    side = int(5 * tile) | 1
    return torch.nn.functional.avg_pool2d(points, side, 1, side // 2)[0, 0] * side * side


def best_match(image, bank, crowd):
    _, h, w = image.shape
    size = (h + 128, w + 128)
    fi = torch.fft.rfft2(image, s=size)
    fi2 = torch.fft.rfft2(image ** 2, s=size)
    found = []
    for name, bw, bh, mask, zero, n, energy in bank:
        th, tw = mask.shape
        if th >= h or tw >= w:
            continue
        ft = torch.fft.rfft2(zero, s=size).conj()
        fm = torch.fft.rfft2(mask, s=size).conj()
        num = torch.fft.irfft2((fi * ft).sum(0), s=size)
        s1 = torch.fft.irfft2(fi * fm, s=size)
        s2 = torch.fft.irfft2(fi2 * fm, s=size)
        var = (s2 - s1 ** 2 / n).sum(0).clamp(min=float(n) * .004)
        ncc = (num / torch.sqrt(var * energy))[:h - th + 1, :w - tw + 1]
        # il centro della torre deve cadere dentro il villaggio
        cy = (torch.arange(ncc.shape[0], device=ncc.device) + int(bh - min(bw * .375, bh / 2))).clamp(0, h - 1)
        cx = (torch.arange(ncc.shape[1], device=ncc.device) + int(bw / 2)).clamp(0, w - 1)
        ncc = torch.where(crowd[cy][:, cx] >= 8, ncc, torch.full_like(ncc, -1.0))
        score, at = ncc.flatten().max(0)
        y, x = divmod(int(at), ncc.shape[1])
        found.append((float(score), name, x + bw / 2, y + bh - min(bw * .375, bh / 2), bw))
    return max(found) if found else None


def search(out, sheet_path):
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    bank = templates(device)
    labels = json.loads((DATA / 'labels.json').read_text())
    names = only(sorted(n for n in labels if n.removeprefix('fix_').removeprefix('mano_').startswith(('th18', 'th19'))))
    if not names:
        Path(out).write_text('{}')
        return print('nessuna immagine da controllare')
    results = {}
    for i, name in enumerate(names):
        image = torch.from_numpy(np.array(Image.open(DATA / name).convert('RGB'))).permute(2, 0, 1).float().to(device) / 255
        match = best_match(image, bank, village(image.shape[1:], labels[name], device))
        if match:
            score, stage, x, y, bw = match
            near = [t[0] for t in labels[name] if t[0] != 'W' and not t[4] and abs(t[1] - x) < 1.1 * TILE_W and abs(t[2] - y) < TILE_W]
            results[name] = {'score': score, 'stage': stage, 'x': x, 'y': y, 'factor': bw / (3 * TILE_W), 'near': near}
        if i % 100 == 0:
            print(f'{i}/{len(names)}', flush=True)
    Path(out).write_text(json.dumps(results))
    ranked = sorted(results.items(), key=lambda r: -r[1]['score'])
    scores = np.array([r['score'] for r in results.values()])
    print('immagini', len(results), 'percentili', np.percentile(scores, [10, 25, 50, 75, 90]).round(3).tolist())
    # foglio: campioni a punteggio decrescente, per scegliere la soglia a occhio
    picks = [ranked[int(k)] for k in np.linspace(0, len(ranked) - 1, min(96, len(ranked)))]
    sheet = Image.new('RGB', (12 * 140, 8 * 154), (0, 0, 0))
    draw = ImageDraw.Draw(sheet)
    for k, (name, r) in enumerate(picks):
        x, y = r['x'], r['y']
        crop = Image.open(DATA / name).crop((int(x - 64), int(y - 90), int(x + 64), int(y + 38))).resize((138, 138))
        px, py = k % 12 * 140, k // 8 * 0 + k // 12 * 154
        sheet.paste(crop, (px, py + 14))
        draw.text((px + 2, py + 2), f"{r['score']:.2f} {','.join(r['near'][:2])}", fill=(255, 255, 0))
    sheet.save(sheet_path, quality=92)


def apply(path, threshold):
    results = json.loads(Path(path).read_text())
    labels = json.loads((DATA / 'labels.json').read_text())
    added = removed = doubtful = 0
    for name, r in results.items():
        x, y = r['x'], r['y']
        covers = lambda t, kx, ky: abs(t[1] - x) < kx * TILE_W and abs(t[2] - y) < ky * TILE_W
        if r['score'] >= threshold:
            before = len(labels[name])
            # niente altro può stare nelle tre celle della torre
            inside = lambda t: abs(t[1] - x) / (1.3 * TILE_W) + abs(t[2] - y) / TILE_W <= 1
            labels[name] = [t for t in labels[name] if t[0] != 'RT' and not inside(t)]
            removed += before - len(labels[name])
            labels[name].append(['RT', x, y, 3 * TILE_W, 0])
            added += 1
        elif r['score'] >= threshold - .065:
            # incerta: né torre né sfondo
            labels[name].append(['RT', x, y, 3 * TILE_W, 1])
        if r['score'] < threshold:
            # forse c'è ma non si riconosce: le classi con cui veniva confusa lì vicino diventano dubbie
            for t in labels[name]:
                if t[0] in ('IT', 'ST') and not t[4] and covers(t, .8, .6) and r['score'] >= threshold - .12:
                    t[4] = 1
                    doubtful += 1
    (DATA / 'labels.json').write_text(json.dumps(labels))
    print(f'FINE: torre aggiunta in {added} immagini, {removed} etichette in conflitto tolte, {doubtful} rese dubbie')


if __name__ == '__main__':
    if sys.argv[1] == 'cerca':
        search(sys.argv[2], sys.argv[3])
    else:
        apply(sys.argv[2], float(sys.argv[3]))
