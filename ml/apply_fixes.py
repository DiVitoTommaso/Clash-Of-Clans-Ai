"""Applica le correzioni fatte a occhio sui fogli di suspects.py.

correzioni_etichette.json: {"indice": <indice.json di suspects.py>, "correzioni": {"numero": valore}}
valore = codice giusto ("BK"), "?" = non giudicabile (né oggetto né sfondo), "x" = non c'è niente.
Le immagini ricontrollate prendono il prefisso fix_, così l'addestramento le usa più spesso.
python apply_fixes.py cartella_dei_fogli correzioni_etichette.json [--prova]
Va lanciato a etichettatura finita, altrimenti etichetta.py riscrive le etichette.
"""
import json
import sys
from collections import Counter
from pathlib import Path

from synth import CLASSES, ROOT, TILE_W

DATA = ROOT / 'data' / 'real5'


def main():
    index = {str(row[0]): row[1:] for row in json.loads((Path(sys.argv[1]) / 'indice.json').read_text())}
    fixes = json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'))['correzioni']
    labels = json.loads((DATA / 'labels.json').read_text())
    removed, done, kinds = {}, Counter(), Counter()
    for number, value in fixes.items():
        name, position, code, _ = index[number]
        target = labels[name][position]
        assert target[0] == code, (number, name, target[0], code)
        if value == '?':
            target[4] = 1
            kinds['dubbie'] += 1
        elif value == 'x':
            removed.setdefault(name, set()).add(position)
            kinds['tolte'] += 1
        else:
            assert value in CLASSES, value
            # se la classe giusta è già etichettata lì accanto, questa era un doppione
            twin = any(i != position and t[0] == value and not t[4] and abs(t[1] - target[1]) < .9 * TILE_W
                       and abs(t[2] - target[2]) < .7 * TILE_W for i, t in enumerate(labels[name]))
            if twin:
                removed.setdefault(name, set()).add(position)
                kinds['doppioni tolti'] += 1
            else:
                target[0], target[3] = value, CLASSES[value][0] * TILE_W
                kinds['classe cambiata'] += 1
        done[name] += 1
    if '--prova' in sys.argv:
        print('PROVA, nulla salvato:', dict(kinds), 'su', len(done), 'immagini')
        return
    for name, positions in removed.items():
        labels[name] = [t for i, t in enumerate(labels[name]) if i not in positions]
    # tutte le immagini guardate valgono di più, anche quelle trovate giuste
    for name in {row[0] for row in index.values()}:
        if name in labels and not name.startswith('fix_'):
            new = 'fix_' + name
            (DATA / name).replace(DATA / new)
            labels[new] = labels.pop(name)
    (DATA / 'labels.json').write_text(json.dumps(labels))
    print(f'FINE: {sum(kinds.values())} correzioni {dict(kinds)} su {len(done)} immagini; '
          f'{sum(n.startswith("fix_") for n in labels)} immagini ricontrollate')


if __name__ == '__main__':
    main()
