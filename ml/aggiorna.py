"""Aggiorna il riconoscimento con un solo comando (da questo computer, il lavoro lo fa il PC con la GPU).

python ml/aggiorna.py                 manda codice, catalogo e ritagli, avvia il giro, aspetta e raccoglie
python ml/aggiorna.py invia           solo invio di codice, catalogo e ritagli
python ml/aggiorna.py avvia           solo invio e avvio (poi si può spegnere questo computer)
python ml/aggiorna.py stato           ultime righe del registro
python ml/aggiorna.py raccogli        a giro finito: scarica il rapporto e attiva i modelli nuovi se promossi
Opzioni: --minuti N (rilevatore, 100)  --minuti-muri N (45; 0 per non rifare i muri)
Collegamento al PC in ml/pc.json.
"""
import argparse
import json
import shutil
import subprocess
import tarfile
import tempfile
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEIGHTS = ROOT / 'ml' / 'weights'
PC = json.loads((ROOT / 'ml' / 'pc.json').read_text())
RUN = 'docker run --rm -v cocwork:/work -v "%USERPROFILE%\\{folder}:/src" coc-train '.format(folder=PC['cartella'])


def ssh(command, check=True):
    done = subprocess.run(['ssh', *PC['opzioni'], PC['host'], command], capture_output=True, text=True,
                          encoding='utf-8', errors='replace', timeout=900)
    if check and done.returncode:
        raise SystemExit(f'comando sul PC fallito:\n{done.stdout}\n{done.stderr}')
    return done.stdout.strip()


def copy(source, target):
    subprocess.run(['scp', '-q', *PC['opzioni'], str(source), str(target)], check=True, timeout=900)


def remote(name):
    return f'{PC["host"]}:{PC["cartella"]}/{name}'


def status():
    return ssh('docker inspect -f "{{.State.Status}} {{.State.ExitCode}}" coc-giro', check=False)


def send():
    """Codice, catalogo, ritagli e immagini di prova nuove nel volume del PC."""
    if status().startswith('running'):
        raise SystemExit('un giro è già in corso: python ml/aggiorna.py stato')
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / 'giro.tar'
        with tarfile.open(archive, 'w') as tar:
            files = [*(ROOT / 'ml').glob('*.py'), *(ROOT / 'ml').glob('*.json'), ROOT / 'pc' / 'giro.sh',
                     *(ROOT / 'data' / 'crops').glob('*.png'), *(ROOT / 'data' / 'mai_viste').glob('*.jpg')]
            for f in files:
                if f.name != 'pc.json':
                    tar.add(f, f.relative_to(ROOT).as_posix())
        copy(archive, remote('giro.tar'))
    ssh(RUN + 'bash -c "cd /work && tar -xf /src/giro.tar && sed -i s/\\\\r$// pc/giro.sh"')


def start(args):
    send()
    ssh('docker rm coc-giro', check=False)
    ssh(f'docker run -d --name coc-giro --gpus all --shm-size=4g -e MINUTI={args.minuti} -e MINUTI_MURI={args.minuti_muri} '
        '-v cocwork:/work coc-train bash -c "bash /work/pc/giro.sh > /work/giro.log 2>&1"')
    print('giro avviato sul PC')


def log(lines=15):
    return ssh(RUN + f'tail -n {lines} /work/giro.log', check=False)


def wait():
    failures = 0
    while True:
        state = status()
        if state.startswith('exited'):
            return state
        failures = 0 if state else failures + 1
        if failures >= 10:
            raise SystemExit('PC o Docker non raggiungibile; più tardi: python ml/aggiorna.py raccogli')
        time.sleep(300)


def collect():
    state = status()
    if state != 'exited 0':
        print(log(30))
        raise SystemExit(f'il giro non è finito bene o è ancora in corso (stato: {state or "sconosciuto"})')
    ssh(RUN + 'cp /work/rapporto.json /src/rapporto.json')
    stamp = datetime.now().strftime('%Y%m%d_%H%M')
    report = ROOT / 'risultati' / f'giro_{stamp}.json'
    report.parent.mkdir(exist_ok=True)
    copy(remote('rapporto.json'), report)
    data = json.loads(report.read_text(encoding='utf-8'))
    for name, values in data['misure'].items():
        print(f'== {name}')
        for key, v in values.items():
            if len(v) == 3:
                tp, fp, fn = v
                print(f'  {key:24s} precisione {tp / max(1, tp + fp):.3f}  richiamo {tp / max(1, tp + fn):.3f}')
            else:
                print(f'  {key:24s} {v[0]} su {v[1]}')
    verdict = data['decisione']
    moves = []
    if verdict['rilevatore']:
        moves += [('rilevatore.pt', 'rilevatore_precedente.pt'), ('candidato.pt', 'rilevatore.pt')]
    if verdict['muri']:
        moves += [('muri.pt', 'muri_precedente.pt'), ('muri_candidato.pt', 'muri.pt')]
    if not moves:
        print('NON PROMOSSO, resta il modello in uso:', '; '.join(verdict['motivi']))
        return
    for new in [source for source, _ in moves if source.endswith('candidato.pt')]:
        ssh(RUN + f'cp /work/ml/weights/{new} /src/{new}')
        copy(remote(new), WEIGHTS / new)
    for source, target in moves:
        shutil.move(WEIGHTS / source, WEIGHTS / target)
    ssh(RUN + 'bash -c "cd /work/ml/weights && ' + ' && '.join(f'mv {s} {t}' for s, t in moves) + '"')
    print('ATTIVATO:', ', '.join(k for k in ('rilevatore', 'muri') if verdict[k]), '- riavvia il server della mappa')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('azione', nargs='?', default='tutto', choices=['tutto', 'invia', 'avvia', 'stato', 'raccogli'])
    ap.add_argument('--minuti', type=int, default=100)
    ap.add_argument('--minuti-muri', type=int, default=45)
    args = ap.parse_args()
    if args.azione == 'stato':
        print(status() or 'PC non raggiungibile o nessun giro')
        print(log())
    elif args.azione == 'raccogli':
        collect()
    elif args.azione == 'invia':
        send()
        print('inviato')
    else:
        start(args)
        if args.azione == 'tutto':
            wait()
            collect()


if __name__ == '__main__':
    main()
