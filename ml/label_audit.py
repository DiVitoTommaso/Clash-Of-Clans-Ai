"""Cerca classi sistematicamente mancanti nelle etichette: quante ce ne sono per immagine contro quante ne
permette il gioco. Una classe molto sotto il previsto viene insegnata al modello come "sfondo".

python label_audit.py [etichette.json]
"""
import json
import sys
from collections import Counter

from detect import CAPS
from synth import ROOT

# quantità tipiche di un villaggio al massimo (TH18, TH17), dai dati di gioco
EXPECTED = {
    '18': dict(CC=1, CN=7, AT=9, MO=4, AD=4, WZ=6, TE=5, BT=2, XB=4, IT=3, AS=2, SS=2, ST=2, MN=1, MA=3, RI=3, FS=2, MG=1, SW=2, RT=1,
               CS=1, BH=5, GM=7, GS=4, EC=7, ES=4, DD=3, DS=1, AC=4, BK=1, DB=1, LB=1, SF=1, DF=1, WS=1, PH=1, BS=1, HH=1, HB=4,
               HU=1, TH=1),
    '17': dict(CC=1, CN=7, AT=9, MO=4, AD=4, WZ=5, TE=5, BT=2, XB=4, IT=3, AS=2, SS=2, ST=2, MN=1, MA=3, RI=3, FS=2, MG=1, CS=0,
               BH=5, GM=7, GS=4, EC=7, ES=4, DD=3, DS=1, AC=4, BK=1, DB=1, LB=1, SF=1, DF=1, WS=1, PH=1, BS=1, HH=1, HB=4, HU=1, TH=1),
}


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else ROOT / 'data' / 'real5' / 'labels.json'
    labels = json.loads(open(path).read())
    for hall, expected in EXPECTED.items():
        images = [t for n, t in labels.items() if n.removeprefix('fix_').startswith('th' + hall)]
        print(f'== TH{hall}: {len(images)} immagini   (classe: attese, media etichette certe, immagini senza nessuna)')
        rows = []
        for code, want in expected.items():
            sure = [sum(x[0] == code and not x[4] for x in t) for t in images]
            doubt = [sum(x[0] == code and x[4] for x in t) for t in images]
            mean = sum(sure) / max(1, len(sure))
            rows.append((mean / want if want else 9, code, want, mean, sum(s == 0 for s in sure) / max(1, len(sure)),
                         sum(doubt) / max(1, len(doubt))))
        for ratio, code, want, mean, empty, doubt in sorted(rows)[:16]:
            print(f'  {code}: {want}, {mean:.2f}, {100 * empty:.0f}% senza  (dubbie in media {doubt:.1f})')


if __name__ == '__main__':
    main()
