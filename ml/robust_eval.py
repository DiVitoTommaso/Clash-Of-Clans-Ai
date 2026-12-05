"""Quanto peggiora il riconoscimento se l'immagine è degradata: scala, JPEG, rumore, sfocatura, colori, scritte.

python robust_eval.py modello.pt [--muri=muri.pt] [--solo-muri]
Misura gli edifici sul dataset etichettato (12 classi) e i muri sulle immagini di prova tracciate a mano.
"""
import io
import json
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

import detect
from evaluate_real import HF
from model import WEIGHTS
from synth import ROOT
from walls_eval import find, predicted, truth


def scale(k):
    return lambda im: im.resize((round(im.width * k), round(im.height * k)), Image.BILINEAR)


def jpeg(quality):
    def apply(im):
        buffer = io.BytesIO()
        im.save(buffer, 'JPEG', quality=quality)
        return Image.open(buffer).convert('RGB')
    return apply


def noise(sigma):
    def apply(im):
        grain = np.random.default_rng(0).normal(0, sigma, (im.height, im.width, 3))
        return Image.fromarray(np.clip(np.asarray(im) + grain, 0, 255).astype(np.uint8))
    return apply


def hue(shift):
    def apply(im):
        data = np.array(im.convert('HSV'))
        data[..., 0] = (data[..., 0].astype(int) + shift) % 256
        return Image.fromarray(data, 'HSV').convert('RGB')
    return apply


def text(im):
    """Scritte semitrasparenti sparse sul villaggio."""
    layer = Image.new('RGBA', im.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    rng = np.random.default_rng(1)
    for _ in range(24):
        x, y = int(rng.uniform(.15, .8) * im.width), int(rng.uniform(.05, .9) * im.height)
        draw.text((x, y), 'WATERMARK', fill=(255, 255, 255, 140), font_size=max(12, im.width // 40))
    out = im.convert('RGBA')
    out.alpha_composite(layer)
    return out.convert('RGB')


def stamp(im):
    """Una filigrana grande di traverso al centro del villaggio, come quelle dei siti di layout."""
    size = im.width // 14
    layer = Image.new('RGBA', im.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).text((im.width / 2, im.height / 2), 'filigrana-di-prova.com', anchor='mm',
                               fill=(255, 255, 255, 120), font_size=size)
    out = im.convert('RGBA')
    out.alpha_composite(layer.rotate(28, resample=Image.BILINEAR))
    return out.convert('RGB')


# nome: (trasformazione, fattore di scala delle coordinate)
LEVELS = {
    'originale': (lambda im: im, 1),
    'scala 0.6': (scale(.6), .6),
    'scala 0.4': (scale(.4), .4),
    'jpeg 40': (jpeg(40), 1),
    'jpeg 15': (jpeg(15), 1),
    'rumore 10': (noise(10), 1),
    'rumore 25': (noise(25), 1),
    'sfocatura 1.5': (lambda im: im.filter(ImageFilter.GaussianBlur(1.5)), 1),
    'tinta spostata': (hue(14), 1),
    'scuro': (lambda im: ImageEnhance.Brightness(im).enhance(.55), 1),
    'sbiadito': (lambda im: ImageEnhance.Color(im).enhance(.35), 1),
    'scritte': (text, 1),
    'filigrana grande': (stamp, 1),
}


def buildings(rec, change, k):
    """Precisione e richiamo sulle 12 classi del dataset etichettato (validazione + test)."""
    tp = fp = fn = 0
    for split in ('valid', 'test'):
        z = zipfile.ZipFile(ROOT / 'data' / 'hf' / f'{split}.zip')
        coco = json.loads(z.read('_annotations.coco.json'))
        names = {c['id']: HF.get(c['name']) for c in coco['categories']}
        boxes = defaultdict(list)
        for a in coco['annotations']:
            if names[a['category_id']]:
                boxes[a['image_id']].append((names[a['category_id']], a['bbox']))
        for info in coco['images']:
            image = change(Image.open(io.BytesIO(z.read(info['file_name']))).convert('RGB'))
            left = list(boxes[info['id']])
            for code, x, y, _ in rec.search(image)[1]:
                if code not in HF.values():
                    continue
                x, y = x / k, y / k
                hit = next((b for b in left if b[0] == code and b[1][0] - 8 <= x <= b[1][0] + b[1][2] + 8
                            and b[1][1] - 8 <= y <= b[1][1] + b[1][3] + 8), None)
                if hit:
                    left.remove(hit)
                    tp += 1
                else:
                    fp += 1
            fn += len(left)
    return tp / max(1, tp + fp), tp / max(1, tp + fn)


def walls(rec, change, k):
    hand = json.loads(Path(__file__).with_name('walls_hand.json').read_text(encoding='utf-8'))
    tp = fp = fn = 0
    for name, entry in hand.items():
        if name.startswith('_') or entry['uso'] != 'prova':
            continue
        cells, doubtful = truth(entry)
        result = rec.detect(change(Image.open(find(name)).convert('RGB')))
        found = (predicted(result, np.array(entry['quad']) * k) if result['quad'] else set()) - doubtful
        tp += len(found & cells)
        fp += len(found - cells)
        fn += len(cells - found)
    return tp / max(1, tp + fp), tp / max(1, tp + fn)


def main():
    model = sys.argv[1]
    wall_file = next((a.split('=')[1] for a in sys.argv if a.startswith('--muri=')), None)
    rec = detect.Pipeline(checkpoints=[(WEIGHTS / model, 1.0)], walls=WEIGHTS / wall_file if wall_file else None)
    only_walls = '--solo-muri' in sys.argv
    print(f'modello {model}, muri {wall_file or "dal solo rilevatore"}')
    print('degrado          edifici precisione richiamo   muri precisione richiamo', flush=True)
    for label, (change, k) in LEVELS.items():
        b = (float('nan'),) * 2 if only_walls else buildings(rec, change, k)
        w = walls(rec, change, k)
        print(f'{label:16s}         {b[0]:10.3f} {b[1]:8.3f}      {w[0]:10.3f} {w[1]:8.3f}', flush=True)


if __name__ == '__main__':
    main()
