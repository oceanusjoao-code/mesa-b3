"""Regra "compra na baixa". O site e o estudo do passado usam estas mesmas funções."""
import datetime as dt
import json
import os
import re
import statistics
import urllib.parse

import dados
from dados import Falha

QUEDA = -0.25          # abaixo do maior fechamento mensal de 3 anos
GIRO = 1e6             # reais por dia
MENSAL = "https://query1.finance.yahoo.com/v8/finance/chart/%s?range=max&interval=1mo"


def mensal(simbolo, horas=6):
    """[[AAAA-MM, fechamento, fechamento com dividendos, volume]] desde o começo."""
    arq = os.path.join(dados.CACHE, "mensal", re.sub(r"\W", "", simbolo) + ".json")
    if dados.recente(arq, horas):
        return dados.ler(arq)
    r = json.loads(dados.baixar(MENSAL % urllib.parse.quote(simbolo), 30).decode("utf-8"))["chart"]["result"][0]
    q = r["indicators"]["quote"][0]
    fech = q.get("close", [])
    adj = (r["indicators"].get("adjclose") or [{}])[0].get("adjclose") or fech
    d = {}
    for t, c, a, v in zip(r.get("timestamp", []), fech, adj, q.get("volume", [])):
        if c and a:
            # Meia-noite de Brasília: 12 h a mais evita cair no mês anterior.
            d[(dt.datetime.fromtimestamp(t, dados.BRASILIA) + dt.timedelta(hours=12)).strftime("%Y-%m")] = [c, a, v or 0]
    s = [[m] + d[m] for m in sorted(d)]
    if not s:
        raise Falha("%s está sem histórico de preços" % simbolo)
    dados.gravar(arq, s)
    return s


def ano_conhecido(mes):
    """Último balanço anual já público no mês (sai até o fim de março)."""
    a, m = int(mes[:4]), int(mes[5:7])
    return a - 1 if m >= 4 else a - 2


def consolidada(lucros):
    """lucros anuais em ordem. True, False ou None (menos de 5 anos de balanço)."""
    ult = lucros[-10:]
    if len(ult) < 5:
        return None
    return sum(v > 0 for v in ult) >= 0.9 * len(ult) and ult[-1] > 0


def quedas36(fech):
    """Distância de cada mês ao maior fechamento dos 36 meses anteriores e do próprio mês."""
    return [c / max(fech[max(0, i - 36):i + 1]) - 1 for i, c in enumerate(fech)]


def grupo(cons, queda, barata):
    if cons is None or queda is None:
        return None
    if cons:
        if queda <= QUEDA and barata:
            return "oportunidade"
        return "sem_desconto"
    return "arriscada" if queda <= QUEDA else "irregular"


def grandes_quedas(s, desde):
    """Quedas de 25% ou mais, do recorde ao fundo e à volta ao recorde."""
    out, topo, fundo = [], None, None
    for x in s:
        if x[0] < desde:
            continue
        if topo is None or x[1] >= topo[1]:
            if fundo and fundo[1] / topo[1] - 1 <= QUEDA:
                out.append([topo[0], fundo[0], 100 * (fundo[1] / topo[1] - 1), x[0]])
            topo, fundo = x, None
        elif fundo is None or x[1] < fundo[1]:
            fundo = x
    if fundo and fundo[1] / topo[1] - 1 <= QUEDA:
        out.append([topo[0], fundo[0], 100 * (fundo[1] / topo[1] - 1), None])
    return out


def meses(a, b):
    return (int(b[:4]) - int(a[:4])) * 12 + int(b[5:7]) - int(a[5:7])


def depois_de_parecidas(s, qd, agora, desde):
    """O que a própria ação rendeu, com dividendos, depois de quedas do mesmo tamanho."""
    pos = {x[0]: i for i, x in enumerate(s)}
    par = [i for i, x in enumerate(s[:-1]) if i >= 24 and x[0] >= desde and abs(qd[i] - agora) <= 0.10]
    out = {}
    for h in (12, 36, 60):
        v, ep, ant = [], 0, None
        for i in par:
            a = int(s[i][0][:4]) * 12 + int(s[i][0][5:7]) - 1 + h
            j = pos.get("%04d-%02d" % (a // 12, a % 12 + 1))
            if j is None:
                continue
            r = s[j][2] / s[i][2] - 1
            if not -1 < r < 24:
                continue
            v.append(100 * r)
            if ant is None or i - ant > 6:
                ep += 1
            ant = i
        if v:
            out[h] = {"n": len(v), "vezes": ep, "subiu": 100.0 * sum(x > 0 for x in v) / len(v),
                      "mediana": statistics.median(v), "pior": min(v), "melhor": max(v)}
    return out
