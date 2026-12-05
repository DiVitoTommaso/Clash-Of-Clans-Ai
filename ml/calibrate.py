"""Misura sugli screenshot veri la larghezza giusta degli sprite di ogni classe (fattori del generatore).

Attorno a un campione di etichette certe si confrontano gli sprite a varie scale: vince quella che
corrisponde meglio. Si usano solo le corrispondenze forti.   python calibrate.py uscita.json
"""
import json
import random
import statistics
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image

from find_missing import DATA, templates
from find_rt import best_match
from synth import CLASSES, TILE_W

FACTORS = tuple(round(.47 + .03 * i, 2) for i in range(21))      # da .47 a 1.07


def main():
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    if device == 'cuda':
        torch.cuda.set_per_process_memory_fraction(.12)
    labels = json.loads((DATA / 'labels.json').read_text())
    rng, out = random.Random(3), {}
    for code, (size, factor, folders) in CLASSES.items():
        if not folders or code == 'W' or size < 2:
            continue
        places = [(n, t) for n, v in labels.items() if n.removeprefix('fix_').startswith('th') for t in v if t[0] == code and not t[4]]
        if len(places) < 12:
            continue
        bank = templates(code, device, FACTORS)
        found = []
        for name, t in rng.sample(places, min(40, len(places))):
            image = Image.open(DATA / name).convert('RGB')
            half = int(size * TILE_W * .75)
            box = (int(t[1]) - half, int(t[2]) - int(half * 1.35), int(t[1]) + half, int(t[2]) + int(half * .75))
            crop = image.crop(box)
            crop = crop.resize((crop.width // 2, crop.height // 2), Image.BILINEAR)
            x = torch.from_numpy(np.array(crop)).permute(2, 0, 1).float().to(device) / 255
            x = torch.nn.functional.pad(x, (0, (-x.shape[2]) % 64, 0, (-x.shape[1]) % 64), value=.5)
            m = best_match(x, bank, torch.full(x.shape[1:], 99.0, device=device))
            if m:
                found.append((m[0], float(m[1].split('|')[1])))
        strong = [f for s, f in found if s >= .62]
        if len(strong) >= 6:
            q = np.percentile(strong, [25, 50, 75])
            out[code] = {'ora': factor, 'misurato': round(float(q[1]), 2), 'q1': round(float(q[0]), 2), 'q3': round(float(q[2]), 2), 'campioni': len(strong)}
        else:
            out[code] = {'ora': factor, 'misurato': None, 'campioni': len(strong)}
        print(code, out[code], flush=True)
    Path(sys.argv[1]).write_text(json.dumps(out, indent=1))
    print('FINE', flush=True)


if __name__ == '__main__':
    main()
