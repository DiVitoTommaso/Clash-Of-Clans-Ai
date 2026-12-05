"""Miniature di unità, incantesimi ed equipaggiamenti per la pagina del simulatore: sim/img/<id>.png.

Le immagini del gioco sono di Supercell: servono solo per la visualizzazione in locale.   python -E sim/make_images.py
"""
import json
import re
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
ART = HERE.parent / 'data' / 'spr' / 'images' / 'home'
OUT = HERE / 'img'
db = json.loads((HERE / 'db.js').read_text(encoding='utf-8').split('const SIM_DB = ', 1)[1].rsplit(';\nif', 1)[0])


def level(path):
    digits = re.findall(r'\d+', path.stem)
    return int(digits[-1]) if digits else 0


def pick(folder):
    """L'icona della cartella, altrimenti il disegno del livello più alto."""
    if not folder.is_dir():
        return None
    direct = folder / 'icon.png'
    if direct.exists():
        return direct
    files = sorted(folder.rglob('*.png'), key=lambda f: (f.name != 'icon.png', -level(f)))
    return files[0] if files else None


def find(section, key, spec):
    if section == 'troops':
        if spec.get('base'):
            return pick(ART / 'troops' / spec['base'] / 'super') or pick(ART / 'troops' / spec['base'])
        return pick(ART / 'troops' / key)
    folder = {'siege': 'siege-machines', 'heroes': 'heroes', 'pets': 'pets', 'spells': 'spells', 'guardians': 'guardians',
              'equipment': 'hero-equipment'}[section]
    return pick(ART / folder / key) or next(iter(sorted((ART / folder).rglob(f'{key}*.png'))), None)


OUT.mkdir(exist_ok=True)
made, missing = 0, []
for section in ('troops', 'siege', 'heroes', 'pets', 'spells', 'guardians', 'equipment'):
    for key, spec in db[section].items():
        source = find(section, key, spec)
        # diversi file ".png" del pacchetto sono in realtà WebP
        if not source or source.read_bytes()[:4] not in (b'\x89PNG', b'RIFF'):
            missing.append(key)
            continue
        image = Image.open(source).convert('RGBA')
        box = image.getchannel('A').point(lambda a: 255 if a > 16 else 0).getbbox()
        if box:
            image = image.crop(box)
        image.thumbnail((112, 112), Image.LANCZOS)
        image.save(OUT / f'{key}.png')
        made += 1
(OUT / 'elenco.js').write_text('const SIM_IMAGES = ' + json.dumps(sorted(f.stem for f in OUT.glob('*.png'))) + ';\n', encoding='utf-8')
print(f'{made} miniature; senza disegno: {missing}')
