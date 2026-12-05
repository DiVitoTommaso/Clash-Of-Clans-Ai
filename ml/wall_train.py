"""Addestra il modello a celle dei muri su scene sintetiche, screenshot auto-etichettati e muri tracciati a mano.

python wall_train.py --init candidato.pt --out muri_candidato.pt --minutes 45
Le immagini di prova (walls_hand.json, uso "prova") non vengono mai lette.
"""
import argparse
import copy
import io
import json
import math
import os
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from torch.utils.data import DataLoader, IterableDataset

from detect import SIZES, fit_grid
from model import WEIGHTS
from synth import ROOT, TILE_W, Scenes
from wallnet import CELL, CELLS, MARGIN, WallNet, rectify, to_tile
from walls_eval import find, truth

PATCH = 24          # celle per lato dei ritagli di addestramento
SCENE = 768


def inside(image, origin, eu, ev, first, cells):
    """1 dove il centro della cella cade dentro l'immagine, 0 fuori."""
    u = first[0] + np.arange(cells) + .5
    v = first[1] + np.arange(cells) + .5
    x = origin[0] + eu[0] * u[None, :] + ev[0] * v[:, None]
    y = origin[1] + eu[1] * u[None, :] + ev[1] * v[:, None]
    return ((x >= 0) & (x < image.width) & (y >= 0) & (y < image.height)).astype(np.float32)


def tensor(view):
    return torch.from_numpy(np.array(view)).permute(2, 0, 1)


def recompress(image, rng):
    """Degrado nello spazio dell'immagine: ricompressione forte e ridimensionamento."""
    if rng.random() < .5:
        k = rng.uniform(.35, .8)
        size = image.size
        image = image.resize((int(size[0] * k), int(size[1] * k)), Image.BILINEAR).resize(size, Image.BILINEAR)
    buffer = io.BytesIO()
    image.save(buffer, 'JPEG', quality=rng.randint(18, 70))
    return Image.open(buffer).convert('RGB')


class Synthetic(IterableDataset):
    def __iter__(self):
        random.seed(os.urandom(8))
        torch.set_num_threads(1)
        scenes = Scenes()
        while True:
            yield synthetic_patch(scenes, random.getrandbits(48))


def synthetic_patch(scenes, seed):
    rng = random.Random(seed)
    image, _ = scenes.sample(seed, size=SCENE, many_walls=True)
    if rng.random() < .2:
        image = recompress(image, rng)
    ox, oy, w, h, walls = scenes.geometry
    origin, eu, ev = np.array([ox, oy]), np.array([w / 2, h / 2]), np.array([-w / 2, h / 2])
    centre = np.linalg.solve(np.column_stack([eu, ev]), np.array([SCENE / 2, SCENE / 2]) - origin)
    u0, v0 = (int(round(c - PATCH / 2 + rng.uniform(-4, 4))) for c in centre)
    # piccolo errore di griglia, come quello che avrà in uso
    first = (u0 + rng.uniform(-.15, .15), v0 + rng.uniform(-.15, .15))
    target = np.zeros((PATCH, PATCH), np.float32)
    for u, v in walls:
        if 0 <= u - u0 < PATCH and 0 <= v - v0 < PATCH:
            target[v - v0, u - u0] = 1
    weight = inside(image, origin, eu, ev, (u0, v0), PATCH)
    return tensor(rectify(image, origin, eu, ev, first, PATCH)), torch.from_numpy(target * weight), torch.from_numpy(weight)


