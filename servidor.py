#!/usr/bin/env python3
"""Roda o site no computador: python3 servidor.py  ->  http://localhost:8787"""
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

RAIZ = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(RAIZ, "api"))
from index import handler as Api  # noqa: E402


class Local(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=os.path.join(RAIZ, "public"), **k)

    def do_GET(self):
        if self.path.startswith("/api/"):
            return Api.do_GET(self)
        return super().do_GET()

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    porta = int(os.environ.get("PORT", 8787))
    print("Abra http://localhost:%d" % porta)
    ThreadingHTTPServer(("127.0.0.1", porta), Local).serve_forever()
