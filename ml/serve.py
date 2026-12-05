"""Server locale: serve le pagine e riconosce gli screenshot.  python -E ml/serve.py [porta] [--open] [--mappa]"""
import hashlib
import io
import json
import re
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from PIL import Image

from detect import Pipeline
from synth import ROOT

MAX_BYTES = 20_000_000
PORT = int(next((a for a in sys.argv[1:] if a.isdigit()), 8765))
lock = threading.Lock()
recognizer = None


def keep(image):
    """Conserva in locale gli screenshot caricati (data/caricati), per studiare gli errori e addestrare.

    Per non conservarli basta creare il file data/caricati/NON_SALVARE.
    """
    folder = ROOT / 'data' / 'caricati'
    folder.mkdir(parents=True, exist_ok=True)
    if (folder / 'NON_SALVARE').exists():
        return
    name = hashlib.sha1(image.tobytes()).hexdigest()[:16] + '.jpg'
    if not (folder / name).exists():
        image.save(folder / name, quality=95)


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body, kind='application/json'):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        # solo richieste dirette a questo computer (blocca il DNS rebinding)
        return self.headers.get('Host', '').split(':')[0] in ('127.0.0.1', 'localhost')

    def do_GET(self):
        pages = {'/': 'mappa.html', '/mappa': 'mappa.html', '/mappa.html': 'mappa.html'}
        page = pages.get(self.path.split('?')[0])
        if self.local() and page:
            return self.reply(200, (ROOT / page).read_bytes(), 'text/html; charset=utf-8')
        name = self.path.split('?')[0].removeprefix('/img/')
        if self.local() and self.path.startswith('/img/') and re.fullmatch(r'[\w-]+\.(jpg|png)', name) and (ROOT / 'img' / name).is_file():
            return self.reply(200, (ROOT / 'img' / name).read_bytes(), 'image/png' if name.endswith('png') else 'image/jpeg')
        if self.local() and self.path == '/catalogo.json':
            return self.reply(200, (ROOT / 'ml' / 'catalogo.json').read_bytes())
        # simulatore di attacco: la pagina e i soli file che le servono
        if self.local() and self.path.split('?')[0] in ('/simulatore', '/sim/index.html'):
            return self.reply(200, (ROOT / 'sim' / 'index.html').read_bytes(), 'text/html; charset=utf-8')
        # pianificatore "trissa": carica, rileva e indentifica esercito e settori nel browser (plan-worker.js)
        if self.local() and self.path.split('?')[0] in ('/trissa', '/sim/trissa.html'):
            return self.reply(200, (ROOT / 'sim' / 'trissa.html').read_bytes(), 'text/html; charset=utf-8')
        asset = re.fullmatch(r'/sim/((?:engine/)?[\w-]+\.js|img/(?:[\w-]+\.png|elenco\.js))', self.path.split('?')[0])
        if self.local() and asset and (ROOT / 'sim' / asset[1]).is_file():
            kind = 'text/javascript; charset=utf-8' if asset[1].endswith('js') else 'image/png'
            return self.reply(200, (ROOT / 'sim' / asset[1]).read_bytes(), kind)
        icon = re.fullmatch(r'/icons/([A-Z]{1,2}\.png|(?:HB|GU)_[a-z-]+\.png|icons\.js)', self.path.split('?')[0])
        if self.local() and icon and (ROOT / 'icons' / icon[1]).is_file():
            kind = 'text/javascript; charset=utf-8' if icon[1].endswith('js') else 'image/png'
            return self.reply(200, (ROOT / 'icons' / icon[1]).read_bytes(), kind)
        self.reply(404, b'{}')

    def do_POST(self):
        global recognizer
        origin = self.headers.get('Origin')
        if not self.local() or (origin and origin.split('//')[-1].split(':')[0] not in ('127.0.0.1', 'localhost')):
            return self.reply(403, b'{}')
        length = int(self.headers.get('Content-Length', 0))
        if self.path not in ('/detect', '/detect?traps=0') or not 0 < length <= MAX_BYTES:
            return self.reply(400, b'{"error": "richiesta non valida"}')
        try:
            data = self.rfile.read(length)
            image = Image.open(io.BytesIO(data)).convert('RGB')
            keep(image)
            with lock:
                if recognizer is None:
                    recognizer = Pipeline()
                result = recognizer.detect(image, traps=self.path == '/detect')
            result['size'] = image.size
            self.reply(200, json.dumps(result).encode())
        except Exception as e:  # l'errore va mostrato nella pagina
            self.reply(500, json.dumps({'error': str(e)}).encode())

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 64      # le pagine chiedono decine di immagini insieme: con 5 qualcuna veniva rifiutata


if __name__ == '__main__':
    server = Server(('127.0.0.1', PORT), Handler)
    url = f'http://127.0.0.1:{PORT}/'
    print(f'Aperto su {url}  (Ctrl+C per chiudere)', flush=True)
    if '--open' in sys.argv:
        webbrowser.open(url + ('mappa' if '--mappa' in sys.argv else ''))
    server.serve_forever()