def pseudo_view(item):
    """Vista intera di uno screenshot auto-etichettato, con bersagli e pesi per cella."""
    folder, name, targets = item
    rng = random.Random(name)
    found = [(c, x, y, 1.0) for c, x, y, _, ignore in targets if not ignore]
    result = fit_grid(found, TILE_W)
    if result['fit'] < .68:
        return None
    image = Image.open(folder / name).convert('RGB')
    if rng.random() < .25:
        image = recompress(image, rng)
    q = np.array(result['quad'])
    origin, eu, ev = q[0], (q[1] - q[0]) / 44, (q[3] - q[0]) / 44
    to_cells = np.linalg.inv(np.column_stack([eu, ev]))
    target = np.zeros((CELLS, CELLS), np.float32)
    weight = inside(image, origin, eu, ev, (-MARGIN, -MARGIN), CELLS) * .7
    doubtful = []
    for code, x, y, _, ignore in targets:
        if code != 'W':
            continue
        i, j = (int(c) for c in np.floor(to_cells @ (np.array([x, y]) - origin) + MARGIN))
        if 0 <= i < CELLS and 0 <= j < CELLS:
            if ignore:
                doubtful.append((i, j))
            else:
                target[j, i] = 1
    built = np.zeros((CELLS, CELLS), bool)
    for o in result['objects']:
        if o['type'] != 'W':
            s, i, j = SIZES[o['type']], o['x'] + MARGIN, o['y'] + MARGIN
            built[j:j + s, i:i + s] = True
    # accanto a un muro certo può essercene uno sfuggito all'etichettatura: quelle celle pesano poco
    near = np.zeros_like(built)
    wall = target > 0
    near[1:] |= wall[:-1]
    near[:-1] |= wall[1:]
    near[:, 1:] |= wall[:, :-1]
    near[:, :-1] |= wall[:, 1:]
    weight[near & ~wall & ~built] *= .35
    for i, j in doubtful:
        if not target[j, i]:
            weight[j, i] = 0
    view = rectify(image, origin, eu, ev, (-MARGIN, -MARGIN), CELLS)
    return tensor(view), torch.from_numpy(target), torch.from_numpy(weight)


def hand_views(variants):
    """Le immagini tracciate a mano, in molte varianti (scala, errore di griglia, degrado)."""
    hand = json.loads(Path(__file__).with_name('walls_hand.json').read_text(encoding='utf-8'))
    out = []
    for name, entry in hand.items():
        if name.startswith('_') or entry['uso'] != 'addestramento':
            continue
        source = Image.open(find(name)).convert('RGB')
        cells, doubtful = truth(entry)
        q = np.array(entry['quad'])
        tile = abs(q[1][0] - q[0][0]) / 44 * 2
        target = np.zeros((CELLS, CELLS), np.float32)
        weight = np.ones((CELLS, CELLS), np.float32)
        for u, v in cells:
            if 0 <= u < 44 and 0 <= v < 44:
                target[v + MARGIN, u + MARGIN] = 1
        for u, v in doubtful:
            if 0 <= u < 44 and 0 <= v < 44:
                weight[v + MARGIN, u + MARGIN] = 0
        rng = random.Random(name)
        for k in range(variants):
            image = recompress(source, rng) if k % 3 == 2 else source
            small, origin, eu, ev = to_tile(image, entry['quad'], tile * rng.uniform(.93, 1.07))
            first = (-MARGIN + rng.uniform(-.15, .15), -MARGIN + rng.uniform(-.15, .15))
            w = weight * inside(small, origin, eu, ev, (-MARGIN, -MARGIN), CELLS)
            out.append((tensor(rectify(small, origin, eu, ev, first, CELLS)),
                        torch.from_numpy(target.copy()), torch.from_numpy(w)))
    return out


def stack(items):
    return tuple(torch.stack(t) for t in zip(*items))


class Pool:
    def __init__(self, size):
        self.data = (torch.zeros(size, 3, PATCH * CELL, PATCH * CELL, dtype=torch.uint8),
                     torch.zeros(size, PATCH, PATCH), torch.zeros(size, PATCH, PATCH))
        self.size, self.written, self.error = size, 0, None

    def fill(self, loader):
        try:
            for item in loader:
                for store, value in zip(self.data, item):
                    store[self.written % self.size] = value
                self.written += 1
        except Exception as e:
            self.error = e

    def batch(self, n):
        i = torch.randint(0, min(self.written, self.size), (n,))
        return tuple(t[i] for t in self.data)


def windows(data, n):
    """n ritagli di PATCH celle da viste intere, centrati vicino a un muro quando c'è."""
    images, targets, weights = data
    out = []
    for i in torch.randint(0, len(images), (n,)).tolist():
        walls = targets[i].nonzero()
        if len(walls) and random.random() < .85:
            j, k = walls[random.randrange(len(walls))].tolist()
        else:
            j, k = random.randrange(CELLS), random.randrange(CELLS)
        j = min(max(j - random.randrange(PATCH), 0), CELLS - PATCH)
        k = min(max(k - random.randrange(PATCH), 0), CELLS - PATCH)
        out.append((images[i, :, j * CELL:(j + PATCH) * CELL, k * CELL:(k + PATCH) * CELL],
                    targets[i, j:j + PATCH, k:k + PATCH], weights[i, j:j + PATCH, k:k + PATCH]))
    return stack(out)


