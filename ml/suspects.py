"""Trova le etichette automatiche da ricontrollare a mano e ne fa fogli di ritagli numerati.

Sospetta è un'etichetta certa (edificio o trappola) su cui v4 e v2, guardando di nuovo l'immagine,
non vedono la stessa classe, oppure entrambi sono poco sicuri; contano di più i Municipi alti.
python suspects.py cartella_uscita [quante] [--edifici]
"""
import json
import math
import sys
from collections import Counter
from pathlib import Path

from PIL import Image, ImageDraw

from detect import SIZES, Pipeline
from model import WEIGHTS
from synth import ROOT, TILE_W

TRAPS = {'BM', 'SP', 'GB', 'AB', 'SM', 'SK', 'TN', 'GG'}

DATA = ROOT / 'data' / 'real5'
CELL, COLS, ROWS = 180, 8, 6


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    wanted = int(sys.argv[2]) if len(sys.argv) > 2 else 576
    labels = json.loads((DATA / 'labels.json').read_text())
    teachers = [Pipeline(checkpoints=[(WEIGHTS / n, 1.0)]).models[0][0] for n in ('rilevatore.pt', 'rilevatore_precedente.pt')]
    found = []
    only_buildings = '--edifici' in sys.argv      # esclude trappole e immagini già ricontrollate
    names = sorted(n for n in labels if not n.startswith(('hf_', 'mano_', 'fix_') if only_buildings else ('hf_', 'mano_')))
    for number, name in enumerate(names):
        image = Image.open(DATA / name).convert('RGB')
        views = [t.run(image, TILE_W, .1) for t in teachers]
        sure = [(i, t) for i, t in enumerate(labels[name]) if not t[4] and t[0] != 'W'
                and not (only_buildings and t[0] in TRAPS)]
        counts = Counter(t[0] for _, t in sure)
        for i, (code, x, y, width, _) in sure:
            votes = []
            for view in views:
                near = [d for d in view if math.hypot(d[1] - x, d[2] - y) < .6 * TILE_W]
                best = max(near, key=lambda d: d[3], default=None)
                votes.append((best[0], best[3]) if best else ('-', 0.0))
            agree = sum(v[0] == code for v in votes)
            confidence = max((v[1] for v in votes if v[0] == code), default=0.0)
            if agree == 2 and confidence >= .7:
                continue
            doubt = (2 - agree) + (1 - confidence) + (.3 if name.startswith('th19') else 0)
            found.append((doubt, name, i, code, x, y, votes))
        if number % 200 == 0:
            print(f'{number}/{len(names)} immagini, sospette finora {len(found)}', flush=True)
    found.sort(key=lambda f: -f[0])
    # non troppe dalla stessa immagine, per coprire casi diversi
    per_image, chosen = Counter(), []
    for f in found:
        if per_image[f[1]] < 6:
            per_image[f[1]] += 1
            chosen.append(f)
        if len(chosen) == wanted:
            break
    chosen.sort(key=lambda f: (f[3], f[1]))      # raggruppate per classe: l'errore salta all'occhio
    index = []
    for sheet_number in range(math.ceil(len(chosen) / (COLS * ROWS))):
        part = chosen[sheet_number * COLS * ROWS:(sheet_number + 1) * COLS * ROWS]
        sheet = Image.new('RGB', (COLS * CELL, ROWS * (CELL + 14)), (0, 0, 0))
        draw = ImageDraw.Draw(sheet)
        for k, (doubt, name, i, code, x, y, votes) in enumerate(part):
            number = sheet_number * COLS * ROWS + k
            s = max(1.8, SIZES[code])
            crop = Image.open(DATA / name).crop((int(x - s * TILE_W * .62), int(y - s * TILE_W * .82),
                                                 int(x + s * TILE_W * .62), int(y + s * TILE_W * .42)))
            px, py = k % COLS * CELL, k // COLS * (CELL + 14)
            crop = crop.resize((CELL - 3, CELL - 3), Image.BICUBIC)
            # rombo celeste: dove l'etichetta dice che sta la base dell'oggetto
            k_ = (CELL - 3) / (s * TILE_W * 1.24)
            cx, cy = (CELL - 3) / 2, s * TILE_W * .82 * k_
            rx, ry = SIZES[code] * TILE_W * k_ / 2, SIZES[code] * TILE_W * .75 * k_ / 2
            ImageDraw.Draw(crop).polygon([(cx, cy - ry), (cx + rx, cy), (cx, cy + ry), (cx - rx, cy)], outline=(0, 255, 255))
            sheet.paste(crop, (px, py + 14))
            other = next((v[0] for v in votes if v[0] != code), '')
            draw.text((px + 2, py + 2), f'{number} {code}' + (f' / {other}' if other else ''), fill=(255, 255, 0))
            index.append([number, name, i, code, [v[0] for v in votes]])
        sheet.save(out / f'sospette_{sheet_number}.jpg', quality=92)
    (out / 'indice.json').write_text(json.dumps(index))
    print(f'FINE: {len(found)} sospette su {len(names)} immagini, {len(chosen)} nei fogli', flush=True)


if __name__ == '__main__':
    main()
