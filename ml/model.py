"""Rete a mappe di calore: backbone pre-addestrata (ResNet o ConvNeXt) + piccola piramide, uscita a passo 4."""
from pathlib import Path

import torch
import torch.nn.functional as F
import torchvision
from torch import nn

WEIGHTS = Path(__file__).resolve().parent / 'weights'
MEAN, STD = (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)


class Detector(nn.Module):
    def __init__(self, classes, pretrained=False, width=96, arch='resnet18'):
        super().__init__()
        local = WEIGHTS / f'{arch}.pth'
        online = 'IMAGENET1K_V1' if pretrained and not local.exists() else None
        net = torchvision.models.get_model(arch, weights=online)
        if pretrained and local.exists():
            net.load_state_dict(torch.load(local, weights_only=True))
        if arch.startswith('convnext'):
            f = net.features
            self.stem = nn.Identity()
            self.layers = nn.ModuleList([f[0:2], f[2:4], f[4:6], f[6:8]])
            channels = (96, 192, 384, 768)
        else:
            self.stem = nn.Sequential(net.conv1, net.bn1, net.relu, net.maxpool)
            self.layers = nn.ModuleList([net.layer1, net.layer2, net.layer3, net.layer4])
            channels = (64, 128, 256, 512)
        self.lateral = nn.ModuleList([nn.Conv2d(c, width, 1) for c in channels])
        self.smooth = nn.ModuleList([nn.Sequential(nn.Conv2d(width, width, 3, padding=1, bias=False),
                                                   nn.BatchNorm2d(width), nn.ReLU(True)) for _ in range(3)])
        self.head = nn.Sequential(nn.Conv2d(width, width, 3, padding=1), nn.ReLU(True), nn.Conv2d(width, classes, 1))
        nn.init.constant_(self.head[-1].bias, -4.6)
        self.register_buffer('mean', torch.tensor(MEAN).view(1, 3, 1, 1))
        self.register_buffer('std', torch.tensor(STD).view(1, 3, 1, 1))

    def forward(self, x):
        """x: immagini RGB in [0,1]. Restituisce logit [N, classi, H/4, W/4]."""
        x = self.stem((x - self.mean) / self.std)
        feats = []
        for layer in self.layers:
            x = layer(x)
            feats.append(x)
        y = self.lateral[3](feats[3])
        for i in (2, 1, 0):
            y = self.lateral[i](feats[i]) + F.interpolate(y, size=feats[i].shape[-2:], mode='nearest')
            y = self.smooth[i](y)
        return self.head(y)


def adapt_head(state, old_codes, new_codes, own):
    """Pesi di un modello con altre classi: le righe finali si copiano per codice, le classi nuove restano da zero."""
    state = dict(state)
    for key in ('head.2.weight', 'head.2.bias'):
        rows = own[key].clone()
        for i, code in enumerate(new_codes):
            if code in old_codes:
                rows[i] = state[key][old_codes.index(code)]
        state[key] = rows
    return state


def focal_loss(logits, target, weight=None):
    """weight [N,1,H,W]: peso dei punti di sfondo (0 = zona da ignorare)."""
    logits = logits.float()
    p = torch.sigmoid(logits)
    pos = target.eq(1)
    pos_loss = F.logsigmoid(logits) * (1 - p) ** 2 * pos
    neg_loss = F.logsigmoid(-logits) * p ** 2 * (1 - target) ** 4 * ~pos
    if weight is not None:
        neg_loss = neg_loss * weight
    return -(pos_loss.sum() + neg_loss.sum()) / pos.sum().clamp(min=1)


def peaks(logits, threshold):
    """Massimi locali per classe: lista (classe, x, y, punteggio) in pixel di ingresso, per un'immagine."""
    p = torch.sigmoid(logits.float())
    keep = (p == F.max_pool2d(p, 3, 1, 1)) & (p > threshold)
    c, y, x = keep.nonzero(as_tuple=True)
    if not len(c):
        return []
    # rifinitura sub-pixel con i vicini, tutta insieme per non sincronizzare la GPU a ogni picco
    h, w = p.shape[1:]
    m = p[c, y, x]
    l, r = p[c, y, (x - 1).clamp(min=0)], p[c, y, (x + 1).clamp(max=w - 1)]
    t, b = p[c, (y - 1).clamp(min=0), x], p[c, (y + 1).clamp(max=h - 1), x]
    dx = ((r - l) / (2 * (2 * m - l - r) + 1e-6)).clamp(-.5, .5) * ((x > 0) & (x < w - 1))
    dy = ((b - t) / (2 * (2 * m - t - b) + 1e-6)).clamp(-.5, .5) * ((y > 0) & (y < h - 1))
    rows = torch.stack([c.float(), (x + dx + .5) * 4, (y + dy + .5) * 4, m], 1).tolist()
    return [(int(cls), px, py, score) for cls, px, py, score in rows]
