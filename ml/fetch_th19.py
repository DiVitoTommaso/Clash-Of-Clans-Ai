"""Scarica gli screenshot TH19 non riservati alle prove, una richiesta al secondo.

Esclude holdout.json e le immagini in data/nuove.   python fetch_th19.py
"""
import gzip
import json
import re
import time
from pathlib import Path

from fetch_real import BASE, get

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'th19_real'

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    xml = get(f'{BASE}/sitemaps/bases_en.xml.gz')
    if xml[:2] == b'\x1f\x8b':
        xml = gzip.decompress(xml)
    pages = re.findall(r'/plans/th_(19)/([a-z]+)_(\d+)\.html', xml.decode('utf-8', 'replace'))
    excluded = set(json.loads(Path(__file__).with_name('holdout.json').read_text()))
    excluded |= {f.name for f in (ROOT / 'data' / 'nuove').glob('*.jpg')}
    items = sorted({(k, int(n)) for _, k, n in pages if k != 'troll' and f'th19_{k}_{n}.jpg' not in excluded})
    print(len(items), 'pagine TH19 utilizzabili', flush=True)
    failed = 0
    for kind, num in items:
        target = OUT / f'th19_{kind}_{num}.jpg'
        if target.exists():
            continue
        time.sleep(1)
        try:
            data = get(f'{BASE}/pics/th19_plans/{kind}/original/th19_{kind}_{num}.jpg')
        except Exception as e:
            print('  saltata', target.name, e, flush=True)
            failed += 1
            if failed > 10:
                break
            continue
        if data[:2] == b'\xff\xd8' and len(data) < 6_000_000:
            target.write_bytes(data)
    print('scaricate', len(list(OUT.glob('*.jpg'))))
