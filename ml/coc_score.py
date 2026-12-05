"""Confronta i risultati di coc_predict.py con le etichette di data/cocvision.

python coc_score.py risultati.json [--dettagli]
Un oggetto è giusto se il suo centro a terra cade nel riquadro di un'etichetta della stessa classe (una a una).
Per i muri, i cui riquadri si sovrappongono, il centro deve stare entro 0,3 celle dal centro del riquadro
spostato di WALL_OFFSET (scostamento tipico di quelle etichette dal centro a terra, in celle).
"""
import json
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAMES = {
    'Air Defense': 'AD', 'Air Sweeper': 'AS', 'Archer Tower': 'AT', 'Army Camp': 'AC', 'BOBs Hut': 'HU', 'Barracks': 'BK',
    'Blacksmith': 'BS', 'Bomb Tower': 'BT', 'Builders Hut': 'BH', 'Cannon': 'CN', 'Clan Castle': 'CC',
    'Crafting Station': 'CS', 'Dark Barracks': 'DB', 'Dark Elixir Drill': 'DD', 'Dark Elixir Storage': 'DS',
    'Dark Spell Factory': 'DF', 'Eagle Artillery': 'EA', 'Elixir Collector': 'EC', 'Elixir Storage': 'ES',
    'Firespitter': 'FS', 'Gold Mine': 'GM', 'Gold Storage': 'GS', 'Helper Hut': 'HU', 'Hero Hall': 'HH',
    'Hidden Tesla': 'TE', 'Inferno Tower': 'IT', 'Laboratory': 'LB', 'Monolith': 'MN', 'Mortar': 'MO',
    'Multi Archer Tower': 'MA', 'Multi Gear Tower': 'MG', 'Pet House': 'PH', 'Ricochet Cannon': 'RI',
    'Scattershot': 'SS', 'Siege Workshop': 'WS', 'Spell Factory': 'SF', 'Spell Tower': 'ST', 'Town Hall': 'TH',
    'Wizard Tower': 'WZ', 'X-Bow': 'XB', 'Wall': 'W'}
TRAPS = {'Bomb': 'BM', 'Giant Bomb': 'GB', 'Giga Bomb': 'GG', 'Skeleton Trap': 'SK', 'Spring Trap': 'SP',
         'Air Bomb': 'AB', 'Seeking Air Mine': 'SM', 'Tornado Trap': 'TN'}
TRAP_CODES = set(TRAPS.values())
# (x, y) in celle: picco della distribuzione delle differenze, uguale con v2, v4 e v4+muri
WALL_OFFSET = {'left': (.12, .33), 'right': (-.12, .32)}
OTHER_OFFSET = (0.0, .32)      # incroci, muri isolati


def truth():
    """immagine -> (oggetti [(codice, riquadro, sottotipo)], zone da ignorare)"""
    out = {}
    for scene in ('scouting', 'battle'):
        for folder in (ROOT / 'data' / 'cocvision' / scene).iterdir():
            data = json.loads((folder / 'annotations.json').read_text(encoding='utf-8'))
            names = {c['id']: c['name'] for c in data['categories']}
            files = {i['id']: f'{scene}/{Path(i["file_name"]).name}' for i in data['images']}
            for key in files.values():
                out[key] = ([], [])
            for a in data['annotations']:
                parts = names[a['category_id']].split('/')
                kind, name = parts[0], parts[1] if len(parts) > 1 else ''
                objects, ignored = out[files[a['image_id']]]
                if kind == 'building' and name in NAMES:
                    sub = parts[2] if name == 'Wall' and len(parts) > 2 else ''
                    if sub == 'destroyed':
                        ignored.append(a['bbox'])
                    else:
                        objects.append((NAMES[name], a['bbox'], sub))
                elif kind == 'building':          # distrutto o in costruzione: non giudicabile
                    ignored.append(a['bbox'])
                elif kind == 'trap' and name in TRAPS:
                    objects.append((TRAPS[name], a['bbox'], ''))
                elif kind == 'flag':              # stendardi degli eroi
                    objects.append(('HB', a['bbox'], ''))
    return out


def inside(p, box, margin):
    return box[0] - margin <= p[0] <= box[0] + box[2] + margin and box[1] - margin <= p[1] <= box[1] + box[3] + margin


def assign(candidates, n_truth):
    """Abbinamento massimo uno a uno. candidates[i]: etichette compatibili con la previsione i, la migliore prima."""
    owner = [None] * n_truth

    def place(i, seen):
        for j in candidates[i]:
            if j not in seen:
                seen.add(j)
                if owner[j] is None or place(owner[j], seen):
                    owner[j] = i
                    return True
        return False

    sys.setrecursionlimit(10000)
    for i in range(len(candidates)):
        place(i, set())
    return owner


