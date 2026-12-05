"""Controlli statici sul sorgente LaTeX (non sostituiscono la compilazione) e zip per Overleaf."""
import re
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
tex = (HERE / 'main.tex').read_text(encoding='utf-8') + (HERE / 'updates.tex').read_text(encoding='utf-8')
bib = (HERE / 'refs.bib').read_text(encoding='utf-8')
code = re.sub(r'(?<!\\)%.*', '', tex)
problems = []

depth = 0
for ch in re.sub(r'\\[{}]', '', code):
    depth += {'{': 1, '}': -1}.get(ch, 0)
    if depth < 0:
        problems.append('graffa chiusa in più')
        break
if depth > 0:
    problems.append(f'{depth} graffe non chiuse')
stack = []
for kind, name in re.findall(r'\\(begin|end)\{([^}]*)\}', code):
    if kind == 'begin':
        stack.append(name)
    elif not stack or stack.pop() != name:
        problems.append(f'ambiente chiuso fuori posto: {name}')
problems += [f'ambiente non chiuso: {n}' for n in stack]
keys = set(re.findall(r'@\w+\{([^,]+),', bib))
cited = {k.strip() for group in re.findall(r'\\cite\{([^}]*)\}', code) for k in group.split(',')}
problems += [f'citazione senza voce: {k}' for k in sorted(cited - keys)]
labels = set(re.findall(r'\\label\{([^}]*)\}', code))
refs = set(re.findall(r'\\(?:eq)?ref\{([^}]*)\}', code))
problems += [f'riferimento senza etichetta: {r}' for r in sorted(refs - labels)]
problems += [f'figura mancante: {f}' for f in re.findall(r'\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}', code) if not (HERE / f).is_file()]
for table in re.findall(r'\\begin\{tabular\}\{([lrc]+)\}(.*?)\\end\{tabular\}', code, re.S):
    columns, body = table
    for row in body.split(r'\\'):
        row = re.sub(r'\\(toprule|midrule|bottomrule)', '', row).strip()
        spanned = sum(int(n) - 1 for n in re.findall(r'\\multicolumn\{(\d+)\}', row))
        if row and len(re.findall(r'(?<!\\)&', row)) + spanned != len(columns) - 1:
            problems.append(f'riga di tabella con colonne sbagliate: {row[:60]}')
# cifre della tabella dei risultati contro i file delle misure
files = {'v1': 'hf_v1.txt', 'p1': 'hf_v2_fase1.txt', 'ens': 'hf_insieme_fase1.txt', 'p2': 'hf_v2.txt'}
measured = {k: dict((m[0], m[1]) for m in re.findall(r'^(\w{2}|TOTALE)\s.*?\s([\d.]+)\s*$',
                    (HERE.parent / 'risultati' / f).read_text(encoding='utf-8', errors='replace'), re.M)) for k, f in files.items()}
names = {'Air Defense': 'AD', 'Air Sweeper': 'AS', 'Bomb Tower': 'BT', 'Clan Castle': 'CC', 'Cannon': 'CN',
         'Eagle Artillery': 'EA', 'Inferno Tower': 'IT', 'Mortar': 'MO', 'Scattershot': 'SS', 'Town Hall': 'TH',
         'Wizard Tower': 'WZ', 'X-Bow': 'XB', r'\textbf{All: recall}': 'TOTALE'}
checked = 0
for label, code_name in names.items():
    row = re.search(re.escape(label) + r'\s*&[^&]*&\s*([\d.]+)\s*&\s*([\d.]+)\s*&\s*([\d.]+)\s*&\s*([\d.]+)', tex)
    for value, key in zip(row.groups(), files):
        checked += 1
        if abs(float(value) - float(measured[key][code_name])) > 1e-9:
            problems.append(f'{label} {key}: nel paper {value}, misurato {measured[key][code_name]}')

def read(name):
    return (HERE.parent / 'risultati' / name).read_text(encoding='utf-8', errors='replace')


