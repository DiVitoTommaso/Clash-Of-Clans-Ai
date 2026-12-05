"""Scarica i disegni che mancano (per esempio i livelli nuovi) per le cartelle indicate nel catalogo.

Fonte: il pacchetto pubblico chiefpansancolt/clash-of-clans-data. Il generatore usa poi da solo gli ultimi livelli.
python aggiorna_disegni.py [--prova]     con --prova elenca soltanto
"""
import json
import sys
import time
import urllib.parse
import urllib.request

from synth import CATALOG, SPR

RAW = 'https://raw.githubusercontent.com/chiefpansancolt/clash-of-clans-data/main/'
API = 'https://api.github.com/repos/chiefpansancolt/clash-of-clans-data/git/trees/main?recursive=1'
PREFIX = 'images/home/'


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'generic-client'}), timeout=60) as r:
        return r.read(8_000_000)


def main():
    folders = {folder: e['codice'] for e in CATALOG for folder in e['cartelle']}
    tree = json.loads(get(API))
    if tree.get('truncated'):
        print('ATTENZIONE: elenco dei file incompleto')
    missing, checked = [], 0
    for item in tree['tree']:
        path = item['path']
        if item['type'] != 'blob' or not path.startswith(PREFIX) or not path.endswith('.png') or '..' in path:
            continue
        relative = path[len(PREFIX):]
        folder = relative.rsplit('/', 1)[0]
        if folder not in folders:
            continue
        checked += 1
        if not (SPR / relative).exists():
            missing.append((folders[folder], path, relative))
    if not checked:
        raise SystemExit('nessun disegno trovato alla fonte: sono cambiati i percorsi?')
    print(f'disegni controllati: {checked}, mancanti: {len(missing)}')
    for code, path, relative in missing:
        print(f'  {code:3s} {relative}')
        if '--prova' in sys.argv:
            continue
        data = get(RAW + urllib.parse.quote(path))
        if data[:8] != b'\x89PNG\r\n\x1a\n':
            print('      non è un PNG, saltato')
            continue
        (SPR / relative).parent.mkdir(parents=True, exist_ok=True)
        (SPR / relative).write_bytes(data)
        time.sleep(.5)


if __name__ == '__main__':
    main()
