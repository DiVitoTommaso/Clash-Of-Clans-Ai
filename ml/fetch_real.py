"""Raccoglie migliaia di screenshot veri (non etichettati) dall'indice del sito.

Esclude le immagini usate per le prove (holdout.json) e il Municipio 19, le cui novità
il modello insegnante non conosce.   python fetch_real.py
"""
import gzip
import json
import random
import re
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE = 'https://clashofclans-layouts.com'
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'real_raw'
PER_TH = {18: 350, 17: 360, 16: 270, 15: 300, 14: 300, 13: 300, 12: 150, 11: 100}
THREADS, PAUSE = 4, .8   # al massimo circa 4 richieste al secondo
errors = threading.Semaphore(60)


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'generic-client'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def fetch(item):
    th, kind, num = item
    target = OUT / f'th{th}_{kind}_{num}.jpg'
    if target.exists():
        return 1
    if errors._value <= 0:   # troppi errori: il sito sta rifiutando, ci si ferma
        return 0
    time.sleep(PAUSE)
    try:
        data = get(f'{BASE}/pics/th{th}_plans/{kind}/original/th{th}_{kind}_{num}.jpg')
    except Exception:
        errors.acquire(blocking=False)
        return 0
    if data[:2] != b'\xff\xd8' or len(data) > 6_000_000:
        return 0
    target.write_bytes(data)
    return 1


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    xml = get(f'{BASE}/sitemaps/bases_en.xml.gz')
    if xml[:2] == b'\x1f\x8b':
        xml = gzip.decompress(xml)
    pages = re.findall(r'/plans/th_(\d+)/([a-z]+)_(\d+)\.html', xml.decode('utf-8', 'replace'))
    holdout = set(json.loads((Path(__file__).with_name('holdout.json')).read_text()))
    rng = random.Random(7)
    items = []
    for th, wanted in PER_TH.items():
        pool = sorted({(th, k, n) for t, k, n in pages if int(t) == th and k != 'troll'
                       and f'th{th}_{k}_{n}.jpg' not in holdout})
        rng.shuffle(pool)
        items += pool[:int(wanted * (float(sys.argv[1]) if len(sys.argv) > 1 else 1))]
    rng.shuffle(items)
    print(f'{len(items)} immagini da scaricare', flush=True)
    start, ok = time.time(), 0
    with ThreadPoolExecutor(THREADS) as ex:
        for i, got in enumerate(ex.map(fetch, items), 1):
            ok += got
            if i % 200 == 0:
                print(f'{i}/{len(items)} scaricate {ok} in {(time.time() - start) / 60:.1f} min', flush=True)
    print(f'totale {ok} immagini', flush=True)


if __name__ == '__main__':
    main()
