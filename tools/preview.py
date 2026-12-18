"""Opt-in loopback preview launcher for trusted Studio projects."""
import argparse
import json
import secrets
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, HTTPServer
from stage import launch, docker


class Preview(BaseHTTPRequestHandler):
    def authorized(self):
        return (self.path == '/preview' and self.headers.get('Host') == '127.0.0.1:8801'
                and self.headers.get('Origin') == self.server.origin)

    def respond(self, status, data):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        if self.authorized():
            self.send_header('Access-Control-Allow-Origin', self.server.origin)
            self.send_header('Access-Control-Allow-Methods', 'POST')
            self.send_header('Access-Control-Allow-Headers', 'X-Studio-Client, Content-Type')
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.respond(200 if self.authorized() else 403, {})

    def do_POST(self):
        if not (self.authorized() and self.headers.get('X-Studio-Client') == '1'
                and self.headers.get('Content-Type') == 'application/json'):
            return self.respond(403, {})
        try:
            self.connection.settimeout(15)
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= 2000000:
                return self.respond(413, {})
            bundle = json.loads(self.rfile.read(size))
            if not isinstance(bundle, dict) or not isinstance(bundle.get('files'), dict) or not 1 <= len(bundle['files']) <= 100:
                return self.respond(400, {})
            used = docker('ps', '--format', '{{.Ports}}')
            port = next((n for n in range(8810, 8820) if f':{n}->' not in used), None)
            if not port:
                return self.respond(409, {'error': 'Stop a local preview to free a port.'})
            name = 'studio-preview-' + secrets.token_hex(6)
            try:
                launch(bundle, self.server.image, name, port)
                conn = HTTPConnection('127.0.0.1', port, timeout=4)
                try:
                    conn.request('GET', '/')
                    res = conn.getresponse()
                    if res.status != 200 or res.getheader('X-Studio-Worker') is None:
                        raise RuntimeError(f'GET / returned {res.status}')
                    if 'text/html' not in res.getheader('Content-Type','') or not res.read(4096).strip():
                        raise RuntimeError('GET / must serve HTML')
                finally:
                    conn.close()
            except (RuntimeError, OSError) as exc:
                docker('stop', '-t', '2', name)
                return self.respond(422, {'error': str(exc)[:200]})
            self.respond(200, {'port': port, 'name': name})
        except Exception:
            self.respond(400, {'error': 'Preview unavailable. Check bundle, worker image and Docker.'})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--studio-port', type=int, default=8787)
    parser.add_argument('--image', default='akki-studio-python-studio')
    args = parser.parse_args()
    with HTTPServer(('127.0.0.1', 8801), Preview) as server:
        server.origin = f'http://127.0.0.1:{args.studio_port}'
        server.image = args.image
        server.serve_forever()
