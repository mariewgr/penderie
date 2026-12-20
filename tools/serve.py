"""Serveur de test : sert public/, plus seed/ (jamais déployé). Usage : python3 tools/serve.py [port]"""
import sys, http.server, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json'}
    def translate_path(self, p):
        b = 'seed' if p.startswith('/seed/') else 'public'
        return str(R / b) + super().translate_path(p[5:] if b == 'seed' else p)[len(self.directory):]
    def end_headers(self): self.send_header('Cache-Control', 'no-store'); super().end_headers()
    def log_message(self, *a): pass
port = int(sys.argv[1]) if len(sys.argv) > 1 else 4173
print(f'Penderie : http://localhost:{port}'); http.server.ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
