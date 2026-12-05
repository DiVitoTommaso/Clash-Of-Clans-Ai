"""Villaggi sintetici etichettati, composti con gli sprite su una griglia isometrica."""
import io
import json
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SPR = ROOT / 'data' / 'spr' / 'images' / 'home'
TILE_W, RATIO = 32.0, 0.75   # larghezza del rombo di una cella nell'input della rete
CROP, STRIDE = 384, 4
# larghezze misurate su screenshot veri, diverse da quella della classe
REAL_TILE = 48.3   # larghezza di una cella nello screenshot da cui vengono i ritagli

# Edifici, lati, larghezze dei disegni, limiti: tutto sta in catalogo.json (vedi AGGIORNARE.md).
# L'ordine delle voci è quello dei canali della rete: le novità si aggiungono in fondo.
CATALOG = json.loads((Path(__file__).with_name('catalogo.json')).read_text(encoding='utf-8'))
# codice: (lato in celle, fattore larghezza sprite / larghezza base, cartelle in SPR)
CLASSES = {e['codice']: (e['lato'], e['larghezza'], e['cartelle']) for e in CATALOG}
# disegni fuori dal pacchetto principale: cartella in data -> {nome file: classe}
EXTRA, OWN_FACTORS = {}, {}
for _entry in CATALOG:
    for _item in _entry.get('altri_disegni', []):
        _folder, _name = _item['file'].removesuffix('.webp').split('/')
        EXTRA.setdefault(_folder, {})[_name] = _entry['codice']
        if 'larghezza' in _item:
            OWN_FACTORS[_name] = _item['larghezza']
CODES = list(CLASSES)
DISTRACTORS = ['troops', 'heroes', 'pets', 'guardians', 'siege-machines']


def level_of(path):
    digits = ''.join(c for c in path.stem.split('-')[-1] if c.isdigit())
    return int(digits) if digits else 1


def load_sprite(path, max_side):
    im = Image.open(path).convert('RGBA')
    box = im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
    if box:
        im = im.crop(box)
    if max(im.size) > max_side:
        im.thumbnail((max_side, max_side), Image.LANCZOS)
    return im


