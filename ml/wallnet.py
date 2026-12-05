"""Secondo stadio per i muri: l'immagine viene raddrizzata sulla griglia e ogni cella è "muro" oppure no.

Rispetto al rilevatore non ci sono picchi, soglie di distanza o doppioni, e la rete vede le file intere.
"""
import numpy as np
import torch
from PIL import Image
from torch import nn

from model import Detector
from synth import TILE_W

GRID, MARGIN, CELL = 44, 2, 16            # celle della mappa, celle di contorno, pixel per cella raddrizzata
CELLS = GRID + 2 * MARGIN
GREY = (102, 102, 102)
# viste di prova: (fattore di scala, spostamento in celle). Gli spostamenti sono ciò che migliora il risultato
VIEWS = ((.96, 0.0), (1.0, .12), (1.04, -.12))


def rectify(image, origin, step_u, step_v, first, cells):
    """Quadrato di cells x cells celle a partire dalla cella first = (u, v), anche non intera.

    origin: pixel dell'angolo (0, 0) della griglia; step_u, step_v: spostamento in pixel di una cella.
    """
    corner = np.asarray(origin) + np.asarray(step_u) * first[0] + np.asarray(step_v) * first[1]
    data = (step_u[0] / CELL, step_v[0] / CELL, corner[0], step_u[1] / CELL, step_v[1] / CELL, corner[1])
    return image.transform((cells * CELL, cells * CELL), Image.AFFINE, tuple(float(v) for v in data),
                           Image.BILINEAR, fillcolor=GREY)


def to_tile(image, quad, tile):
    """Porta l'immagine alla scala di lavoro (cella larga TILE_W) e restituisce origine e passi della griglia."""
    k = TILE_W / tile
    small = image.resize((max(8, round(image.width * k)), max(8, round(image.height * k))), Image.BILINEAR)
    q = np.array(quad) * k
    return small, q[0], (q[1] - q[0]) / GRID, (q[3] - q[0]) / GRID


class WallNet(nn.Module):
    def __init__(self, width=128, pretrained=False, inner=96):
        super().__init__()
        self.base = Detector(1, pretrained=pretrained, width=width, arch='convnext_tiny')
        self.base.head = nn.Identity()    # servono le caratteristiche a passo 4
        self.cells = nn.Sequential(nn.Conv2d(width, inner, 4, stride=4), nn.GroupNorm(8, inner), nn.GELU())
        # convoluzioni dilatate sulla griglia delle celle: la continuità delle file si vede a distanza
        self.context = nn.ModuleList([nn.Sequential(nn.Conv2d(inner, inner, 3, padding=d, dilation=d),
                                                    nn.GroupNorm(8, inner), nn.GELU()) for d in (1, 2, 4, 1)])
        self.out = nn.Conv2d(inner, 1, 1)
        nn.init.constant_(self.out.bias, -2.0)

    def forward(self, x):
        """x: viste raddrizzate [N, 3, c*16, c*16] in [0, 1]. Restituisce logit [N, c, c] indicizzati [v, u]."""
        y = self.cells(self.base(x))
        for block in self.context:
            y = y + block(y)
        return self.out(y)[:, 0]


class WallReader:
    def __init__(self, checkpoint, device=None):
        self.device = device or ('cuda' if torch.cuda.is_available() else 'cpu')
        data = torch.load(checkpoint, map_location=self.device, weights_only=True)
        self.net = WallNet(data['width'])
        self.net.load_state_dict(data['model'])
        self.net.float().to(self.device).eval()
        self.step = data.get('step')

    @torch.no_grad()
    def read(self, image, quad, tile):
        """Probabilità di muro per ogni cella: matrice 44x44 indicizzata [y, x], media di alcune viste."""
        out = []
        for scale, shift in VIEWS:
            small, origin, eu, ev = to_tile(image, quad, tile * scale)
            view = rectify(small, origin, eu, ev, (-MARGIN + shift, -MARGIN + shift), CELLS)
            x = torch.from_numpy(np.array(view)).permute(2, 0, 1)[None].float().to(self.device) / 255
            # specchiare lo screenshot equivale a scambiare i due assi della vista raddrizzata
            x = torch.cat([x, x.transpose(2, 3)])
            with torch.autocast('cuda', enabled=self.device == 'cuda'):
                p = torch.sigmoid(self.net(x).float())
            out.append((p[0] + p[1].T) / 2)
        return torch.stack(out).mean(0)[MARGIN:MARGIN + GRID, MARGIN:MARGIN + GRID].cpu().numpy()
