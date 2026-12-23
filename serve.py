import json
from base64 import b64encode
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

from decoder import CHECKPOINT, GROUPS, HIDDEN, decode

BINARY = 'application/octet-stream'
DOWNLOAD = '/' + CHECKPOINT.name


def resources():
    pages, history = decode()
    types = {
        'css': 'text/css', 'js': 'text/javascript', 'svg': 'image/svg+xml',
        'txt': 'text/plain', 'xml': 'application/xml',
    }
    files = {}
    for route, data in pages.items():
        mime = types.get(route.rsplit('.', 1)[-1], 'text/html')
        files[route] = (mime + '; charset=utf-8', data)
    files['/index.html'] = files['/']
    files[DOWNLOAD] = (BINARY, CHECKPOINT.read_bytes())

    home = pages['/']
    frames = []
    for step, (prediction, first, second, signals) in sorted(history.items()):
        frames.append({
            'step': step,
            'data': b64encode(prediction).decode('ascii'),
            'correct': sum(a == b for a, b in zip(prediction, home, strict=True)),
        })
        for layer, values in enumerate((first, second)):
            files[f'/activations/{step}/{layer}'] = (BINARY, memoryview(values.numpy()).cast('B'))
        files[f'/signals/{step}'] = (BINARY, memoryview(signals.numpy()).cast('B'))
    info = {'frames': frames, 'length': len(home), 'width': HIDDEN, 'groups': GROUPS}
    files['/history'] = ('application/json', json.dumps(info).encode())
    return files


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        route = urlsplit(self.path).path
        if route not in self.server.files:
            self.send_error(404)
            return
        content_type, data = self.server.files[route]
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        if route == DOWNLOAD:
            self.send_header('Content-Disposition', f'attachment; filename="{CHECKPOINT.name}"')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    do_HEAD = do_GET


if __name__ == '__main__':
    files = resources()
    with ThreadingHTTPServer(('127.0.0.1', 4182), Site) as server:
        server.files = files
        print('Serving verified checkpoint at http://127.0.0.1:4182')
        server.serve_forever()