class Scenes:
    def __init__(self, top=None):
        """top: se dato, di ogni edificio si usano solo gli ultimi "top" livelli (Municipi alti)."""
        self.top = top
        self.sprites, self.factor, self.extra, self.own = {}, {}, {}, {}
        self.fonts = {}
        for code, (size, factor, folders) in CLASSES.items():
            files = []
            for folder in folders:
                # un file nel repository è in realtà una pagina HTML: lo si salta
                found = [f for f in sorted((SPR / folder).glob('*.png'), key=level_of) if f.read_bytes()[:1] != b'<']
                # file senza numero di livello sono varianti (stendardi dei diversi eroi): valgono tutte
                variants = not any(c.isdigit() for f in found for c in f.stem.split('-')[-1])
                files += [(f, variants or i >= len(found) - (top or 6)) for i, f in enumerate(found)]
            cap = int(size * TILE_W * 1.3)
            self.sprites[code] = [(load_sprite(f, cap), top) for f, top in files]
            # con i soli livelli alti si lascia fuori la raccolta "cb", di livello e inquadratura incerti
            extra = [ROOT / 'data' / folder / f'{name}.webp' for folder, names in EXTRA.items()
                     if not (top and folder == 'cb' and files)
                     for name, c in names.items() if c == code]
            # il disegno del blog della torre spinata è un render molto diverso dal gioco: con un ritaglio vero non serve
            if any((ROOT / 'data' / 'crops').glob('PK_*.png')):
                extra = [f for f in extra if f.stem != 'blog_th19_spiky-tower']
            self.extra[code] = []
            for f in extra:
                if not f.exists():
                    continue
                sprite = load_sprite(f, cap)
                if f.stem in OWN_FACTORS:
                    self.own[id(sprite)] = OWN_FACTORS[f.stem]
                # il Municipio 19 in gioco compare quasi sempre in una di queste tre versioni
                self.extra[code] += [sprite] * (4 if f.stem.endswith('-hall') else 1)
            # ritagli da screenshot veri: data/crops/<classe>_*.png, con la loro scala misurata
            for f in sorted((ROOT / 'data' / 'crops').glob(f'{code}_*.png')):
                real = load_sprite(f, 10_000)
                sprite = load_sprite(f, cap)
                self.own[id(sprite)] = real.width / (size * REAL_TILE)
                self.extra[code].append(sprite)
            if not files and not self.extra[code]:
                raise FileNotFoundError(f'nessuno sprite per {code}')
            self.factor[code] = factor
        self.high = {c: [s for s, top in v if top] for c, v in self.sprites.items()}
        self.distract = [load_sprite(f, 90) for d in DISTRACTORS for f in sorted((SPR / d).rglob('*.png'))[::3]]
        # bordi degli screenshot veri: solo scenografia, usata come sfondo senza oggetti
        self.scenery = []
        for f in sorted((ROOT / 'data' / 'screens').glob('*.jpg'))[::4]:
            im = Image.open(f).convert('RGB')
            w, h = im.size
            k = .65
            for box in ((0, 0, .17, .42), (.83, 0, 1, .42), (0, .62, .17, 1), (.83, .62, 1, 1)):
                part = im.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)))
                self.scenery.append(part.resize((int(part.width * k), int(part.height * k))))
        try:
            self.font = ImageFont.truetype('arial.ttf', 40)
        except OSError:
            self.font = ImageFont.load_default()

    def small_font(self, size):
        if size not in self.fonts:
            try:
                self.fonts[size] = ImageFont.truetype('DejaVuSans-Bold.ttf', size)
            except OSError:
                self.fonts[size] = ImageFont.load_default(size)
        return self.fonts[size]

    def pick(self, code, rng):
        old, new = self.sprites[code], self.extra[code]
        if new and (not old or rng.random() < .35):
            return rng.choice(new)
        # conta soprattutto l'aspetto dei Municipi 17-19: quasi sempre uno degli ultimi livelli
        return rng.choice(self.high[code] if self.top or rng.random() < .85 else [s for s, _ in old])

    def sample(self, seed=None, size=CROP, many_walls=False):
        """size: lato della scena in pixel. many_walls: scene ricche di muri per il modello a celle.

        Dopo la chiamata self.geometry = (origine x, origine y, w, h, celle dei muri) per il ritaglio restituito.
        """
        rng = random.Random(seed)
        w = TILE_W * rng.uniform(.82, 1.2)
        h = w * RATIO * rng.uniform(.97, 1.03)
        margin = 64
        side = size + margin * 2
        ox, oy = side / 2 + rng.uniform(-w, w), rng.uniform(-h, h)

        def screen(u, v):
            return ox + (u - v) * w / 2, oy + (u + v) * h / 2

        reach = int(side / h + side / w) + 4
        cells = [(u, v) for u in range(-reach, reach) for v in range(-reach, reach)
                 if -60 < screen(u + .5, v + .5)[0] < side + 60 and -60 < screen(u + .5, v + .5)[1] < side + 60]
        valid = set(cells)

        # prato a scacchi
        hue = np.array([rng.uniform(90, 175), rng.uniform(115, 180), rng.uniform(20, 75)])
        canvas = Image.new('RGB', (side, side), tuple(int(c) for c in hue))
        draw = ImageDraw.Draw(canvas)
        if rng.random() < .25:   # terreni di guerra e stagionali: marrone, sabbia, scuro
            hue = np.array(rng.choice([(140, 108, 62), (172, 142, 92), (96, 82, 58), (118, 128, 70), (84, 110, 96)]), float)
            hue += rng.uniform(-18, 18)
        delta = rng.uniform(4, 16)
        for u, v in cells:
            c = hue + (delta if (u + v) % 2 else -delta) / 2 + rng.uniform(-4, 4)
            draw.polygon([screen(u, v), screen(u + 1, v), screen(u + 1, v + 1), screen(u, v + 1)],
                         fill=tuple(int(max(0, min(255, x))) for x in c))
        noise = np.random.default_rng(rng.getrandbits(32)).normal(0, rng.uniform(4, 13), (side // 2, side // 2, 1))
        noise = np.array(Image.fromarray(np.clip(noise + 128, 0, 255).astype(np.uint8)[..., 0]).resize((side, side)))
        canvas = Image.fromarray(np.clip(np.asarray(canvas, np.int16) + noise[..., None].astype(np.int16) - 128, 0, 255).astype(np.uint8))

        negative = rng.random() < .04
        if self.scenery and (negative or rng.random() < .15):
            for _ in range(8 if negative else rng.randint(1, 2)):
                patch = rng.choice(self.scenery)
                canvas.paste(patch, (rng.randint(-100, side - 100), rng.randint(-60, side - 60)))
        used, objects, walls = set(), [], set()

        def put(code, u, v):
            s = CLASSES[code][0]
            block = [(u + i, v + j) for i in range(s) for j in range(s)]
            if any(b in used or b not in valid for b in block):
                return False
            used.update(block)
            objects.append((code, u, v, s))
            return True

        if not negative:
            if many_walls:
                # scalinate diagonali e paletti isolati, frequenti nei villaggi veri
                for _ in range(rng.randint(0, 8)):
                    u, v = rng.choice(cells)
                    du, dv = rng.choice([(1, 1), (1, -1)])
                    for i in range(rng.randint(3, 14)):
                        a = (u + du * ((i + 1) // 2), v + dv * (i // 2))
                        if put('W', *a):
                            walls.add(a)
                for _ in range(rng.randint(0, 14)):
                    a = rng.choice(cells)
                    if put('W', *a):
                        walls.add(a)
            # strutture di muri: contorni di rettangoli e segmenti
            for _ in range(rng.randint(4, 22) if many_walls else rng.choice([0, 1, 2, 3, 4, 5, 6])):
                u, v = rng.choice(cells)
                a, b = rng.randint(2, 10), rng.randint(2, 10)
                shape = rng.random()
                line = [(u + i, v) for i in range(a)] + [(u, v + j) for j in range(b)]
                if shape < .6:
                    line += [(u + i, v + b) for i in range(a + 1)] + [(u + a, v + j) for j in range(b)]
                elif shape < .7:
                    line = [(u + i, v + j) for i in range(a // 2 + 1) for j in range(b // 2 + 1)]
                for cu, cv in line:
                    if put('W', cu, cv):
                        walls.add((cu, cv))
            target = rng.uniform(.25, .85) * len(cells)
            for _ in range(900 * (size // CROP) ** 2):
                if len(used) >= target:
                    break
                code = rng.choice(CODES)
                if code == 'W' or (CLASSES[code][0] == 1 and rng.random() < .5):
                    continue
                u, v = rng.choice(cells)
                if put(code, u, v) and rng.random() < .35:   # gruppi affiancati dello stesso tipo
                    s = CLASSES[code][0]
                    put(code, u + s, v) or put(code, u, v + s)

        wall_sprite = self.pick('W', rng)
        arr = np.asarray(wall_sprite)
        wall_colour = np.median(arr[arr[..., 3] > 200][:, :3], axis=0) if (arr[..., 3] > 200).any() else np.array([90, 80, 110])
        targets = []
        draw_list = [(u + v + s, 0, code, u, v, s) for code, u, v, s in objects]
        free = [c for c in cells if c not in used]
        for u, v in rng.sample(free, min(len(free), rng.choice([0, 0, 2, 5, 10]))):
            draw_list.append((u + v + 1.1, 1, None, u, v, 1))
        draw = ImageDraw.Draw(canvas)
        shade = ImageDraw.Draw(canvas, 'RGBA')
        connect = rng.random() < .85
        for _, kind, code, u, v, s in sorted(draw_list, key=lambda d: d[0]):
            cx, cy = screen(u + s / 2, v + s / 2)
            if kind == 1:
                sp = rng.choice(self.distract)
                k = rng.uniform(.5, 1.3) * w / max(sp.size)
                sp = sp.resize((max(2, int(sp.width * k)), max(2, int(sp.height * k))), Image.BILINEAR)
                canvas.paste(sp, (int(cx - sp.width / 2), int(cy - sp.height * .8)), sp)
                continue
            sp = wall_sprite if code == 'W' else self.pick(code, rng)
            factor = self.own.get(id(sp), self.factor[code])
            if rng.random() < .25 and code in ('CN', 'XB', 'AD', 'AS', 'MO', 'SS', 'MN', 'RI'):
                sp = sp.transpose(Image.FLIP_LEFT_RIGHT)
            bw = s * w * factor * rng.uniform(.9, 1.1)
            bh = bw * sp.height / sp.width
            bottom = cy + min(bw * RATIO / 2, bh / 2) + rng.uniform(-.05, .05) * w
            if code != 'W' and rng.random() < .5:   # ombra / piazzola
                shade.polygon([screen(u + .15, v + .15), screen(u + s - .15, v + .15),
                               screen(u + s - .15, v + s - .15), screen(u + .15, v + s - .15)],
                              fill=(30, 40, 20, rng.randint(30, 90)))
            if code == 'W' and connect:
                for du, dv in ((-1, 0), (0, -1)):   # trave verso il muro già disegnato dietro
                    if (u + du, v + dv) in walls:
                        nx, ny = screen(u + du + .5, v + dv + .5)
                        lift = bh * .22
                        draw.line([(nx, ny - lift), (cx, cy - lift)], fill=tuple(int(c * .65) for c in wall_colour), width=int(w * .30))
                        draw.line([(nx, ny - lift - w * .1), (cx, cy - lift - w * .1)], fill=tuple(int(c) for c in wall_colour), width=int(w * .14))
            sp2 = sp.resize((max(2, int(bw)), max(2, int(bh))), Image.BILINEAR)
            canvas.paste(sp2, (int(round(cx - bw / 2)), int(round(bottom - bh))), sp2)
            targets.append((CODES.index(code), cx - margin, cy - margin, s * w))

        # in guerra il castello del clan ha sopra stemma e nome del clan; qua e là barre della vita
        overlay = ImageDraw.Draw(canvas)
        for cls, x, y, size_px in targets:
            code = CODES[cls]
            x, y = x + margin, y + margin
            if code == 'CC' and rng.random() < .55:
                r = w * rng.uniform(.35, .55)
                top = y - w * rng.uniform(.9, 1.4)
                colours = [tuple(rng.randint(30, 255) for _ in range(3)) for _ in range(3)]
                overlay.polygon([(x - r, top - r), (x + r, top - r), (x + r * .85, top + r * .5), (x, top + r),
                                 (x - r * .85, top + r * .5)], fill=colours[0], outline=(240, 200, 80))
                overlay.ellipse([x - r * .5, top - r * .6, x + r * .5, top + r * .4], fill=colours[1])
                overlay.rectangle([x - r * .15, top - r * .5, x + r * .15, top + r * .3], fill=colours[2])
                if rng.random() < .85:
                    name = ''.join(rng.choice('ABCDEFGHILMNOPRSTUVZabcdeghilmnorstu  ') for _ in range(rng.randint(5, 14)))
                    font = self.small_font(int(w * rng.uniform(.38, .55)))
                    overlay.text((x, top + r * rng.uniform(1.0, 1.6)), name, font=font, anchor='mm',
                                 fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))
            elif code != 'W' and rng.random() < .04:
                top = y - size_px * .35
                overlay.rectangle([x - w * .6, top, x + w * .6, top + w * .14], fill=(30, 20, 40))
                overlay.rectangle([x - w * .58, top + 1, x - w * .58 + w * 1.16 * rng.random(), top + w * .12],
                                  fill=rng.choice([(150, 70, 200), (80, 220, 80), (230, 180, 40)]))

        # disturbi: filigrana, bagliori, scritte
        if rng.random() < .6:
            layer = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
            d = ImageDraw.Draw(layer)
            d.text((rng.randint(0, side // 2), rng.randint(0, side - 60)), 'sample-watermark.com',
                   font=self.font, fill=(255, 255, 255, rng.randint(40, 110)))
            layer = layer.rotate(rng.uniform(-45, 45))
            for _ in range(rng.randint(0, 6)):
                x, y, r = rng.randint(0, side), rng.randint(0, side), rng.randint(3, 18)
                ImageDraw.Draw(layer).ellipse([x - r, y - r, x + r, y + r],
                                              fill=(255, rng.randint(150, 255), rng.randint(60, 255), rng.randint(40, 120)))
            canvas.paste(layer, (0, 0), layer)

        canvas = canvas.crop((margin, margin, margin + size, margin + size))
        if rng.random() < .35:
            watermark(canvas, rng)
        self.geometry = (ox - margin, oy - margin, w, h, walls)
        for enhancer, lo, hi in ((ImageEnhance.Brightness, .75, 1.2), (ImageEnhance.Contrast, .8, 1.2),
                                 (ImageEnhance.Color, .75, 1.25)):
            canvas = enhancer(canvas).enhance(rng.uniform(lo, hi))
        if rng.random() < .5:
            canvas = canvas.filter(ImageFilter.GaussianBlur(rng.uniform(0, .9)))
        if rng.random() < .35:   # screenshot piccoli o ricompressi
            side_small = int(size * rng.uniform(.4, .85))
            canvas = canvas.resize((side_small, side_small), Image.BILINEAR).resize((size, size), Image.BICUBIC)
        if rng.random() < .6:
            buf = io.BytesIO()
            canvas.save(buf, 'JPEG', quality=rng.randint(55, 92))
            canvas = Image.open(buf).convert('RGB')
        return canvas, [t for t in targets if 0 <= t[1] < size and 0 <= t[2] < size]


def watermark(image, rng):
    """Scritta grande semitrasparente di traverso, come le filigrane dei siti di layout (copre parte del villaggio)."""
    w, h = image.size
    size = 8 * max(3, round(rng.uniform(.06, .2) * min(w, h) / 8))
    try:
        font = ImageFont.truetype('DejaVuSans-Bold.ttf', size)
    except OSError:
        font = ImageFont.load_default(size)
    text = ''.join(rng.choice('abcdefghilmnoprstuvz') for _ in range(rng.randint(6, 14)))
    text = text.capitalize() if rng.random() < .5 else text + '.com'
    colour = rng.choice([(255, 255, 255), (255, 255, 255), (200, 40, 40), (20, 20, 20), (240, 200, 60)])
    alpha = rng.randint(45, 150)
    stamp = Image.new('RGBA', (int(font.getlength(text)) + 12, int(size * 1.5)), (0, 0, 0, 0))
    ImageDraw.Draw(stamp).text((6, 2), text, font=font, fill=(*colour, alpha),
                               stroke_width=rng.choice((0, 0, 2)), stroke_fill=(90, 90, 90, alpha // 2))
    stamp = stamp.rotate(rng.uniform(-45, 45), expand=True, resample=Image.BILINEAR)
    place = (int(rng.uniform(.2, .8) * w - stamp.width / 2), int(rng.uniform(.2, .8) * h - stamp.height / 2))
    image.paste(stamp, place, stamp)


def heatmap(targets):
    n = CROP // STRIDE
    heat = np.zeros((len(CODES), n, n), np.float32)
    yy, xx = np.mgrid[0:n, 0:n]
    for cls, x, y, width in targets:
        gx, gy = int(x / STRIDE), int(y / STRIDE)
        sigma = max(.8, width / STRIDE * .09)
        r = int(3 * sigma) + 1
        x0, x1, y0, y1 = max(0, gx - r), min(n, gx + r + 1), max(0, gy - r), min(n, gy + r + 1)
        g = np.exp(-((xx[y0:y1, x0:x1] - gx) ** 2 + (yy[y0:y1, x0:x1] - gy) ** 2) / (2 * sigma ** 2))
        np.maximum(heat[cls, y0:y1, x0:x1], g, out=heat[cls, y0:y1, x0:x1])
    return heat


if __name__ == '__main__':
    import sys
    scenes = Scenes()
    sheet = Image.new('RGB', (CROP * 3, CROP * 2))
    for i in range(6):
        im, targets = scenes.sample(i + 1)
        d = ImageDraw.Draw(im)
        for cls, x, y, _ in targets:
            if CODES[cls] != 'W':
                d.text((x - 6, y - 5), CODES[cls], fill='white')
            d.point((x, y), fill='red')
        sheet.paste(im, ((i % 3) * CROP, (i // 3) * CROP))
    sheet.save(sys.argv[1])
