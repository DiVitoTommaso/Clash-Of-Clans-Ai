"""Confronta il modello appena allenato con quello in uso, sempre sulle stesse immagini di prova.

Misure: muri tracciati a mano; edifici e muri delle schermate di gioco etichettate (data/cocvision); edifici unici
sugli screenshot mai usati; torri spinate e caserme delle squadre sicure sulle basi TH19 di data/mai_viste.
Il rilevatore nuovo passa solo se non peggiora; il modello dei muri nuovo solo se fa meglio sui muri.
python confronta.py rapporto.json
"""
import json
import sys
from pathlib import Path

from PIL import Image

import coc_score
from coc_predict import pixels
from detect import Pipeline
from model import WEIGHTS
from synth import ROOT
from walls_eval import find, predicted, truth

UNIQUE = ['TH', 'CC', 'LB', 'BK', 'DB', 'SF', 'DF', 'PH', 'BS', 'HH', 'DS', 'MN']
TOLERANCE = .003


def f1(tp, fp, fn):
    return 2 * tp / max(1, 2 * tp + fp + fn)


def measure(detector, walls):
    rec = Pipeline(checkpoints=[(WEIGHTS / detector, 1.0)], walls=WEIGHTS / walls)
    out = {}
    hand = json.loads(Path(__file__).with_name('walls_hand.json').read_text(encoding='utf-8'))
    total = [0, 0, 0]
    for name, entry in hand.items():
        if name.startswith('_') or entry['uso'] != 'prova':
            continue
        cells, doubtful = truth(entry)
        found = predicted(rec.detect(Image.open(find(name))), entry['quad']) - doubtful
        for i, v in enumerate((len(found & cells), len(found - cells), len(cells - found))):
            total[i] += v
    out['muri a mano'] = total

    labels = {k: v for k, v in coc_score.truth().items() if k.startswith('scouting')}
    predictions = {}
    for key in labels:
        scene, name = key.split('/')
        path = next((ROOT / 'data' / 'cocvision' / scene).rglob(f'images/{name}'))
        result = rec.detect(Image.open(path))
        objects, doubts = pixels(result) if result['quad'] else ([], [])
        predictions[key] = {'x': {'objects': objects, 'doubts': doubts, 'tile': result['tile'], 'fit': result['fit']}}
    counts = coc_score.score(predictions, labels, 'x')[0]
    out['schermate: edifici'] = [sum(c[i] for k, c in counts.items() if k not in coc_score.TRAP_CODES and k not in ('W', 'HB'))
                                 for i in range(3)]
    out['schermate: muri'] = list(counts['W'])

    names = json.loads((ROOT / 'ml' / 'holdout.json').read_text())
    files = [ROOT / 'data' / 'screens' / n for n in names if n.split('_')[0] in ('th17', 'th18', 'th19')]
    files += sorted((ROOT / 'data' / 'nuove').glob('*.jpg'))
    present = 0
    for f in files:
        kinds = {o['type'] for o in rec.detect(Image.open(f))['objects']}
        present += sum(code in kinds for code in UNIQUE)
    out['edifici unici'] = [present, len(files) * len(UNIQUE)]

    unseen = sorted((ROOT / 'data' / 'mai_viste').glob('*.jpg'))
    sure = {'PK': 0, 'SB': 0}
    for f in unseen:
        for o in rec.detect(Image.open(f))['objects']:
            if o['type'] in sure and not o.get('doubt'):
                sure[o['type']] += 1
    out['torri spinate nuove'] = [sure['PK'], 2 * len(unseen)]
    out['caserme squadre nuove'] = [sure['SB'], len(unseen)]
    return out


def show(name, values):
    print(f'== {name}')
    for key, v in values.items():
        if len(v) == 3:
            tp, fp, fn = v
            print(f'  {key:24s} precisione {tp / max(1, tp + fp):.3f}  richiamo {tp / max(1, tp + fn):.3f}  F1 {f1(*v):.4f}')
        else:
            print(f'  {key:24s} {v[0]} su {v[1]}', flush=True)


def main():
    configs = {'in uso': ('rilevatore.pt', 'muri.pt'), 'nuovo rilevatore': ('candidato.pt', 'muri.pt'),
               'nuovo rilevatore e muri': ('candidato.pt', 'muri_candidato.pt')}
    results = {}
    for name, (detector, walls) in configs.items():
        if (WEIGHTS / detector).exists() and (WEIGHTS / walls).exists():
            results[name] = measure(detector, walls)
            show(name, results[name])
    old = results['in uso']

    def acceptable(new):
        reasons = []
        for key in ('muri a mano', 'schermate: edifici', 'schermate: muri'):
            if f1(*new[key]) < f1(*old[key]) - TOLERANCE:
                reasons.append(f'{key} peggiora')
        if new['edifici unici'][0] < old['edifici unici'][0] - 3:
            reasons.append('mancano più edifici unici')
        for key in ('torri spinate nuove', 'caserme squadre nuove'):
            if new[key][0] < old[key][0]:
                reasons.append(f'{key} peggiora')
        return reasons

    verdict = {'rilevatore': False, 'muri': False, 'motivi': []}
    plain = results.get('nuovo rilevatore')
    both = results.get('nuovo rilevatore e muri')
    if plain:
        # tra muri vecchi e nuovi vince chi fa meglio sui muri, a mano e nelle schermate insieme
        walls_f1 = lambda r: f1(*r['muri a mano']) + f1(*r['schermate: muri'])
        use_new_walls = bool(both) and walls_f1(both) > walls_f1(plain)
        chosen = both if use_new_walls else plain
        verdict['motivi'] = acceptable(chosen)
        verdict['rilevatore'] = not verdict['motivi']
        verdict['muri'] = verdict['rilevatore'] and use_new_walls
    Path(sys.argv[1]).write_text(json.dumps({'misure': results, 'decisione': verdict}, indent=1))
    print('DECISIONE', json.dumps(verdict, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
