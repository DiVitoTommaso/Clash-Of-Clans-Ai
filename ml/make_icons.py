"""Prepara le icone del visualizzatore dagli sprite già scaricati.  python make_icons.py

Scrive icons/<codice>.png e icons/icons.js (scala di ogni icona rispetto al suo spazio in griglia).
Le immagini del gioco sono di Supercell: servono solo per la visualizzazione in locale.
"""
import json

from PIL import Image

from synth import CLASSES, EXTRA, OWN_FACTORS, ROOT, SPR, Scenes, level_of, load_sprite

OUT = ROOT / 'icons'
CELL = 128  # pixel per cella: gli sprite restano alla risoluzione originale, nitidi anche con lo zoom
ICON_CELL = 64  # pixel per cella dei ritagli veri del santuario


# dove la scelta automatica non è la migliore: classe -> file in data/
PREFERRED = {'TH': 'th19/blog_th19_wizard-hall.webp',
             # lo sprite del pacchetto principale è piccolo e ha un riquadro a terra
             'WS': 'ck/buildings/workshop/workshop-8.png'}


def choose(scenes, code):
    """Lo sprite da mostrare: l'arte del Municipio 19 se c'è, altrimenti il livello più alto disponibile."""
    size, _, folders = CLASSES[code]
    cap = int(size * CELL * 1.3)
    if code in PREFERRED and (ROOT / 'data' / PREFERRED[code]).exists():
        path = ROOT / 'data' / PREFERRED[code]
        return load_sprite(path, cap), OWN_FACTORS.get(path.stem, scenes.factor[code])
    for name, c in EXTRA['th19'].items():
        path = ROOT / 'data' / 'th19' / f'{name}.webp'
        if c == code and path.exists():
            return load_sprite(path, cap), OWN_FACTORS.get(name, scenes.factor[code])
    if folders:
        # il primo elenco è la versione normale dell'edificio
        files = [f for f in sorted((SPR / folders[0]).glob('*.png'), key=level_of) if f.read_bytes()[:1] != b'<']
        if files:
            return load_sprite(files[-1], cap), scenes.factor[code]
    sprite = scenes.extra[code][-1]
    return sprite, scenes.own.get(id(sprite), scenes.factor[code])


def main():
    import synth
    synth.TILE_W = CELL           # gli sprite vanno caricati alla risoluzione delle icone
    scenes = Scenes()
    OUT.mkdir(exist_ok=True)
    table = {}
    for code in CLASSES:
        sprite, factor = choose(scenes, code)
        sprite.save(OUT / f'{code}.png')
        table[code] = round(float(factor), 3)
    for path in sorted((SPR / 'army-buildings' / 'hero-banner').glob('*.png')):
        load_sprite(path, int(CLASSES['HB'][0] * CELL * 1.3)).save(OUT / f'HB_{path.stem}.png')
        table[f'HB_{path.stem}'] = table['HB']
    # santuario: ritagli veri per i guardiani visti negli screenshot (data/varianti/guardian_icon, a ICON_CELL pixel
    # per cella e con la base appoggiata come gli altri disegni); per lo Smasher il disegno predefinito, che mostra lui
    for name in ('longshot', 'logger', 'smasher'):
        path = ROOT / 'data' / 'varianti' / 'guardian_icon' / f'{name}.png'
        if path.exists():
            image = Image.open(path).convert('RGBA')
            table[f'GU_{name}'] = round(image.width / (CLASSES['GU'][0] * ICON_CELL), 3)
        else:
            image = Image.open(OUT / 'GU.png')
            table[f'GU_{name}'] = table['GU']
        image.save(OUT / f'GU_{name}.png')
    (OUT / 'icons.js').write_text('const ICON_SCALE = ' + json.dumps(table) + ';\n', encoding='utf-8')
    sheet = Image.new('RGB', (10 * 150, (len(table) + 9) // 10 * 160), (80, 130, 60))
    from PIL import ImageDraw
    draw = ImageDraw.Draw(sheet)
    for i, code in enumerate(table):
        icon = Image.open(OUT / f'{code}.png').convert('RGBA')
        icon.thumbnail((140, 140))
        x, y = (i % 10) * 150, (i // 10) * 160
        sheet.paste(icon, (x + 5, y + 18), icon)
        draw.text((x + 4, y + 3), code, fill=(255, 255, 255))
    import sys
    if len(sys.argv) > 1:
        sheet.save(sys.argv[1], quality=90)
    print(len(table), 'icone in', OUT.name)


if __name__ == '__main__':
    main()
