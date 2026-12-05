"""Scarica da ClashKingAssets le immagini degli edifici e delle trappole (circa 57 MB) in data/ck.

Raccolta non ufficiale; le immagini sono di Supercell e si usano solo in locale.   python fetch_ck.py
"""
import json
import re
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO = 'webbywisp/ClashKingAssets'
OUT = Path(__file__).resolve().parent.parent / 'data' / 'ck'
LIMIT = 90_000_000


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'generic-client'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def main():
    tree = json.loads(get(f'https://api.github.com/repos/{REPO}/git/trees/HEAD?recursive=1'))['tree']
    files = [x for x in tree if x['type'] == 'blob'
             and re.fullmatch(r'assets/home-base/(buildings|traps)/(?:[a-z0-9][a-z0-9-]*/)?[A-Za-z0-9][\w.-]*\.(png|webp)', x['path'])]
    size = sum(x['size'] for x in files)
    print(f'{len(files)} file, {size / 1e6:.1f} MB', flush=True)
    if size > LIMIT:
        raise SystemExit('molto più grande del previsto: non scarico')

    def fetch(x):
        target = OUT.joinpath(*x['path'].split('/')[2:])
        if not (target.exists() and target.stat().st_size == x['size']):
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(get(f'https://raw.githubusercontent.com/{REPO}/HEAD/{urllib.parse.quote(x["path"])}'))

    with ThreadPoolExecutor(4) as ex:
        list(ex.map(fetch, files))
    print('fatto in', OUT)


if __name__ == '__main__':
    main()
