"""Riconosce le immagini che sono collage di più villaggi (riquadri separati da righe chiare) e le toglie.

python collage.py cerca foglio.jpg        elenca i sospetti in data/real5
python collage.py applica                 li toglie dalle etichette (salvati in data/real5/collage.json)
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from synth import ROOT

DATA = ROOT / 'data' / 'real5'


def separators(image):
    """Quante righe e colonne chiare e sottili attraversano un lungo tratto dell'immagine."""
    a = np.asarray(image.convert('RGB'), dtype=np.int16)
    # chiaro e poco colorato: le cornici sono bianche, la sabbia e i muri no
    white = (a.min(2) > 200) & (a.max(2) - a.min(2) < 35)
    found = 0
    for mask in (white, white.T):
        h, w = mask.shape
        for part in (mask[:int(h * .45)], mask[int(h * .55):]):
            share = part.mean(0)
            lines = np.flatnonzero(share[int(w * .12):int(w * .88)] > .7) + int(w * .12)
            # solo righe sottili: una zona chiara larga (neve, cielo) non è una cornice
            groups = np.split(lines, np.flatnonzero(np.diff(lines) > 1) + 1) if len(lines) else []
            found += sum(1 for g in groups if 1 <= len(g) <= 14)
    return found


def main():
    labels = json.loads((DATA / 'labels.json').read_text())
    if sys.argv[1] == 'cerca':
        hits = []
        for i, name in enumerate(sorted(labels)):
            if name.removeprefix('fix_').startswith('th') and separators(Image.open(DATA / name)):
                hits.append(name)
        (DATA / 'collage_sospetti.json').write_text(json.dumps(hits))
        print('sospetti', len(hits), 'su', len(labels))
        sheet = Image.new('RGB', (8 * 240, max(1, (min(len(hits), 80) + 7) // 8) * 150), (0, 0, 0))
        draw = ImageDraw.Draw(sheet)
        for k, name in enumerate(hits[::max(1, len(hits) // 80)][:80]):
            im = Image.open(DATA / name)
            im.thumbnail((236, 134))
            x, y = k % 8 * 240, k // 8 * 150
            sheet.paste(im, (x, y + 14))
            draw.text((x + 2, y + 2), str(k), fill=(255, 255, 0))
        sheet.save(sys.argv[2], quality=90)
    else:
        hits = json.loads((DATA / 'collage_sospetti.json').read_text())
        # via anche i "disegni" fatti di soli muri: non sono villaggi veri
        art = [n for n, t in labels.items() if n.removeprefix('fix_').startswith('th')
               and sum(x[0] != 'W' and not x[4] for x in t) < 20]
        print('disegni di muri', len(art), '| collage', len(hits))
        removed = {n: labels.pop(n) for n in set(hits) | set(art) if n in labels}
        (DATA / 'collage.json').write_text(json.dumps(removed))
        (DATA / 'labels.json').write_text(json.dumps(labels))
        print(f'FINE: tolte {len(removed)} immagini, restano {len(labels)}')


if __name__ == '__main__':
    main()
