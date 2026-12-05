"""Modello v2: ConvNeXt-Tiny, metà scene sintetiche (con le novità TH19) e metà screenshot veri auto-etichettati.

python train_v2.py --minutes 80
"""
import argparse
import copy
import json
import math
import os
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from torch.utils.data import DataLoader, IterableDataset

from model import WEIGHTS, Detector, adapt_head, focal_loss, peaks
from synth import CLASSES, CODES, CROP, ROOT, STRIDE, Scenes, watermark

MAX_T, REAL = 640, 448
HAND = ('hf_', 'mano_', 'fix_')
HAND_CROPS = {'hf': 14, 'mano': 150, 'fix': 16}
ARCH, WIDTH = 'convnext_tiny', 128
SIZES = {c: v[0] for c, v in CLASSES.items()}


def to_row(targets):
    """targets: righe (classe, x, y, larghezza, ignora). Prima quelle certe."""
    targets = sorted(targets, key=lambda t: t[4])[:MAX_T]
    t = torch.zeros(MAX_T, 5)
    if targets:
        t[:len(targets)] = torch.tensor(targets, dtype=torch.float32)
    return t, len(targets)


class Stream(IterableDataset):
    def __init__(self, top=None):
        self.top = top

    def __iter__(self):
        random.seed(os.urandom(8))
        torch.set_num_threads(1)
        scenes = Scenes(self.top)
        while True:
            im, targets = scenes.sample(random.getrandbits(48))
            t, n = to_row([[*x, 0] for x in targets])
            yield torch.from_numpy(np.array(im)).permute(2, 0, 1), t, n


class Pool:
    def __init__(self, size, side, device):
        self.images = torch.zeros(size, 3, side, side, dtype=torch.uint8, device=device)
        self.targets = torch.zeros(size, MAX_T, 5, device=device)
        self.counts = torch.zeros(size, dtype=torch.long, device=device)
        self.size, self.written, self.error = size, 0, None

    def put(self, image, targets, n):
        i = self.written % self.size
        self.images[i], self.targets[i], self.counts[i] = image, targets, n
        self.written += 1

    def fill(self, loader):
        try:
            for item in loader:
                self.put(*item)
        except Exception as e:
            self.error = e

    def batch(self, b):
        idx = torch.randint(0, min(self.written, self.size), (b,), device=self.images.device)
        return (self.images[idx].to('cuda', non_blocking=True).float() / 255,
                self.targets[idx].to('cuda'), self.counts[idx].to('cuda'))