def centre(box):
    return box[0] + box[2] / 2, box[1] + box[3] / 2


def score(predictions, labels, config):
    """Conteggi per classe [giusti, falsi, persi], confusioni e dettagli dei muri."""
    counts, confusion = defaultdict(lambda: [0, 0, 0]), Counter()
    extra = Counter()
    for key, (objects, ignored) in labels.items():
        run = predictions[key][config]
        tile = run['tile'] or 20
        found = [o for o in run['objects']]
        candidates = []
        for o in found:
            options = []
            for j, (code, box, sub) in enumerate(objects):
                if code != o['type']:
                    continue
                if code == 'W':
                    dx, dy = WALL_OFFSET.get(sub, OTHER_OFFSET)
                    d = ((o['p'][0] - centre(box)[0] - dx * tile) ** 2 + (o['p'][1] - centre(box)[1] - dy * tile) ** 2) ** .5 / tile
                    if d <= .3:
                        options.append((d, j))
                elif inside(o['p'], box, .25 * tile):
                    options.append((abs(o['p'][0] - centre(box)[0]) + abs(o['p'][1] - centre(box)[1]), j))
            candidates.append([j for _, j in sorted(options)])
        owner = assign(candidates, len(objects))
        matched = {i for i in owner if i is not None}
        for j, (code, box, _) in enumerate(objects):
            if owner[j] is not None:
                counts[code][0] += 1
                if code == 'W':
                    extra['sicuri_giusti'] += not found[owner[j]]['doubt']
            else:
                counts[code][2] += 1
                if code == 'W':
                    # un muro perso ma segnalato con un "?"
                    marks = run['doubts']
                    extra['persi_segnalati'] += any(inside(p, box, 0) for p in marks)
                else:
                    other = next((o['type'] for i, o in enumerate(found)
                                  if i not in matched and o['type'] != 'W' and inside(o['p'], box, 0)), '-')
                    confusion[code, other] += 1
        for i, o in enumerate(found):
            if i in matched or any(inside(o['p'], b, 0) for b in ignored):
                continue
            counts[o['type']][1] += 1
            if o['type'] == 'W':
                extra['sicuri_falsi'] += not o['doubt']
    return counts, confusion, extra


def line(label, c):
    tp, fp, fn = c
    return (f'{label:22s} veri {tp + fn:5d}  trovati {tp:5d}  falsi {fp:4d}  precisione {tp / max(1, tp + fp):.3f}  '
            f'richiamo {tp / max(1, tp + fn):.3f}')


def main():
    predictions = json.loads(Path(sys.argv[1]).read_text())
    labels = truth()
    configs = list(next(iter(predictions.values())))
    print(f'{len(labels)} schermate')
    for scene in ('', 'scouting', 'battle'):
        chosen = {k: v for k, v in labels.items() if k.startswith(scene)}
        print(f'\n== {scene or "tutte"} ({len(chosen)} immagini)')
        for config in configs:
            counts, confusion, extra = score(predictions, chosen, config)
            walls = counts['W']
            buildings = [sum(c[i] for k, c in counts.items() if k != 'W' and k not in TRAP_CODES) for i in range(3)]
            print(line(f'{config} edifici', buildings))
            print(line(f'{config} muri', walls))
            traps = [sum(c[i] for k, c in counts.items() if k in TRAP_CODES) for i in range(3)]
            print(line(f'{config} trappole', traps))
            if config == 'in uso' and not scene:
                sure = extra['sicuri_giusti'] + extra['sicuri_falsi']
                print(f'    muri non in rosso: precisione {extra["sicuri_giusti"] / max(1, sure):.3f} richiamo '
                      f'{extra["sicuri_giusti"] / max(1, walls[0] + walls[2]):.3f}; persi segnalati con "?" {extra["persi_segnalati"]} di {walls[2]}')
    if '--dettagli' in sys.argv:
        counts, confusion, _ = score(predictions, labels, configs[-1])
        print(f'\n== per classe, {configs[-1]}')
        for code, c in sorted(counts.items(), key=lambda kv: kv[1][0] / max(1, kv[1][0] + kv[1][2])):
            print(line(code, c))
        print('\nscambi più frequenti (vera -> prevista, "-" = niente):', confusion.most_common(25))


if __name__ == '__main__':
    main()
