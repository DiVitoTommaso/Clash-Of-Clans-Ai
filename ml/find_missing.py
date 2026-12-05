"""Cerca un edificio unico (o quasi) negli screenshot dove manca la sua etichetta, confrontando le immagini note.

Stesso metodo di find_rt.py, per qualunque classe. Stima anche la scala giusta dello sprite.
python find_missing.py cerca CLASSE uscita.json foglio.jpg
python find_missing.py applica CLASSE uscita.json soglia
"""
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw

from find_rt import best_match, only, village
from synth import CLASSES, ROOT, SPR, TILE_W, level_of

DATA = ROOT / 'data' / 'real5'
FACTORS = (.62, .68, .74, .80, .86, .92, .98)
TOP = .75
HALF = TILE_W / 2        # il confronto si fa a metà risoluzione: quattro volte più leggero


def load(path):
    """Immagine a metà risoluzione, con i lati allungati a multipli di 64 (trasformate molto più veloci)."""
    image = Image.open(path).convert('RGB')
    image = image.resize((image.width // 2, image.height // 2), Image.BILINEAR)
    return image


def tensor(image, device):
    x = torch.from_numpy(np.array(image)).permute(2, 0, 1).float().to(device) / 255
    h, w = x.shape[1:]
    return torch.nn.functional.pad(x, (0, (-w - 64) % 64, 0, (-h - 64) % 64), value=.5)


def match(name, labels, bank, device):
    halved = [[t[0], t[1] / 2, t[2] / 2] for t in labels[name]]
    x = tensor(load(DATA / name), device)
    found = best_match(x, bank, village(x.shape[1:], halved, device, HALF))
    if found:
        score, sprite, cx, cy, bw = found
        return score, sprite, cx * 2, cy * 2, bw * 2


def sprites(code):
    files = []
    for folder in CLASSES[code][2]:
        files += sorted((SPR / folder).glob('*.png'), key=level_of)[-3:]
        slug = folder.split('/')[1]
        other = [f for f in (ROOT / 'data' / 'ck' / 'buildings' / slug).glob('*.png') if f.stem.split('-')[-1].isdigit()]
        files += sorted(other, key=level_of)[-2:]
    return files


def templates(code, device, factors):
    size = CLASSES[code][0]
    out = []
    for f in sprites(code):
        if f.read_bytes()[:1] == b'<':
            continue
        full = Image.open(f).convert('RGBA')
        full = full.crop(full.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox())
        for factor in factors:
            bw = size * HALF * factor
            bh = bw * full.height / full.width
            part = full.resize((round(bw), round(bh)), Image.LANCZOS).crop((0, 0, round(bw), round(bh * TOP)))
            a = torch.from_numpy(np.array(part)).permute(2, 0, 1).float().to(device) / 255
            mask = (a[3] > .9).float()
            n = mask.sum()
            if n < 50:
                continue
            zero = (a[:3] - (a[:3] * mask).sum((1, 2), keepdim=True) / n) * mask
            out.append((f'{f.parent.name}/{f.stem}|{factor}', bw, bh, mask, zero, n, float((zero ** 2).sum())))
    return out


def search(code, out, sheet_path):
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    if device == 'cuda':
        torch.cuda.set_per_process_memory_fraction(.12)     # un addestramento può essere in corso
    labels = json.loads((DATA / 'labels.json').read_text())
    names = sorted(n for n, t in labels.items() if n.removeprefix('fix_').removeprefix('mano_').startswith(('th17', 'th18', 'th19'))
                   and not any(x[0] == code and not x[4] for x in t))
    names = only(names)
    if not names:
        Path(out).write_text('{}')
        return print('nessuna immagine da controllare')
    # prima si trova la scala su un campione, poi si cerca ovunque con quella
    bank = templates(code, device, FACTORS)
    wide = []
    for name in names[::max(1, len(names) // 60)]:
        m = match(name, labels, bank, device)
        if m:
            wide.append((m[0], float(m[1].split('|')[1])))
    best = sorted(wide, reverse=True)[:max(8, len(wide) // 3)]
    scale = Counter(f for _, f in best).most_common(1)[0][0]
    print(code, 'immagini senza etichetta', len(names), '| scala scelta', scale, Counter(f for _, f in best), flush=True)
    bank = templates(code, device, (scale - .03, scale, scale + .03))
    results = {}
    size = CLASSES[code][0]
    for i, name in enumerate(names):
        m = match(name, labels, bank, device)
        if m:
            score, sprite, x, y, bw = m
            near = [t[0] for t in labels[name] if t[0] != 'W' and not t[4] and abs(t[1] - x) < size * TILE_W * .3 and abs(t[2] - y) < size * TILE_W * .25]
            results[name] = {'score': score, 'sprite': sprite, 'x': x, 'y': y, 'near': near}
        if i % 200 == 0:
            print(f'{i}/{len(names)}', flush=True)
    Path(out).write_text(json.dumps(results))
    ranked = sorted(results.items(), key=lambda r: -r[1]['score'])
    picks = [ranked[int(k)] for k in np.linspace(0, len(ranked) - 1, min(60, len(ranked)))]
    sheet = Image.new('RGB', (10 * 168, 6 * 182), (0, 0, 0))
    draw = ImageDraw.Draw(sheet)
    side = int(size * TILE_W * 1.35)
    for k, (name, r) in enumerate(picks):
        x, y = r['x'], r['y']
        crop = Image.open(DATA / name).crop((int(x - side / 2), int(y - side * .68), int(x + side / 2), int(y + side * .32))).resize((166, 166))
        px, py = k % 10 * 168, k // 10 * 182
        sheet.paste(crop, (px, py + 14))
        draw.text((px + 2, py + 2), f"{r['score']:.2f} {','.join(r['near'][:2])}", fill=(255, 255, 0))
    sheet.save(sheet_path, quality=92)
    scores = [r['score'] for r in results.values()]
    print('percentili', np.percentile(scores, [10, 25, 50, 75, 90]).round(3).tolist() if scores else None)


def apply(code, path, threshold):
    results = json.loads(Path(path).read_text())
    labels = json.loads((DATA / 'labels.json').read_text())
    size = CLASSES[code][0]
    added = removed = doubtful = 0
    for name, r in results.items():
        x, y = r['x'], r['y']
        if r['score'] >= threshold:
            # le etichette dentro il rombo dell'edificio erano per forza sbagliate
            inside = lambda t: abs(t[1] - x) / (size * .43 * TILE_W) + abs(t[2] - y) / (size * .32 * TILE_W) <= 1
            before = len(labels[name])
            labels[name] = [t for t in labels[name] if t[0] != code and not inside(t)]
            removed += before - len(labels[name])
            labels[name].append([code, x, y, size * TILE_W, 0])
            added += 1
        elif r['score'] >= threshold - .07:
            labels[name].append([code, x, y, size * TILE_W, 1])
            doubtful += 1
    (DATA / 'labels.json').write_text(json.dumps(labels))
    print(f'FINE {code}: aggiunto in {added} immagini, {removed} etichette in conflitto tolte, {doubtful} segnate dubbie')


if __name__ == '__main__':
    if sys.argv[1] == 'cerca':
        search(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        apply(sys.argv[2], sys.argv[3], float(sys.argv[4]))
