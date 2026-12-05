"""Dal video di un replay ricava quali edifici cadono e quando.

  python -E sim/macerie.py sim/replay/replay-1.json registrazioni/<cartella> griglia.json primo_secondo [controllo.png]

griglia.json è il risultato del riconoscitore sul fotogramma di partenza (con "quad" e "offset"). Per ogni edificio
si confronta il suo riquadro con quello iniziale guardando i contorni (resiste alle tinte degli incantesimi). Il
numero di edifici caduti a ogni istante lo dice la percentuale mostrata dal gioco: si prendono quelli il cui
aspetto è cambiato di più e in modo stabile. Scrive "caduti" nel file del replay.
"""
import csv
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

case_path, folder, grid_path, first = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), float(sys.argv[4])
case = json.loads(case_path.read_text(encoding='utf-8'))
grid = json.loads(grid_path.read_text(encoding='utf-8'))
db = json.loads(Path(__file__).with_name('db.js').read_text(encoding='utf-8').split('const SIM_DB = ', 1)[1].rsplit(';\nif', 1)[0])
quad, offset = np.array(grid['quad']), np.array(grid['offset'])
axes = np.column_stack([(quad[1] - quad[0]) / 44, (quad[3] - quad[0]) / 44])

buildings = []
for o in case['villaggio']['objects']:
    spec = db['buildings'].get(o['type'])
    if not spec or o['type'] == 'W' or spec['category'] == 'decoration':
        continue
    n = spec['size']
    cx, cy = axes @ np.array([o['x'] + n / 2, o['y'] + n / 2]) + quad[0] + offset
    buildings.append({'type': o['type'], 'x': o['x'], 'y': o['y'], 'size': n, 'screen': (float(cx), float(cy)),
                      'box': (int(cx - n * 10), int(cy - n * 13), int(cx + n * 10), int(cy + n * 6))})


def outline(image, box):
    a = np.asarray(image.crop(box).convert('L'), float)
    gy, gx = np.gradient(a)
    g = np.hypot(gx, gy)
    g -= g.mean()
    return g / (np.linalg.norm(g) or 1)


rows = list(csv.DictReader(open(folder / 'tempi.csv', encoding='utf-8')))
start = next(r for r in rows if float(r['secondi']) >= first)
reference = Image.open(folder / start['file']).convert('RGB')
refs = [outline(reference, b['box']) for b in buildings]
t0 = float(case['registrazione'].split('a ')[-1].split(' s')[0].replace(',', '.'))
last = t0 + max(float(t) for t in case['distruzione']) + 0.5
picked = [r for r in rows if t0 <= float(r['secondi']) <= last][::3]
times, scores = [], []
for r in picked:
    image = Image.open(folder / r['file']).convert('RGB')
    row = []
    for b, ref in zip(buildings, refs):
        best = -1.0
        for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):      # un pixel di gioco per il tremolio
            box = (b['box'][0] + dx, b['box'][1] + dy, b['box'][2] + dx, b['box'][3] + dy)
            best = max(best, float((outline(image, box) * ref).sum()))
        row.append(best)
    scores.append(row)
    times.append(float(r['secondi']) - t0)
scores, times = np.array(scores), np.array(times)

# un edificio in piedi torna a somigliare a sé stesso appena l'effetto passa: conta il meglio che fa da lì in poi
window = max(3, int(round(3.0 / np.median(np.diff(times)))))
future = np.array([np.percentile(scores[i:i + window * 3], 85, axis=0) for i in range(len(times))])
final = np.percentile(scores[-window:], 70, axis=0)
total = len(buildings)
percent = sorted((float(t), p) for t, p in case['distruzione'].items())
expected_end = int(np.ceil(percent[-1][1] * total / 100 - 1e-9))
fallen = [int(i) for i in np.argsort(final)[:expected_end]]
# correzioni viste a occhio, scritte nel file del replay: {"a_mano": {"caduti": [[tipo, x, y]], "in_piedi": [...]}}
keys = [[b['type'], b['x'], b['y']] for b in buildings]
fix = case.get('a_mano', {})
standing_by_hand = {keys.index(k) for k in fix.get('in_piedi', [])}
fallen = [i for i in fallen if i not in standing_by_hand] + [keys.index(k) for k in fix.get('caduti', []) if keys.index(k) not in fallen]
threshold = float((np.sort(final)[expected_end - 1] + np.sort(final)[expected_end]) / 2)
result = []
for i in fallen:
    standing = np.where(future[:, i] > max(threshold, 0.45, final[i] + 0.15))[0]
    when = float(times[min(standing[-1] + 1, len(times) - 1)]) if len(standing) else 0.0
    b = buildings[i]
    result.append({'type': b['type'], 'x': b['x'], 'y': b['y'], 't': round(when, 1)})
result.sort(key=lambda r: r['t'])
video_times = [r['t'] for r in result]
# i contorni dicono bene "quali" e "in che ordine", meno bene "quando" (un drago fermo davanti sembra una maceria):
# l'istante di ciascuno si prende quindi dalla percentuale mostrata, rispettando l'ordine visto nel video
for rank, r in enumerate(result):
    r['t'] = next((round(t, 1) for t, p in percent if p * total / 100 * len(result) / expected_end >= rank + 0.5), round(percent[-1][0], 1))
case['caduti'] = result
case_path.write_text(json.dumps(case, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')

ordered = np.sort(final)
print(f'edifici {total}; caduti alla fine secondo la percentuale: {expected_end}')
print(f'somiglianza finale: ultimo caduto {ordered[expected_end - 1]:.2f}, primo in piedi {ordered[expected_end]:.2f}')
print('controllo: caduti nel tempo contro percentuale mostrata')
for t, p in percent[::8]:
    print(f'  {t:5.1f} s  dal video {sum(v <= t for v in video_times):3d}   dalla percentuale {int(np.ceil(p * total / 100 - 1e-9)):3d}')
if len(sys.argv) > 5:
    end = Image.open(folder / picked[-1]['file']).convert('RGB')
    draw = ImageDraw.Draw(end)
    gone = {(r['type'], r['x'], r['y']): r['t'] for r in result}
    for i, b in enumerate(buildings):
        key = (b['type'], b['x'], b['y'])
        draw.rectangle(b['box'], outline=(255, 40, 40) if key in gone else (80, 160, 255), width=2)
        if key in gone:
            draw.text((b['box'][0] + 2, b['box'][1] + 2), f'{gone[key]:.0f}', fill='yellow')
    end.crop((316, 90, 1878, 830)).save(sys.argv[5])
