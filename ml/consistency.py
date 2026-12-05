"""Controllo senza etichette sugli screenshot TH17-19 mai usati per addestrare.

In un villaggio al massimo ogni edificio unico compare esattamente una volta: quanti ne mancano e quante
volte il modello vorrebbe metterne due (prima di imporre il limite) misurano gli errori di classe.
python consistency.py modello.pt [modello.pt ...]
"""
import json
import sys
from collections import Counter

from PIL import Image

from detect import Pipeline, merge
from model import WEIGHTS
from synth import ROOT

UNIQUE = ['TH', 'CC', 'LB', 'BK', 'DB', 'SF', 'DF', 'PH', 'BS', 'HH', 'DS', 'MN']


def main():
    names = json.loads((ROOT / 'ml' / 'holdout.json').read_text())
    files = [ROOT / 'data' / 'screens' / n for n in names if n.split('_')[0] in ('th17', 'th18', 'th19')]
    files += sorted((ROOT / 'data' / 'nuove').glob('*.jpg'))
    for name in sys.argv[1:]:
        rec = Pipeline(checkpoints=[(WEIGHTS / name, 1.0)])
        missing, double = Counter(), Counter()
        for f in files:
            image = Image.open(f).convert('RGB')
            tile = rec.find_tile(image)
            model = rec.models[0][0]
            runs = [(model.run(image, tile, .1, flip), set(model.codes), 1.0) for flip in (False, True)]
            free = Counter(d[0] for d in merge(runs, tile, .32))            # senza limiti
            final = Counter(o['type'] for o in rec.detect(image)['objects'])
            for code in UNIQUE:
                missing[code] += final[code] == 0
                double[code] += free[code] > 1
        total = len(files) * len(UNIQUE)
        print(f'{name}: {len(files)} immagini, edifici unici trovati {total - sum(missing.values())}/{total} '
              f'({100 * (1 - sum(missing.values()) / total):.1f}%), doppioni senza limiti {sum(double.values())}')
        print('   mancanti', dict(+missing), '| doppi', dict(+double), flush=True)


if __name__ == '__main__':
    main()
