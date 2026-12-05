"""Scarica le statistiche pubbliche del villaggio principale in sim/raw (file JSON, pochi MB).

Fonte: github.com/chiefpansancolt/clash-of-clans-data   python -E sim/fetch_stats.py
"""
import json
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO = 'chiefpansancolt/clash-of-clans-data'
OUT = Path(__file__).resolve().parent / 'raw'


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'generic-client'})
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read()


def main():
    tree = json.loads(get(f'https://api.github.com/repos/{REPO}/git/trees/HEAD?recursive=1'))['tree']
    files = [x['path'] for x in tree if x['type'] == 'blob' and re.fullmatch(r'data/home/[a-z0-9-]+/[a-z0-9-]+\.json', x['path'])]

    def fetch(path):
        target = OUT.joinpath(*path.split('/')[2:])
        target.parent.mkdir(parents=True, exist_ok=True)
        data = get(f'https://raw.githubusercontent.com/{REPO}/HEAD/{path}')
        json.loads(data)
        target.write_bytes(data)

    with ThreadPoolExecutor(4) as ex:
        list(ex.map(fetch, files))
    print(len(files), 'file in', OUT.name)


if __name__ == '__main__':
    main()