def augment(x, target, weight):
    """Colore, tinta, rumore, sfocatura, bassa risoluzione, coperture e specchio, tutto sulla GPU."""
    b, device = x.shape[0], x.device
    r = lambda lo, hi, *shape: torch.empty(b, *shape, device=device).uniform_(lo, hi)
    # tinta: piccola miscela casuale dei canali
    mix = torch.eye(3, device=device) + torch.randn(b, 3, 3, device=device) * r(0, .09, 1, 1)
    mix = mix / mix.sum(2, keepdim=True).clamp(min=.5)
    x = torch.einsum('bij,bjhw->bihw', mix, x)
    grey = x.mean(1, keepdim=True)
    x = grey + (x - grey) * r(.55, 1.4, 1, 1, 1)
    x = (x - .45) * r(.7, 1.3, 1, 1, 1) + .45 + r(-.15, .15, 1, 1, 1)
    x = x.clamp(0, 1) ** r(.75, 1.35, 1, 1, 1)
    side = x.shape[-1]
    if random.random() < .35:
        small = int(side * random.uniform(.35, .8))
        x = F.interpolate(F.interpolate(x, small, mode='bilinear', antialias=True), side, mode='bilinear')
    x = x + torch.randn_like(x) * r(0, .07, 1, 1, 1) * (r(0, 1, 1, 1, 1) < .5)
    for i in range(b):
        if random.random() < .4:
            w, h = random.randint(16, 80), random.randint(16, 80)
            x0, y0 = random.randint(0, side - w), random.randint(0, side - h)
            x[i, :, y0:y0 + h, x0:x0 + w] = x[i, :, y0:y0 + h, x0:x0 + w].mean((1, 2), keepdim=True)
    flip = r(0, 1) < .5
    x = torch.where(flip[:, None, None, None], x.transpose(2, 3), x)
    target = torch.where(flip[:, None, None], target.transpose(1, 2), target)
    weight = torch.where(flip[:, None, None], weight.transpose(1, 2), weight)
    return x.clamp(0, 1), target, weight


