"""Registra la finestra del gioco (solo lettura dello schermo: non clicca e non invia nulla al gioco).

  python -E sim/registra.py                    cerca una finestra "BlueStacks" e registra finché non si ferma
  python -E sim/registra.py --elenco           mostra i titoli delle finestre aperte che contengono il testo cercato
  python -E sim/registra.py --ferma            ferma la registrazione in corso
Opzioni: --finestra TESTO  --fps 10  --massimo 900 (secondi)

I fotogrammi vanno in registrazioni/<data-ora>/ con l'istante di ognuno in tempi.csv, tutto in locale.
Si cattura solo quando la finestra scelta è in primo piano, così non entra nient'altro dello schermo.
"""
import argparse
import ctypes
import sys
import time
from ctypes import wintypes
from datetime import datetime
from pathlib import Path

from PIL import ImageGrab

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'registrazioni'
STOP = OUT / 'FERMA'
user32 = ctypes.windll.user32
user32.GetForegroundWindow.restype = wintypes.HWND


def windows(text):
    """Finestre visibili il cui titolo contiene "text": [(maniglia, titolo)]."""
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(handle, _):
        if user32.IsWindowVisible(handle):
            title = ctypes.create_unicode_buffer(512)
            user32.GetWindowTextW(handle, title, 512)
            if text.lower() in title.value.lower():
                found.append((handle, title.value))
        return True

    user32.EnumWindows(each, 0)
    return found


def area(handle):
    """Rettangolo dell'interno della finestra in pixel dello schermo, oppure None se è ridotta a icona."""
    if user32.IsIconic(handle):
        return None
    box, corner = wintypes.RECT(), wintypes.POINT(0, 0)
    user32.GetClientRect(handle, ctypes.byref(box))
    user32.ClientToScreen(handle, ctypes.byref(corner))
    if box.right < 100 or box.bottom < 100:
        return None
    return corner.x, corner.y, corner.x + box.right, corner.y + box.bottom


def process(handle):
    number = wintypes.DWORD()
    user32.GetWindowThreadProcessId(handle, ctypes.byref(number))
    return number.value


def choose(found):
    """La finestra principale: non un velo sovrapposto (BlueStacks ne apre uno per i tasti) e la più grande."""
    def rank(item):
        box = area(item[0])
        return 'overlay' not in item[1].lower(), (box[2] - box[0]) * (box[3] - box[1]) if box else 0
    return max(found, key=rank)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--finestra', default='BlueStacks')
    parser.add_argument('--fps', type=float, default=10)
    parser.add_argument('--massimo', type=float, default=900)
    parser.add_argument('--elenco', action='store_true')
    parser.add_argument('--ferma', action='store_true')
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    if args.ferma:
        STOP.touch()
        return print('Richiesta di stop inviata.')
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)      # coordinate vere anche con lo schermo ingrandito
    except (AttributeError, OSError):
        user32.SetProcessDPIAware()
    found = windows(args.finestra)
    if args.elenco or not found:
        print('\n'.join(title for _, title in found) or f'Nessuna finestra con "{args.finestra}" nel titolo.')
        return 0 if args.elenco else 1
    handle, title = choose(found)
    owner = process(handle)
    folder = OUT / datetime.now().strftime('%Y%m%d-%H%M%S')
    folder.mkdir()
    STOP.unlink(missing_ok=True)
    print(f'Registro "{title}" in {folder.relative_to(ROOT)} (stop: --ferma)', flush=True)
    start, step, count, skipped = time.perf_counter(), 1 / args.fps, 0, 0
    with open(folder / 'tempi.csv', 'w', encoding='utf-8') as times:
        times.write('file,secondi\n')
        next_shot = start
        while time.perf_counter() - start < args.massimo and not STOP.exists() and user32.IsWindow(handle):
            now = time.perf_counter()
            if now < next_shot:
                time.sleep(next_shot - now)
                continue
            next_shot = max(next_shot + step, now)
            box = area(handle)
            # va bene qualunque finestra dello stesso programma in primo piano (il gioco o il velo dei tasti)
            if box is None or process(user32.GetForegroundWindow()) != owner:
                skipped += 1
                continue
            moment = time.perf_counter() - start
            name = f'{count:06d}.jpg'
            ImageGrab.grab(bbox=box, all_screens=True).convert('RGB').save(folder / name, quality=88)
            times.write(f'{name},{moment:.3f}\n')
            if not count:
                print(f'primo fotogramma dopo {moment:.1f} s', flush=True)
            count += 1
    STOP.unlink(missing_ok=True)
    seconds = time.perf_counter() - start
    print(f'{count} fotogrammi in {seconds:.0f} s ({count / max(seconds, 1e-9):.1f} al secondo); saltati perché non in primo piano: {skipped}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
