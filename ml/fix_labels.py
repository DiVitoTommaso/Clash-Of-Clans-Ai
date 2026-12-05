"""Aggiunge alle etichette gli edifici che il modello non trova, cercandoli per confronto diretto.

Le classi da cercare sono quelle del catalogo con "soglia_ricerca" (si usano i disegni) o "soglia_ritaglio"
(si usano i ritagli veri in data/crops). Di norma si guardano solo le immagini appena etichettate; quando compare
un ritaglio nuovo, quella classe viene cercata in tutte.   python fix_labels.py
"""
import json
import os
import subprocess
import sys
from pathlib import Path

from synth import CATALOG, ROOT

HERE = Path(__file__).resolve().parent
DATA = ROOT / 'data' / 'real5'
WORK = ROOT / 'ricerche'


def run(script, *args, only_new=True):
    env = dict(os.environ)
    env.pop('SOLO', None)
    if only_new and (DATA / 'nuove.json').exists():
        env['SOLO'] = str(DATA / 'nuove.json')
    subprocess.run([sys.executable, '-u', str(HERE / script), *map(str, args)], check=True, env=env)


def main():
    WORK.mkdir(exist_ok=True)
    state = DATA / 'ritagli_applicati.json'
    applied = set(json.loads(state.read_text())) if state.exists() else set()
    for entry in CATALOG:
        code = entry['codice']
        out, sheet = WORK / f'{code}.json', WORK / f'{code}.jpg'
        if 'soglia_ricerca' in entry:
            print(f'== {code}: ricerca con i disegni', flush=True)
            if code == 'RT':
                run('find_rt.py', 'cerca', out, sheet)
                if json.loads(out.read_text()):
                    run('find_rt.py', 'applica', out, entry['soglia_ricerca'])
            else:
                run('find_missing.py', 'cerca', code, out, sheet)
                if json.loads(out.read_text()):
                    run('find_missing.py', 'applica', code, out, entry['soglia_ricerca'])
        crops = sorted(f.name for f in (ROOT / 'data' / 'crops').glob(f'{code}_*.png'))
        if 'soglia_ritaglio' in entry and crops:
            fresh = [c for c in crops if c not in applied]
            print(f'== {code}: ricerca con {len(crops)} ritagli veri' + (' (nuovi: su tutte le immagini)' if fresh else ''), flush=True)
            run('find_crop.py', 'cerca', code, out, sheet, only_new=not fresh)
            if json.loads(out.read_text()):
                run('find_crop.py', 'applica', code, out, entry['soglia_ritaglio'])
            applied |= set(crops)
            state.write_text(json.dumps(sorted(applied)))
    print('FINE correzioni', flush=True)


if __name__ == '__main__':
    main()
