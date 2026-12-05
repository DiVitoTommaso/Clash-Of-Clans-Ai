"""Muri trovati contro muri tracciati a mano (walls_hand.json), su immagini mai usate per addestrare.

python walls_eval.py modello.pt [modello.pt ...] [--senza-completamento] [--muri=muri.pt]
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import detect
from model import WEIGHTS
from synth import ROOT


def truth(entry):
    cells = {(u, v) for v, a, b in entry.get('r', []) for u in range(a, b + 1)}
    cells |= {(u, v) for u, a, b in entry.get('c', []) for v in range(a, b + 1)}
    cells |= {tuple(c) for c in entry.get('celle', [])}
    doubtful = {tuple(c) for c in entry.get('dubbie', [])}
    return cells - doubtful, doubtful


def predicted(result, quad):
    """Celle dei muri in uscita, riportate sulla griglia di riferimento passando dai pixel."""
    q, ref = np.array(result['quad']), np.array(quad)
    back = np.linalg.inv(np.column_stack([(ref[1] - ref[0]) / 44, (ref[3] - ref[0]) / 44]))
    cells = set()
    for o in result['objects']:
        if o['type'] == 'W':
            pixel = q[0] + (q[1] - q[0]) * (o['x'] + .5) / 44 + (q[3] - q[0]) * (o['y'] + .5) / 44
            cells.add(tuple(int(c) for c in np.floor(back @ (pixel - ref[0]))))
    return cells


def find(name):
    return next(p for d in ('nuove', 'screens', 'th19_real') if (p := ROOT / 'data' / d / name).exists())


def main():
    if '--senza-completamento' in sys.argv:
        detect.grow_walls = lambda found, *a, **k: found
    hand = json.loads(Path(__file__).with_name('walls_hand.json').read_text(encoding='utf-8'))
    tests = {k: v for k, v in hand.items() if not k.startswith('_') and v['uso'] == 'prova'}
    walls = next((a.split('=')[1] for a in sys.argv if a.startswith('--muri=')), None)
    for model in (a for a in sys.argv[1:] if not a.startswith('--')):
        rec = detect.Pipeline(checkpoints=[(WEIGHTS / model, 1.0)], walls=WEIGHTS / walls if walls else None)
        if walls:
            model = f'{model[:-3]}+muri'
        total = np.zeros(3, int)
        for name, entry in tests.items():
            cells, doubtful = truth(entry)
            found = predicted(rec.detect(Image.open(find(name))), entry['quad']) - doubtful
            counts = np.array([len(found & cells), len(found - cells), len(cells - found)])
            total += counts
            report(model, name, counts)
        report(model, 'TOTALE', total)


def report(model, name, counts):
    tp, fp, fn = (int(c) for c in counts)
    print(f'{model:18s} {name:24s} muri {tp + fn:4d}  trovati {tp:4d}  falsi {fp:4d}  '
          f'precisione {tp / max(1, tp + fp):.3f}  richiamo {tp / max(1, tp + fn):.3f}', flush=True)


if __name__ == '__main__':
    main()