def load_real(pool, per_image, folder, skip=()):
    """Ritagli casuali attorno al villaggio dagli screenshot veri."""
    labels = json.loads((folder / 'labels.json').read_text())
    labels = {n: t for n, t in labels.items() if not n.startswith(tuple(skip))} if skip else labels
    names = sorted(labels)
    random.Random(3).shuffle(names)

    def cut(name):
        rng = random.Random(name)
        im = Image.open(folder / name).convert('RGB')
        targets = labels[name]
        out = []
        for _ in range(times.get(name, per_image)):
            c = rng.choice(targets)
            x0 = int(c[1] - REAL / 2 + rng.uniform(-150, 150))
            y0 = int(c[2] - REAL / 2 + rng.uniform(-150, 150))
            x0 = max(0, min(x0, im.width - REAL))
            y0 = max(0, min(y0, im.height - REAL))
            inside = [[CODES.index(code), x - x0, y - y0, w, flag] for code, x, y, w, flag in targets
                      if -20 <= x - x0 < REAL + 20 and -20 <= y - y0 < REAL + 20]
            t, n = to_row(inside)
            crop = im.crop((x0, y0, x0 + REAL, y0 + REAL))
            if rng.random() < .25:
                watermark(crop, rng)
            out.append((torch.from_numpy(np.array(crop)).permute(2, 0, 1), t, n))
        return out

    # gli screenshot etichettati a mano (hf_) valgono di più: tanti ritagli ciascuno
    # quelli con i muri tracciati a mano (mano_) sono pochissimi e preziosi: ancora di più
    hand = [n for n in names if n.startswith(HAND)]
    chosen = [n for n in names if not n.startswith(HAND)][:pool.size // per_image]
    times = {n: HAND_CROPS[n.split('_')[0]] for n in hand}
    chosen = hand + chosen
    with ThreadPoolExecutor(2) as ex:
        for start_at in range(0, len(chosen), 16):
            for crops in ex.map(cut, chosen[start_at:start_at + 16]):
                for item in crops:
                    pool.put(*item)


def augment(images, targets, counts, shift):
    b, side, device = images.shape[0], images.shape[-1], images.device
    r = lambda lo, hi, *shape: torch.empty(b, *shape, device=device).uniform_(lo, hi)
    scale, tx, ty = r(.86, 1.16), r(-shift, shift), r(-shift, shift)
    flip = torch.where(r(0, 1) < .5, -1.0, 1.0)
    theta = torch.zeros(b, 2, 3, device=device)
    theta[:, 0, 0] = (CROP / side) / (scale * flip)
    theta[:, 0, 2] = -(tx / (side / 2)) / (scale * flip)
    theta[:, 1, 1] = (CROP / side) / scale
    theta[:, 1, 2] = -(ty / (side / 2)) / scale
    grid = F.affine_grid(theta, (b, 3, CROP, CROP), align_corners=False)
    images = F.grid_sample(images, grid, align_corners=False)
    if random.random() < .25:   # simula immagini a bassa risoluzione
        small = int(CROP * random.uniform(.45, .85))
        images = F.interpolate(F.interpolate(images, small, mode='bilinear', antialias=True), CROP, mode='bilinear')
    images = images * r(.86, 1.14, 3, 1, 1)
    grey = images.mean(1, keepdim=True)
    images = grey + (images - grey) * r(.7, 1.3, 1, 1, 1)
    images = (images - .45) * r(.82, 1.18, 1, 1, 1) + .45 + r(-.1, .1, 1, 1, 1)
    images = (images + torch.randn_like(images) * r(0, .03, 1, 1, 1)).clamp(0, 1)
    # rettangoli coperti a caso: abitua alle occlusioni (truppe, scritte, effetti)
    for i in range(b):
        if random.random() < .3:
            w, h = random.randint(12, 48), random.randint(12, 48)
            x0, y0 = random.randint(0, CROP - w), random.randint(0, CROP - h)
            images[i, :, y0:y0 + h, x0:x0 + w] = images[i, :, y0:y0 + h, x0:x0 + w].mean((1, 2), keepdim=True)

    x = (targets[..., 1] - side / 2) * (scale * flip)[:, None] + CROP / 2 + tx[:, None]
    y = (targets[..., 2] - side / 2) * scale[:, None] + CROP / 2 + ty[:, None]
    width = targets[..., 3] * scale[:, None]
    present = (torch.arange(MAX_T, device=device)[None] < counts[:, None]) & (x >= 0) & (x < CROP) & (y >= 0) & (y < CROP)
    ignore = targets[..., 4] > .5
    cls = targets[..., 0].long()
    heat = heatmaps(cls, x, y, width, present & ~ignore)
    return images, heat, ignore_mask(x, y, width, present & ignore)


def window(x, y, valid, radius):
    """Indici delle celle attorno a ogni bersaglio valido."""
    b = x.shape[0]
    bi = torch.arange(b, device=x.device)[:, None].expand_as(valid)[valid]
    gx, gy = (x[valid] / STRIDE).long(), (y[valid] / STRIDE).long()
    d = torch.arange(-radius, radius + 1, device=x.device)
    dy, dx = torch.meshgrid(d, d, indexing='ij')
    dx, dy = dx.flatten()[None], dy.flatten()[None]
    px, py = gx[:, None] + dx, gy[:, None] + dy
    n = CROP // STRIDE
    inside = (px >= 0) & (px < n) & (py >= 0) & (py < n)
    return bi, px.clamp(0, n - 1), py.clamp(0, n - 1), dx, dy, inside


def heatmaps(cls, x, y, width, valid, radius=10):
    b, n = cls.shape[0], CROP // STRIDE
    heat = torch.zeros(b * len(CODES) * n * n, device=cls.device)
    bi, px, py, dx, dy, inside = window(x, y, valid, radius)
    if len(bi):
        sigma = (width[valid] / STRIDE * .09).clamp(min=.8)[:, None]
        value = torch.exp(-(dx ** 2 + dy ** 2) / (2 * sigma ** 2))
        value = value * (inside & (dx.abs() <= 3 * sigma + 1) & (dy.abs() <= 3 * sigma + 1))
        index = ((bi * len(CODES) + cls[valid])[:, None] * n + py) * n + px
        heat.scatter_reduce_(0, index.flatten(), value.flatten(), 'amax')
    return heat.view(b, len(CODES), n, n)


def ignore_mask(x, y, width, valid, radius=6):
    b, n = x.shape[0], CROP // STRIDE
    mask = torch.ones(b * n * n, device=x.device)
    bi, px, py, dx, dy, inside = window(x, y, valid, radius)
    if len(bi):
        reach = (width[valid] / STRIDE * .22).clamp(2, radius)[:, None]
        index = (bi[:, None] * n + py) * n + px
        mask[index[inside & (dx ** 2 + dy ** 2 <= reach ** 2)]] = 0
    return mask.view(b, 1, n, n)


@torch.no_grad()
def evaluate(net, val):
    net.eval()
    tp = fp = fn = 0
    for image, targets in val:
        with torch.autocast('cuda'):
            out = net(image[None].cuda().float() / 255)[0]
        left = list(targets)
        for c, x, y, _ in sorted(peaks(out, .35), key=lambda p: -p[3]):
            near = next((t for t in left if t[0] == c and math.hypot(t[1] - x, t[2] - y) < 12), None)
            if near is not None:
                left.remove(near)
                tp += 1
            else:
                fp += 1
        fn += len(left)
    return f'precisione={tp / max(1, tp + fp):.3f} richiamo={tp / max(1, tp + fn):.3f}'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--minutes', type=float, default=80)
    ap.add_argument('--resume', action='store_true')
    ap.add_argument('--init', default='rilevatore.pt', help='pesi di partenza (nome file in weights); vuoto: da zero')
    ap.add_argument('--out', default='candidato.pt')
    ap.add_argument('--pool-device', default='cuda', help='cpu: serbatoi grandi nella memoria di sistema')
    ap.add_argument('--batch', type=int, default=32)
    ap.add_argument('--synth-pool', type=int, default=5000)
    ap.add_argument('--real-pool', type=int, default=8000)
    ap.add_argument('--workers', type=int, default=os.cpu_count() or 2)
    ap.add_argument('--real', default='real5', help='cartella in data con gli screenshot etichettati')
    ap.add_argument('--arch', help='dorsale: convnext_tiny (predefinita) o convnext_small')
    ap.add_argument('--top-levels', type=int, help='scene sintetiche con i soli ultimi livelli')
    ap.add_argument('--skip', nargs='*', default=[], help='prefissi di immagini vere da non usare (es. hf_)')
    args = ap.parse_args()
    arch = args.arch or ARCH
    start = time.time()

    def log(msg):
        print(f'[{(time.time() - start) / 60:6.1f} min] {msg}', flush=True)

    log(f'GPU {torch.cuda.get_device_name(0)}, classi {len(CODES)}')
    scenes = Scenes(args.top_levels)
    val = []
    for i in range(60):
        im, targets = scenes.sample(10_000_000 + i)
        val.append((torch.from_numpy(np.array(im)).permute(2, 0, 1), [(int(a), b, c, d) for a, b, c, d in targets]))
    del scenes

    # se la dorsale di partenza è diversa si copiano solo i blocchi finali, non è una ripresa
    source = torch.load(WEIGHTS / args.init, map_location='cpu', weights_only=True) if args.init else None
    partial = bool(source) and source.get('arch') != arch
    args.resume = args.resume or (bool(args.init) and not partial)
    synth = Pool(args.synth_pool, CROP, args.pool_device)
    loader = DataLoader(Stream(args.top_levels), batch_size=None, num_workers=args.workers, prefetch_factor=6 if args.workers else None)
    threading.Thread(target=synth.fill, args=(loader,), daemon=True).start()
    folder = ROOT / 'data' / args.real
    names = [n for n in json.loads((folder / 'labels.json').read_text()) if not n.startswith(tuple(args.skip) or '\0')]
    n_real = len(names)
    per_image = max(2, min(6, args.real_pool // max(1, n_real)))
    extra = sum(HAND_CROPS[n.split('_')[0]] - per_image for n in names if n.startswith(HAND))
    real = Pool(min(args.real_pool, n_real * per_image + extra), REAL, args.pool_device)
    load_real(real, per_image, folder, args.skip)
    log(f'screenshot veri {n_real}, ritagli {real.written}')
    while synth.written < min(500, args.synth_pool):
        if synth.error:
            raise synth.error
        time.sleep(10)
        log(f'scene sintetiche {synth.written}')

    net = Detector(len(CODES), pretrained=True, width=WIDTH, arch=arch).cuda().train()
    if partial:
        # dorsale nuova dai pesi ImageNet; convoluzioni di lisciatura e testa dal modello precedente
        own = net.state_dict()
        keep = {k: v for k, v in source['model'].items() if k.startswith(('smooth.', 'head.')) and own[k].shape == v.shape}
        net.load_state_dict(keep, strict=False)
        log(f'{arch}: copiati {len(keep)} tensori finali da {args.init}')
    previous = WEIGHTS / (args.init or args.out)
    if args.resume:
        data = torch.load(previous, map_location='cuda', weights_only=True)
        state = data['model']
        if data['codes'] != CODES:
            state = adapt_head(state, data['codes'], CODES, net.state_dict())
            log(f'classi cambiate: nuove {[c for c in CODES if c not in data["codes"]]}')
        net.load_state_dict(state)
        log(f'ripreso dai pesi di {previous.name}')
    ema = copy.deepcopy(net).eval()
    backbone = list(net.layers.parameters())
    ids = {id(p) for p in backbone}
    groups = [{'params': backbone, 'base': 1.5e-4}, {'params': [p for p in net.parameters() if id(p) not in ids], 'base': 7e-4}]
    opt = torch.optim.AdamW(groups, lr=1e-4, weight_decay=.05)
    scaler = torch.amp.GradScaler('cuda')
    torch.backends.cudnn.benchmark = True
    WEIGHTS.mkdir(exist_ok=True)
    ckpt = WEIGHTS / args.out

    def save():
        state = {k: v.half() if v.is_floating_point() else v for k, v in ema.state_dict().items()}
        torch.save({'model': state, 'codes': CODES, 'arch': arch, 'width': WIDTH, 'step': step}, ckpt)

    step, running = 0, []
    t0 = last_save = last_eval = time.time()
    total = args.minutes * 60
    half = args.batch // 2
    while (frac := (time.time() - t0) / total) < 1:
        warm = min(1, (step + 1) / 400)
        for g in opt.param_groups:
            g['lr'] = g['base'] * warm * (.02 + .98 * .5 * (1 + math.cos(math.pi * frac)))
        a = augment(*synth.batch(args.batch - half), shift=40)
        b = augment(*real.batch(half), shift=40)
        images, heat = torch.cat([a[0], b[0]]), torch.cat([a[1], b[1]])
        # sugli screenshot veri lo sfondo pesa meno: qualche oggetto può mancare dalle etichette
        weight = torch.cat([a[2], b[2] * .7])
        with torch.autocast('cuda'):
            out = net(images)
        loss = focal_loss(out, heat, weight)
        opt.zero_grad(set_to_none=True)
        scaler.scale(loss).backward()
        scaler.unscale_(opt)
        torch.nn.utils.clip_grad_norm_(net.parameters(), 10)
        scaler.step(opt)
        scaler.update()
        step += 1
        decay = min(.999, (step + (3000 if args.resume else 0)) / (step + (3000 if args.resume else 0) + 100))
        with torch.no_grad():
            for e, p in zip(ema.state_dict().values(), net.state_dict().values()):
                if e.is_floating_point():
                    e.lerp_(p, 1 - decay)
                else:
                    e.copy_(p)
        running.append(loss.detach())
        if step % 200 == 0:
            log(f'passo {step}  {step * args.batch / (time.time() - t0):.0f} img/s  scene generate {synth.written}'
                f'  perdita {torch.stack(running).mean().item():.3f}')
            running = []
        if time.time() - last_save > 240:
            save()
            last_save = time.time()
        if time.time() - last_eval > 600:
            log('validazione sintetica ' + evaluate(ema, val))
            last_eval = time.time()
        if synth.error:
            raise synth.error
    save()
    log('validazione sintetica ' + evaluate(ema, val))
    log(f'FINE: {step} passi, modello in {ckpt}')
    os._exit(0)


if __name__ == '__main__':
    main()