@torch.no_grad()
def evaluate(net, data):
    net.eval()
    images, targets, weights = data
    tp = fp = fn = 0
    for i in range(0, len(images), 16):
        with torch.autocast('cuda', enabled=torch.cuda.is_available()):
            p = torch.sigmoid(net(images[i:i + 16].to(net.out.weight.device).float() / 255).float()).cpu() > .5
        t, valid = targets[i:i + 16] > .5, weights[i:i + 16] > 0
        tp += int((p & t & valid).sum())
        fp += int((p & ~t & valid).sum())
        fn += int((~p & t & valid).sum())
    return f'precisione={tp / max(1, tp + fp):.4f} richiamo={tp / max(1, tp + fn):.4f}'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--minutes', type=float, default=45)
    ap.add_argument('--init', default='candidato.pt', help='rilevatore da cui copiare la parte comune')
    ap.add_argument('--out', default='muri_candidato.pt')
    ap.add_argument('--real', default='real5')
    ap.add_argument('--batch', type=int, default=32)
    ap.add_argument('--synth-pool', type=int, default=6000)
    ap.add_argument('--real-limit', type=int, default=2200)
    ap.add_argument('--workers', type=int, default=8)
    ap.add_argument('--hand-variants', type=int, default=60)
    ap.add_argument('--warm', type=int, default=300, help='scene sintetiche da attendere prima di iniziare')
    args = ap.parse_args()
    start = time.time()
    device = 'cuda' if torch.cuda.is_available() else 'cpu'

    def log(msg):
        print(f'[{(time.time() - start) / 60:6.1f} min] {msg}', flush=True)

    scenes = Scenes()
    val = stack([synthetic_patch(scenes, 20_000_000 + i) for i in range(min(160, args.warm))])
    del scenes
    synth = Pool(args.synth_pool)
    loader = DataLoader(Synthetic(), batch_size=None, num_workers=args.workers,
                        prefetch_factor=4 if args.workers else None)
    threading.Thread(target=synth.fill, args=(loader,), daemon=True).start()

    folder = ROOT / 'data' / args.real
    pseudo = None
    if (folder / 'labels.json').exists():
        labels = json.loads((folder / 'labels.json').read_text())
        names = sorted(n for n in labels if not n.startswith(('hf_', 'mano_')))
        random.Random(5).shuffle(names)
        items = [(folder, n, labels[n]) for n in names[:args.real_limit]]
        with ThreadPoolExecutor(4) as ex:
            views = [v for v in ex.map(pseudo_view, items) if v is not None]
        pseudo = stack(views) if views else None
        del views
    hand = stack(hand_views(args.hand_variants))
    log(f'viste automatiche {0 if pseudo is None else len(pseudo[0])}, viste tracciate a mano {len(hand[0])}')
    while synth.written < min(args.warm, args.synth_pool):
        if synth.error:
            raise synth.error
        time.sleep(5)

    start_from = args.init and (WEIGHTS / args.init).exists()
    net = WallNet(128, pretrained=not start_from).to(device).train()
    if start_from:
        state = torch.load(WEIGHTS / args.init, map_location=device, weights_only=True)['model']
        common = {k: v for k, v in state.items() if k in net.base.state_dict()}
        net.base.load_state_dict(common, strict=False)
        log(f'parte comune copiata da {args.init}: {len(common)} tensori')
    ema = copy.deepcopy(net).eval()
    backbone = list(net.base.parameters())
    ids = {id(p) for p in backbone}
    opt = torch.optim.AdamW([{'params': backbone, 'base': 1e-4},
                             {'params': [p for p in net.parameters() if id(p) not in ids], 'base': 8e-4}],
                            lr=1e-4, weight_decay=.05)
    scaler = torch.amp.GradScaler('cuda', enabled=device == 'cuda')
    out = WEIGHTS / args.out

    def save():
        state = {k: v.half() if v.is_floating_point() else v for k, v in ema.state_dict().items()}
        torch.save({'model': state, 'width': 128, 'step': step}, out)

    n_hand = max(2, args.batch // 8)
    n_pseudo = 0 if pseudo is None else args.batch * 3 // 8
    n_synth = args.batch - n_hand - n_pseudo
    step, running = 0, []
    t0 = last_save = last_eval = time.time()
    total = args.minutes * 60
    while (frac := (time.time() - t0) / total) < 1:
        warm = min(1, (step + 1) / 300)
        for g in opt.param_groups:
            g['lr'] = g['base'] * warm * (.02 + .98 * .5 * (1 + math.cos(math.pi * frac)))
        parts = [synth.batch(n_synth), windows(hand, n_hand)]
        if n_pseudo:
            parts.append(windows(pseudo, n_pseudo))
        x, target, weight = (torch.cat(t).to(device, non_blocking=True) for t in zip(*parts))
        x, target, weight = augment(x.float() / 255, target, weight)
        with torch.autocast('cuda', enabled=device == 'cuda'):
            logits = net(x)
        logits = logits.float()
        bce = (F.binary_cross_entropy_with_logits(logits, target, reduction='none') * weight).sum() / weight.sum().clamp(min=1)
        p = torch.sigmoid(logits) * (weight > 0)
        t = target * (weight > 0)
        dice = 1 - (2 * (p * t).sum() + 1) / (p.sum() + t.sum() + 1)
        loss = bce + .5 * dice
        opt.zero_grad(set_to_none=True)
        scaler.scale(loss).backward()
        scaler.unscale_(opt)
        torch.nn.utils.clip_grad_norm_(net.parameters(), 5)
        scaler.step(opt)
        scaler.update()
        step += 1
        decay = min(.999, step / (step + 100))
        with torch.no_grad():
            for e, v in zip(ema.state_dict().values(), net.state_dict().values()):
                if e.is_floating_point():
                    e.lerp_(v, 1 - decay)
                else:
                    e.copy_(v)
        running.append(loss.detach())
        if step % 200 == 0:
            log(f'passo {step}  {step * args.batch / (time.time() - t0):.0f} img/s  scene {synth.written}'
                f'  perdita {torch.stack(running).mean().item():.4f}')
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
    log(f'FINE: {step} passi, modello in {out}')
    os._exit(0)


if __name__ == '__main__':
    main()
