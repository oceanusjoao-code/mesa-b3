"""Única função da Vercel: /api/<rota>?t=PETR4 chega aqui como ?rota=<rota>."""
import json
import os
import sys
import traceback
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qsl, urlparse

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "motor"))
import site_b3  # noqa: E402


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        u = urlparse(self.path)
        q = dict(parse_qsl(u.query))
        rota = q.pop("rota", None) or u.path.rstrip("/").rsplit("/", 1)[-1]
        try:
            status, cache, corpo = site_b3.responder(rota, q)
        except Exception:
            traceback.print_exc()
            status, cache, corpo = 500, 0, {"erro": "erro interno; veja os registros da função"}
        b = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "public, s-maxage=%d, stale-while-revalidate=%d"
                         % (cache, 10 * cache) if cache else "no-store")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)
