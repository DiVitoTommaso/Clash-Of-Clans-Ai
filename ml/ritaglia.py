"""Ritaglia un edificio da uno screenshot vero, per le novità i cui disegni non somigliano a quelli in gioco.

python ritaglia.py CLASSE immagine.jpg "x,y x,y x,y ..." [--cella pixel]
I punti sono il contorno dell'edificio in pixel dell'immagine. La larghezza di una cella si stima con il
riconoscitore (o si indica con --cella). Il risultato va in data/crops/<classe>_<immagine>.png: il generatore lo
usa subito e al giro successivo l'edificio viene cercato in tutte le immagini (serve "soglia_ritaglio" nel
catalogo). Usare solo immagini che non servono da prova.
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw

from synth import CLASSES, REAL_TILE, ROOT


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('classe', choices=list(CLASSES))
    ap.add_argument('immagine', type=Path)
    ap.add_argument('contorno')
    ap.add_argument('--cella', type=float, help='larghezza di una cella nell\'immagine, in pixel')
    args = ap.parse_args()
    points = [tuple(float(v) for v in p.split(',')) for p in args.contorno.split()]
    if len(points) < 3:
        raise SystemExit('servono almeno tre punti')
    image = Image.open(args.immagine).convert('RGBA')
    tile = args.cella
    if not tile:
        from detect import Pipeline
        result = Pipeline().detect(image.convert('RGB'))
        if not result['quad']:
            raise SystemExit('griglia non trovata: indica --cella')
        q = result['quad']
        tile = abs(q[1][0] - q[3][0]) / 44
    mask = Image.new('L', (image.width * 4, image.height * 4), 0)
    ImageDraw.Draw(mask).polygon([(x * 4, y * 4) for x, y in points], fill=255)
    mask = mask.resize(image.size, Image.LANCZOS)
    image.putalpha(mask)
    cut = image.crop(mask.point(lambda a: 255 if a > 24 else 0).getbbox())
    out = ROOT / 'data' / 'crops' / f'{args.classe}_{args.immagine.stem}.png'
    out.parent.mkdir(exist_ok=True)
    scaled = cut.resize((round(cut.width * REAL_TILE / tile), round(cut.height * REAL_TILE / tile)), Image.LANCZOS)
    scaled.save(out)
    size = CLASSES[args.classe][0]
    print(f'cella {tile:.1f} px | ritaglio {cut.size[0]}x{cut.size[1]} px, larghezza {cut.width / (size * tile):.2f} '
          f'della base ({size}x{size}) | salvato in {out}')


if __name__ == '__main__':
    main()
