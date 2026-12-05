"""Scarica il campione gratuito "coc-vision" da Hugging Face (30 schermate etichettate, circa 85 MB).

Licenza del campione: uso per ricerca e addestramento; vietata la rivendita e l'uso in bot o trucchi che
violino i termini del gioco. Si prendono solo immagini, etichette e descrizioni.   python fetch_cocvision.py
"""
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

REPO = 'nihatxp/clash-of-clans-screen-segmentation-sample'
OUT = Path(__file__).resolve().parent.parent / 'data' / 'cocvision'
ALLOWED = {'.png', '.jpg', '.txt', '.json', '.yaml', '.md'}
LIMIT = 150_000_000


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'generic-client'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def main():
    listing = json.loads(get(f'https://huggingface.co/api/datasets/{REPO}/tree/main?recursive=true&limit=1000'))
    files = [f for f in listing if f['type'] == 'file' and Path(f['path']).suffix.lower() in ALLOWED]
    size = sum(f['size'] for f in files)
    print(f'{len(files)} file, {size / 1e6:.1f} MB')
    if size > LIMIT:
        raise SystemExit('molto più grande del previsto: non scarico')
    for f in files:
        parts = f['path'].split('/')
        if any(p in ('', '.', '..') or re.search(r'[\\:]', p) for p in parts):
            print('percorso sospetto, saltato:', f['path'])
            continue
        target = OUT.joinpath(*parts)
        if target.exists() and target.stat().st_size == f['size']:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(get(f'https://huggingface.co/datasets/{REPO}/resolve/main/{urllib.parse.quote(f["path"])}'))
    print('fatto in', OUT.name)


if __name__ == '__main__':
    main()
