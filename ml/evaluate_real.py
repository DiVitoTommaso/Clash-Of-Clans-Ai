"""Prova su immagini vere.

python -E ml/evaluate_real.py hf [--cpu]                       # dataset etichettato, mai usato per addestrare
python -E ml/evaluate_real.py screens <cartella_uscita> [file] # sovraimpressioni sugli screenshot del sito
"""
import io
import json
import math
import sys
import time
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image, ImageDraw

from detect import Pipeline
from model import WEIGHTS
from synth import CLASSES, ROOT

HF = {'ad': 'AD', 'airsweeper': 'AS', 'bombtower': 'BT', 'canon': 'CN', 'clancastle': 'CC', 'eagle': 'EA',
      'inferno': 'IT', 'mortar': 'MO', 'scattershot': 'SS', 'th13': 'TH', 'wizztower': 'WZ', 'xbow': 'XB'}


def hf(rec):
    tp, fp, fn = Counter(), Counter(), Counter()
    images = 0
    for split in ('valid', 'test'):
        z = zipfile.ZipFile(ROOT / 'data' / 'hf' / f'{split}.zip')
        coco = json.loads(z.read('_annotations.coco.json'))
        names = {c['id']: HF.get(c['name']) for c in coco['categories']}
        boxes = defaultdict(list)
        for a in coco['annotations']:
            if names[a['category_id']]:
                boxes[a['image_id']].append((names[a['category_id']], a['bbox']))
        for info in coco['images']:
            image = Image.open(io.BytesIO(z.read(info['file_name']))).convert('RGB')
            found = rec.search(image)[1]
            left = list(boxes[info['id']])
            images += 1
            for code, x, y, _ in found:
                if code not in HF.values():
                    continue   # classi non etichettate nel dataset: non giudicabili
                # il centro rilevato (base dell'edificio) deve cadere nel riquadro annotato
                hit = next((b for b in left if b[0] == code and b[1][0] - 8 <= x <= b[1][0] + b[1][2] + 8
                            and b[1][1] - 8 <= y <= b[1][1] + b[1][3] + 8), None)
                if hit:
                    left.remove(hit)
                    tp[code] += 1
                else:
                    fp[code] += 1
            for code, _ in left:
                fn[code] += 1
    print(f'{images} immagini, modello al passo {rec.step}')
    print('classe  veri  trovati  falsi  precisione  richiamo')
    for code in sorted(set(HF.values())):
        n = tp[code] + fn[code]
        print(f'{code:6s} {n:5d} {tp[code]:8d} {fp[code]:6d} {tp[code] / max(1, tp[code] + fp[code]):10.2f} {tp[code] / max(1, n):9.2f}')
    t, p, m = sum(tp.values()), sum(fp.values()), sum(fn.values())
    print(f'TOTALE {t + m:5d} {t:8d} {p:6d} {t / max(1, t + p):10.2f} {t / max(1, t + m):9.2f}')


def screens(rec, out, files):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    files = [Path(f) for f in files] or sorted((ROOT / 'data' / 'screens').glob('*.jpg'))
    rows = []
    for f in files:
        image = Image.open(f).convert('RGB')
        start = time.time()
        result = rec.detect(image)
        counts = Counter(o['type'] for o in result['objects'])
        rows.append((f.name, len(result['objects']), counts['W'], counts['TH'], result['fit'], result.get('dropped', 0), time.time() - start))
        draw = ImageDraw.Draw(image)
        if result['quad']:
            q = result['quad']

            def pt(x, y):
                a, b = x / 44, y / 44
                return tuple(q[0][i] + (q[1][i] - q[0][i]) * a + (q[3][i] - q[0][i]) * b for i in range(2))

            for o in result['objects']:
                s, x, y = CLASSES[o['type']][0], o['x'], o['y']
                colour = (0, 255, 255) if o['type'] == 'W' else (255, 255, 255)
                draw.line([pt(x, y), pt(x + s, y), pt(x + s, y + s), pt(x, y + s), pt(x, y)], fill=colour, width=2)
                if o['type'] != 'W':
                    px, py = pt(x + s / 2, y + s / 2)
                    draw.rectangle([px - 14, py - 9, px + 14, py + 9], fill=(0, 0, 0))
                    draw.text((px - 7, py - 6), o['type'], fill=(255, 255, 0))
        image.save(out / f.name, quality=90)
        (out / (f.stem + '.json')).write_text(json.dumps(result))
    print('file  oggetti  muri  municipi  aggancio_griglia  scartati  secondi')
    for r in rows:
        print(f'{r[0]:28s} {r[1]:4d} {r[2]:4d} {r[3]:2d} {r[4]:.2f} {r[5]:3d} {r[6]:.1f}')


if __name__ == '__main__':
    only = next((a.split('=')[1] for a in sys.argv if a.startswith('--solo=')), None)
    rec = Pipeline(device='cpu' if '--cpu' in sys.argv else None,
                   checkpoints=[(WEIGHTS / only, 1.0)] if only else None)
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if args[0] == 'hf':
        hf(rec)
    else:
        screens(rec, args[1], args[2:])
