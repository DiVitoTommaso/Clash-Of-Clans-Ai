"""Raccoglie screenshot di villaggi da altri siti, per variare compressione, filigrane e provenienza.

Rispetta i robots.txt (si usano solo siti che permettono la raccolta), una richiesta al secondo per sito.
Esclude basi del costruttore e capitale, immagini piccole, doppioni e immagini quasi uguali a quelle di prova.
Scrive in data/sites_th17/<sito>/th<numero>_*.jpg.   python fetch_sites.py [massimo per sito] [siti...]
"""
import gzip
import hashlib
import io
import random
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
import urllib.robotparser
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'sites_th17'
# None: la mappa del sito è quella indicata nel robots.txt.
# Le immagini di cocbases.com stanno su media.oneclash.com, che non ha un robots.txt (la rete di distribuzione
# risponde 403 a qualunque file mancante): valgono le regole del sito, che permettono tutto.
SITES = {'basemelon.com': None, 'cocbases.com': None}
# solo i Municipi 17, 18 e 19
VILLAGE = re.compile(r'(?i)(?:th|town[-_]?hall)[-_]?(1[789])(?!\d)')
OTHER = re.compile(r'(?i)builder|capital|[-/_]bh[-_]?\d|peak|cliffs|district|quarry|camp[-_]|goblin|top[-_]?\d|best[-_]?\d')


def get(url):
    parts = urllib.parse.urlsplit(url)
    url = urllib.parse.urlunsplit(parts._replace(path=urllib.parse.quote(parts.path, safe='/%')))
    req = urllib.request.Request(url, headers={'User-Agent': 'generic-client'})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read(8_000_000)
    return gzip.decompress(data) if data[:2] == b'\x1f\x8b' else data


def fingerprint(image):
    """Impronta della parte centrale (il villaggio): 16x16 bit chiaro/scuro rispetto al vicino."""
    w, h = image.size
    small = image.crop((int(w * .2), int(h * .1), int(w * .8), int(h * .9))).convert('L').resize((17, 16), Image.BILINEAR)
    p = list(small.getdata())
    return sum(1 << i for i, (r, c) in enumerate((r, c) for r in range(16) for c in range(16)) if p[r * 17 + c] > p[r * 17 + c + 1])


def reserved():
    files = [f for d in ('screens', 'nuove') for f in (ROOT / 'data' / d).glob('*.jpg')]
    files += [f for f in (ROOT / 'data' / 'th19_real').glob('*.jpg') if f.name == 'th19_defence_13.jpg']
    return [fingerprint(Image.open(f)) for f in files]


def pictures(site, page, html):
    """Indirizzi delle immagini del villaggio di quella pagina (non le miniature delle basi correlate)."""
    if site == 'cocbases.com':
        # la versione grande di ogni immagine della galleria della base
        return re.findall(r'<a\s+href="(https://media\.oneclash\.com/optimized/resized-[^"\s]+?-1600w\.webp)"\s+'
                          r'class="pswp-trigger single-(?:img|slide)-link"', html)
    found = re.search(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)', html) \
        or re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image["\']', html)
    if found:
        return [urllib.parse.urljoin(page, found[1])]
    ident = re.search(r'id(\d+)$', page)
    if site == 'basemelon.com' and ident:
        # questo sito non indica og:image: la foto grande della base sta in .../bases/thNN/<numero>/md.jpg
        own = re.search(r'https://img\.basemelon\.com/bases/th\d+/%s/md\.jpg[^"\s]*' % ident[1], html)
        return [own[0]] if own else []
    return []


def collect(site, sitemap, limit, test_prints, seen, lock):
    folder = OUT / site.split('.')[0]
    folder.mkdir(parents=True, exist_ok=True)
    robots = urllib.robotparser.RobotFileParser()
    try:
        robots.parse(get(f'https://{site}/robots.txt').decode('utf-8', 'replace').splitlines())
    except Exception:
        robots.parse([])
    pages, queue = [], [f'https://{site}/{sitemap}'] if sitemap else (robots.site_maps() or [f'https://{site}/sitemap.xml'])
    while queue and len(pages) < 20000:
        time.sleep(1)
        try:
            xml = get(queue.pop()).decode('utf-8', 'replace')
        except Exception as e:
            print(site, 'mappa non letta', e, flush=True)
            continue
        for loc in re.findall(r'<loc>\s*([^<\s]+)\s*</loc>', xml):
            loc = loc.replace('&amp;', '&')
            if re.search(r'\.xml(\.gz)?($|\?)', loc):
                queue.append(loc)
            elif urllib.parse.urlsplit(loc).netloc.endswith(site) and VILLAGE.search(loc) and not OTHER.search(loc):
                pages.append(loc)
    pages = sorted(set(pages))
    random.Random(41).shuffle(pages)
    print(f'{site}: {len(pages)} pagine di villaggi', flush=True)
    saved = errors = close = 0
    for i, page in enumerate(pages, 1):
        if saved >= limit or errors > 80:
            break
        try:
            if not robots.can_fetch('generic-client', page):
                continue
            time.sleep(1)
            urls = pictures(site, page, get(page).decode('utf-8', 'replace'))
        except Exception:
            errors += 1
            continue
        for url in urls:
            if OTHER.search(url) or not robots.can_fetch('generic-client', url):
                continue
            try:
                time.sleep(1)
                data = get(url)
                image = Image.open(io.BytesIO(data)).convert('RGB')
            except Exception:
                errors += 1
                continue
            if image.width < 640 or image.height < 360:
                continue
            digest = hashlib.sha1(data).hexdigest()
            mark = fingerprint(image)
            with lock:
                if digest in seen:
                    continue
                seen.add(digest)
            if any(bin(mark ^ t).count('1') < 50 for t in test_prints):
                close += 1
                continue
            image.save(folder / f'th{VILLAGE.search(page)[1]}_{digest[:16]}.jpg', quality=93)
            saved += 1
            if saved % 100 == 0:
                print(f'{site}: {saved} salvate ({i} pagine, {errors} errori)', flush=True)
    print(f'{site}: FINE {saved} immagini, {close} scartate perché simili a immagini di prova, {errors} errori', flush=True)


def main():
    limit = int(sys.argv[1]) if len(sys.argv) > 1 else 1500
    test_prints, seen, lock = reserved(), set(), threading.Lock()
    print(f'immagini di prova da evitare: {len(test_prints)}', flush=True)
    chosen = sys.argv[2:] or list(SITES)
    workers = [threading.Thread(target=collect, args=(s, SITES[s], limit, test_prints, seen, lock)) for s in chosen]
    for w in workers:
        w.start()
    for w in workers:
        w.join()
    print(f'FINE: {len(list(OUT.rglob("*.jpg")))} immagini in {OUT.name}', flush=True)


if __name__ == '__main__':
    main()