def total(text, label):
    """(trovati, falsi, precisione, richiamo) dalla riga TOTALE di un modello."""
    m = re.search(re.escape(label) + r'\s+TOTALE\s+muri\s+\d+\s+trovati\s+(\d+)\s+falsi\s+(\d+)\s+precisione ([\d.]+)\s+richiamo ([\d.]+)', text)
    return m.groups()


walls = {
    'v2': total(read('muri_v4_intermedio_completo.txt'), 'detector_v2.pt'),
    'v3': total(read('muri_v4_intermedio_completo.txt'), 'detector_v3.pt'),
    'v4': total(read('muri_v4.txt'), 'detector_v4.pt'),
    'v4 + classifier, first rule': total(read('muri_e_robustezza.txt'), 'detector_v4+muri'),
    'v4 + classifier, tuned (final)': total(read('muri_v4_combinato.txt'), 'detector_v4+muri'),
}
for label, values in walls.items():
    row = re.search(r'\n\s*' + re.escape(label) + r'\s*&\s*(\d+)\s*&\s*(\d+)\s*&\s*([\d.]+)\s*&\s*([\d.]+)\s*&\s*([\d.]+)', tex)
    for got, want in zip(row.groups()[:4], values):
        checked += 1
        if abs(float(got) - float(want)) > 1e-9:
            problems.append(f'muri {label}: nel paper {got}, misurato {want}')
    p, r = float(row[3]), float(row[4])
    tp, fp = int(row[1]), int(row[2])
    exact = 2 * tp / (tp + fp + 1002)
    if abs(float(row[5]) - exact) > .0006:
        problems.append(f'muri {label}: F1 {row[5]}, calcolato {exact:.4f}')

rows = lambda block: {m[0].strip(): m[1:] for m in re.findall(r'^([a-z][a-z .\d]*?)\s{2,}(nan|[\d.]+)\s+(nan|[\d.]+)\s+([\d.]+)\s+([\d.]+)\s*$', block, re.M)}
sections = read('muri_e_robustezza.txt').split('== robustezza')
buildings, alone = rows(sections[1]), rows(sections[2])
final = {m[0].strip(): m[1:] for m in re.findall(r'^([a-z][a-z .\d]*?)\s{2,}([\d.]+)\s+([\d.]+)\s*$', read('robustezza_combinato.txt'), re.M)}
for label, key in {'Original': 'originale', 'Scale 0.6': 'scala 0.6', 'Scale 0.4': 'scala 0.4', 'JPEG 40': 'jpeg 40', 'JPEG 15': 'jpeg 15',
                   'Noise 10': 'rumore 10', 'Noise 25': 'rumore 25', 'Blur 1.5': 'sfocatura 1.5', 'Hue shift': 'tinta spostata',
                   'Dark': 'scuro', 'Desaturated': 'sbiadito', 'Text overlays': 'scritte'}.items():
    row = re.search(r'\n\s*' + re.escape(label) + r'\s*' + r'&\s*([\d.]+)\s*' * 6, tex)
    want = [*buildings[key][:2], *alone[key][2:], *final[key]]
    for got, value in zip(row.groups(), want):
        checked += 1
        if abs(float(got) - float(value)) > 1e-9:
            problems.append(f'robustezza {label}: nel paper {got}, misurato {value}')
if '[pending' in code.replace(r'\textbf{[pending: #1]}', ''):
    problems.append('restano parti in sospeso')

with zipfile.ZipFile(HERE.parent / 'paper-overleaf.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for f in [HERE / 'main.tex', HERE / 'updates.tex', HERE / 'refs.bib', *sorted((HERE / 'figures').glob('*.jpg'))]:
        z.write(f, f.relative_to(HERE).as_posix())
print(f'citazioni {len(cited)}/{len(keys)}, riferimenti {len(refs)}, cifre confrontate {checked}')
print('problemi:', problems or 'nessuno')
