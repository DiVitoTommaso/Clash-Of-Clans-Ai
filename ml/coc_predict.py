"""Riconosce le schermate di data/cocvision con più configurazioni e salva i risultati in pixel.

python coc_predict.py uscita.json
"""
import json
import sys
from pathlib import Path

from PIL import Image

from detect import Pipeline
from model import WEIGHTS
from synth import CLASSES, ROOT

CONFIGS = {'precedente': ('rilevatore_precedente.pt', 'muri.pt'), 'in uso': ('rilevatore.pt', 'muri.pt'),
           'attacco': ('rilevatore.pt', 'muri.pt')}   # come "in uso", ma senza trappole


def pixels(result):
    """Centro a terra di ogni oggetto (e di ogni cella dubbia) in pixel dell'immagine."""
    q = result['quad']

    def at(gx, gy):
        return [q[0][i] + (q[1][i] - q[0][i]) * gx / 44 + (q[3][i] - q[0][i]) * gy / 44 for i in range(2)]

    objects = [{'type': o['type'], 'p': at(o['x'] + CLASSES[o['type']][0] / 2, o['y'] + CLASSES[o['type']][0] / 2),
                'score': o['score'], 'doubt': o.get('doubt', False)} for o in result['objects']]
    doubts = [at(d['x'] + .5, d['y'] + .5) for d in result.get('doubts', [])]
    return objects, doubts


def main():
    files = sorted(p for scene in ('scouting', 'battle') for p in (ROOT / 'data' / 'cocvision' / scene).rglob('images/*.png'))
    out = {}
    for name, (model, walls) in CONFIGS.items():
        rec = Pipeline(checkpoints=[(WEIGHTS / model, 1.0)], walls=WEIGHTS / walls if walls else None)
        for f in files:
            key = f'{f.parts[-4]}/{f.name}'
            result = rec.detect(Image.open(f), traps=name != 'attacco')
            if result['quad']:
                objects, doubts = pixels(result)
                out.setdefault(key, {})[name] = {'objects': objects, 'doubts': doubts, 'tile': result['tile'], 'fit': result['fit']}
            else:
                out.setdefault(key, {})[name] = {'objects': [], 'doubts': [], 'tile': 0, 'fit': 0}
            print(name, key, len(out[key][name]['objects']), round(out[key][name]['fit'], 2), flush=True)
    Path(sys.argv[1]).write_text(json.dumps(out))


if __name__ == '__main__':
    main()
