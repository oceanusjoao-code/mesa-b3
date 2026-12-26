#!/usr/bin/env python3
"""Testa no passado a regra "compra na baixa" e grava dados/estudo.json.

Uso: python3 motor/estudo.py    (cerca de 2 minutos; rodar só quando a regra mudar)

Cada mês desde abril de 2013 é julgado só com o balanço que já era público.
Limites: só há preços de empresas ainda listadas (as que quebraram e saíram da
bolsa ficam fora, o que melhora os números) e meses vizinhos se repetem.
"""
import concurrent.futures as cf
import datetime as dt
import json
import os
import statistics as st
import tempfile

os.environ.setdefault("B3_PASTA", tempfile.mkdtemp(prefix="b3-"))
import dados  # noqa: E402
import historico as h  # noqa: E402

DESTINO = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dados")
CDI = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.4391/dados?formato=json&dataInicial=01/01/2010"


def main():
    base = dados.ler(os.path.join(DESTINO, "base.json"))
    lucros = dados.ler(os.path.join(DESTINO, "historico.json"))
    cdi = {x["data"][6:] + "-" + x["data"][3:5]: float(x["valor"]) for x in json.loads(dados.baixar(CDI))}
    ibov = {x[0]: x[1] for x in h.mensal("^BVSP", 48)}
    linha, ac = sorted(m for m in ibov if m >= "2010-01"), 1.0
    juro = {}
    for m in linha:
        ac *= 1 + cdi.get(m, 0) / 100
        juro[m] = ac
    pos = {m: i for i, m in enumerate(linha)}

    def serie(t):
        try:
            return t, h.mensal(t + ".SA", 48)
        except (dados.Falha, KeyError, TypeError, IndexError):
            return t, None
    with cf.ThreadPoolExecutor(6) as pool:
        series = dict(pool.map(serie, [t for e in base.values() for t in e["tickers"]]))
    obs, descartes = [], 0
    for cnpj, e in base.items():
        ts = [t for t in e["tickers"] if series.get(t)]
        luc = {int(a): v for a, v in lucros.get(cnpj, {}).items()}
        if not ts or not luc:
            continue
        s = max((series[t] for t in ts), key=lambda s: sum(x[1] * x[3] for x in s[-36:]))
        em, qd = {x[0]: x for x in s}, h.quedas36([x[1] for x in s])
        for i, x in enumerate(s):
            m = x[0]
            ano = h.ano_conhecido(m)
            if m < "2013-04" or i < 36 or m not in pos or ano not in luc:
                continue
            if st.median(y[1] * y[3] for y in s[i - 6:i]) / 21 < h.GIRO:
                continue
            pls = [y[1] / luc[h.ano_conhecido(y[0])] for y in s[max(0, i - 60):i + 1]
                   if luc.get(h.ano_conhecido(y[0]), 0) > 0]
            barata = len(pls) >= 24 and luc[ano] > 0 and x[1] / luc[ano] < st.median(pls)
            g = h.grupo(h.consolidada([luc[a] for a in sorted(luc) if a <= ano]), qd[i], barata)
            if not g:
                continue
            for k in (12, 36, 60):
                j = pos[m] + k
                f = linha[j] if j < len(linha) else None
                if f not in em:
                    continue
                r = em[f][2] / x[2]
                if not 0 < r < 25:      # preço ajustado com defeito na fonte
                    descartes += 1
                    continue
                obs.append((g, k, m, cnpj, r - 1, r > ibov[f] / ibov[m], r > juro[f] / juro[m]))
    grupos = {}
    for g in ("oportunidade", "sem_desconto", "arriscada", "irregular"):
        for k in (12, 36, 60):
            for nome, a, b in (("tudo", "0", "9"), ("ate2017", "0", "2018"), ("desde2018", "2018", "9")):
                v = [o for o in obs if o[0] == g and o[1] == k and a <= o[2] < b]
                r = sorted(100 * o[4] for o in v)
                n = len(r)
                if n < 100:
                    continue
                grupos.setdefault(g, {}).setdefault(str(k), {})[nome] = {
                    "n": n, "empresas": len({o[3] for o in v}), **{q: round(z) for q, z in h.resumo(r).items() if q != "mediana" and z is not None},
                    "ibov": round(100.0 * sum(o[5] for o in v) / n), "cdi": round(100.0 * sum(o[6] for o in v) / n),
                    **{"p%d" % p: round(r[int(p / 100.0 * n)]) for p in (10, 25, 50, 75, 90)}}
    d = {"feito": dt.date.today().isoformat(), "de": "2013-04", "ate": max(o[2] for o in obs),
         "empresas": len({o[3] for o in obs}), "descartes": descartes, "grupos": grupos}
    with open(os.path.join(DESTINO, "estudo.json"), "w", encoding="utf-8") as fh:
        json.dump(d, fh, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    for g, x in grupos.items():
        for k, y in x.items():
            for p, z in y.items():
                print("%-13s %s meses %-10s %s" % (g, k, p, z))
    print({k: v for k, v in d.items() if k != "grupos"})


if __name__ == "__main__":
    main()
