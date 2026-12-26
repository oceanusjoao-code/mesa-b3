#!/usr/bin/env python3
"""Análise de ações da B3: entrada, promissoras, alertas e painel.

Só lê dados públicos e faz contas. Não envia ordens nem recomenda compra.
"""
import argparse
import concurrent.futures
import datetime as dt
import os
import statistics
import sys

import dados
from dados import Falha

CONFIG = os.path.join(dados.PASTA, "config.json")
ALERTAS = os.path.join(dados.PASTA, "alertas.json")
PADRAO = {
    "favoritas": ["PETR4", "VALE3", "ITUB4", "BBAS3", "WEGE3"],
    "filtro": {"crescimento_receita_min": 15, "crescimento_lucro_min": 0, "roe_min": 12,
               "divida_ebitda_max": 2.5, "pl_max": 25, "valor_mercado_min_mi": 300,
               "valor_mercado_max_mi": 15000, "liquidez_min_mi": 1.0},
}


# ------------------------------------------------------------------ formato

def br(x, casas=2):
    if x is None:
        return "n/d"
    return ("{:,.%df}" % casas).format(x).replace(",", "_").replace(".", ",").replace("_", ".")


def pct(x, sinal=False):
    return "n/d" if x is None else ("+" if sinal and x > 0 else "") + br(x, 1) + "%"


def grana(x):
    if x is None:
        return "n/d"
    for corte, nome in ((1e9, "bi"), (1e6, "mi")):
        if abs(x) >= corte:
            return "R$ %s %s" % (br(x / corte, 1), nome)
    return "R$ " + br(x, 0)


def data_br(s):
    return "%s/%s/%s" % (s[8:10], s[5:7], s[:4])


# ------------------------------------------------------------- fundamentos

def ano_antes(iso):
    d = dt.date.fromisoformat(iso)
    try:
        return d.replace(year=d.year - 1).isoformat()
    except ValueError:
        return d.replace(year=d.year - 1, day=28).isoformat()


def acumulado(periodos, fim):
    """(início, valor) do período mais longo, até 12 meses, que termina em `fim`."""
    c = [(ini, v) for (ini, f), v in periodos.items() if f == fim and dados.dias(ini, f) <= 370]
    return min(c) if c else None


def doze_meses(per, fim):
    """Soma de 12 meses = acumulado do ano + ano anterior - mesmo acumulado do ano anterior."""
    p = {tuple(k.split("|")): v for k, v in per.items()}
    atual = acumulado(p, fim)
    if not atual:
        return None
    if dados.dias(atual[0], fim) > 350:
        return atual[1]
    antes = acumulado(p, ano_antes(fim))
    fecha = (dt.date.fromisoformat(atual[0]) - dt.timedelta(days=1)).isoformat()
    ano = acumulado(p, fecha)
    if not antes or not ano or dados.dias(ano[0], fecha) < 350 \
            or abs(dados.dias(antes[0], ano_antes(atual[0]))) > 3:
        return None
    return atual[1] + ano[1] - antes[1]


def variacao(a, b):
    return 100.0 * (a / b - 1) if a is not None and b and b > 0 else None


def fundamentos(e):
    c = e.get("contas", {})
    fins = [p.split("|")[1] for k in ("receita", "lucro_total", "lucro_controladora")
            for p, v in c.get(k, {}).items() if v]
    if not fins:
        return None
    fim = max(fins)
    ant = ano_antes(fim)
    lucro_k = "lucro_controladora" if any(
        v for p, v in c.get("lucro_controladora", {}).items() if p.endswith(fim)) else "lucro_total"

    def t(k, f=fim):
        return doze_meses(c.get(k, {}), f)

    def saldo(k):
        return next((v for p, v in c.get(k, {}).items() if p.endswith(fim)), None)

    f = {"fim": fim, "receita": t("receita"), "receita_ant": t("receita", ant),
         "lucro": t(lucro_k), "lucro_ant": t(lucro_k, ant), "caixa_op": t("caixa_operacional")}
    pl = saldo("pl_total")
    f["pl"] = pl - (saldo("pl_minoritarios") or 0) if pl is not None else None
    f["cresc_receita"] = variacao(f["receita"], f["receita_ant"])
    f["cresc_lucro"] = variacao(f["lucro"], f["lucro_ant"])
    f["roe"] = 100 * f["lucro"] / f["pl"] if f["lucro"] is not None and f["pl"] and f["pl"] > 0 else None
    f["margem"] = 100 * f["lucro"] / f["receita"] if f["lucro"] is not None and f["receita"] else None
    f["ativo"], f["ativo_circ"], f["passivo_circ"] = saldo("ativo"), saldo("ativo_circ"), saldo("passivo_circ")
    f["bruto"] = f["ebit"] = f["ebitda"] = f["divida_liq"] = f["div_ebitda"] = f["divida_bruta"] = None
    if not e["financeira"]:
        f["ebit"], f["bruto"] = t("ebit"), t("bruto")
        dep = t("depreciacao")
        if f["ebit"] is not None and dep is not None:
            f["ebitda"] = f["ebit"] + abs(dep)
        curta, longa = saldo("divida_curta"), saldo("divida_longa")
        if curta is not None and longa is not None:
            f["divida_bruta"] = curta + longa
            f["divida_liq"] = curta + longa - (saldo("caixa") or 0) - (saldo("aplicacoes") or 0)
            if f["ebitda"] and f["ebitda"] > 0:
                f["div_ebitda"] = f["divida_liq"] / f["ebitda"]
    # Lucro e lucro por ação do mesmo período: servem para achar a escala das ações.
    p = {tuple(k.split("|")): v for k, v in c.get(lucro_k, {}).items()}
    lpa = {tuple(k.split("|")): v for k, v in c.get("lpa", {}).items()}
    f["acoes_implicitas"] = next((p[k] / lpa[k] for k in sorted(lpa, key=lambda x: x[1], reverse=True)
                                  if lpa[k] and p.get(k) and p[k] / lpa[k] > 0), None)
    return f


def escala(total, implicitas, preco, pl):
    """(1 ou 1000, conferido): há empresas que informam as ações em milhares.

    Confere pelo lucro por ação; sem isso, pela única escala com P/VP possível.
    """
    if implicitas:
        for m in (1, 1000):
            if 0.6 < total * m / implicitas < 1.67:
                return m, True
    if preco and pl and pl > 0:
        for m in (1, 1000):
            if 0.1 < total * m * preco / pl < 40:
                return m, False
    return None, False


def valor_mercado(e, f, cot, ticker):
    """Valor de mercado em reais, e um aviso quando a conta não é confiável."""
    a = e.get("acoes")
    if not a or a["on"] + a["pn"] <= 0:
        return None, "número de ações não informado"
    if ticker.endswith("11"):
        n = e["unit"].get(ticker)
        base = cot["preco"] / n if n else None
    else:
        base = cot["preco"]
    m, conferido = escala(a["on"] + a["pn"], f["acoes_implicitas"], base, f["pl"])
    if not m:
        return None, "número de ações inconsistente na CVM; valor de mercado omitido"
    # Ações e lucro por ação informados em milhares ao mesmo tempo: o patrimônio denuncia.
    if m == 1 and f["pl"] and f["pl"] > 0 and base * (a["on"] + a["pn"]) / f["pl"] < 0.01:
        m, conferido = 1000, False
    ref = a["ref"][:10]
    fator = m
    for quando, x in cot["desdobramentos"]:
        if quando > ref:
            fator *= x
    raiz = ticker[:4]

    def preco(finais):
        if ticker[4:] in finais:
            return cot["preco"]
        for t in e["tickers"]:
            if t[:4] == raiz and t[4:] in finais:
                try:
                    return dados.precos(t)["preco"]
                except Falha:
                    pass
        return None

    on, pn = preco(("3",)), preco(("4", "5", "6", "7", "8"))
    on, pn = on or base, pn or base
    if (a["on"] and not on) or (a["pn"] and not pn):
        return None, "composição da unit desconhecida"
    # Track & Field: cada ação ON tem um décimo do direito econômico da PN.
    if raiz == "TFCO":
        on = (on or 0) / 10
    return fator * (a["on"] * (on or 0) + a["pn"] * (pn or 0)), (
        None if conferido else "não deu para conferir o número de ações pelo lucro por ação; "
                               "confirme o P/L em outra fonte")


# ------------------------------------------------------------------ preço

def media(xs):
    return sum(xs) / len(xs) if xs else None


def tecnico(cot):
    s, p = cot["serie"], cot["preco"]
    fech = [x[1] for x in s]
    corte = (dt.date.today() - dt.timedelta(days=365)).isoformat()
    ano = [x for x in s if x[0] >= corte] or s
    tri = s[-63:]
    ganhos = [max(b - a, 0) for a, b in zip(fech, fech[1:])]
    perdas = [max(a - b, 0) for a, b in zip(fech, fech[1:])]
    ifr = None
    if len(ganhos) >= 100:
        g, q = media(ganhos[:14]), media(perdas[:14])
        for a, b in zip(ganhos[14:], perdas[14:]):
            g, q = (g * 13 + a) / 14, (q * 13 + b) / 14
        ifr = 100.0 if q == 0 else 100 - 100 / (1 + g / q)
    topo = pior = 0.0
    for x in fech:
        topo = max(topo, x)
        pior = min(pior, x / topo - 1)
    ret = [b / a - 1 for a, b in zip(fech[-253:], fech[-252:])]
    return {"max52": max(x[3] for x in ano), "min52": min(x[4] for x in ano),
            "mm50": media(fech[-50:]) if len(fech) >= 50 else None,
            "mm200": media(fech[-200:]) if len(fech) >= 200 else None,
            "max3m": max(x[3] for x in tri), "min3m": min(x[4] for x in tri), "ifr": ifr,
            "var12": variacao(p, ano[0][1]) if len(ano) > 200 else None, "queda": 100 * pior,
            "anos": dados.dias(s[0][0], s[-1][0]) / 365.0,
            "vol": 100 * statistics.pstdev(ret) * 252 ** 0.5 if len(ret) > 60 else None,
            "giro": media([x[1] * x[2] for x in s[-21:]]),
            "dy": 100 * sum(v for d, v in cot["dividendos"] if d >= corte) / p}


def pl_historico(anuais, e, cot, vm):
    """Mediana do P/L mensal em 5 anos, com o número de ações de hoje."""
    lucros = dict(anuais)
    for k in ("lucro_controladora", "lucro_total"):
        for per, v in e["contas"].get(k, {}).items():
            ini, fim = per.split("|")
            if v and dados.dias(ini, fim) > 350:
                lucros.setdefault(fim, v)
    pts, mes = [], None
    for x in cot["serie"]:
        if x[0][:7] == mes:
            continue
        mes = x[0][:7]
        # O lucro anual só é conhecido uns 90 dias depois do fechamento.
        ok = [f for f in lucros if 90 <= dados.dias(f, x[0]) <= 500]
        if ok and lucros[max(ok)] > 0:
            pts.append(vm * x[1] / cot["preco"] / lucros[max(ok)])
    return statistics.median(pts) if len(pts) >= 24 else None


def proximo_balanco(e, fim):
    """(trimestre, data provável, prazo legal) do próximo resultado."""
    d = dt.date.fromisoformat(fim)
    prox = dt.date(d.year + (d.month + 3 > 12), (d.month + 2) % 12 + 1, 1)
    prox = (prox + dt.timedelta(days=31)).replace(day=1) - dt.timedelta(days=1)
    anual = prox.month == 12
    prazo = prox + dt.timedelta(days=90 if anual else 45)
    passado = e.get("entregas", {}).get(ano_antes(prox.isoformat()))
    prov = None
    if passado and passado != "9999":
        prov = dt.date.fromisoformat(passado) + dt.timedelta(days=364)
    return prox, prov, prazo


# ------------------------------------------------------------- comandos

def achar(empresas, ticker):
    for c, e in empresas.items():
        if ticker in e["tickers"]:
            return c, e
    return None, None


def analisar(ticker, empresas, anuais, resumido=False):
    ticker = ticker.upper().replace(".SA", "")
    cot = dados.precos(ticker)
    t, p = tecnico(cot), cot["preco"]
    cnpj, e = achar(empresas, ticker)
    out = ["## %s: %s" % (ticker, e["nome"] if e else cot["nome"]), "",
           "Preço: R$ %s (%s, com atraso)" % (br(p), cot["quando"])]
    if e:
        out.append("Setor: %s" % e["setor"])
    f = fundamentos(e) if e else None
    vm = aviso = plh = None
    if f:
        vm, aviso = valor_mercado(e, f, cot, ticker)
    p_l = vm / f["lucro"] if vm and f["lucro"] and f["lucro"] > 0 else None
    p_vp = vm / f["pl"] if vm and f["pl"] and f["pl"] > 0 else None
    if p_l:
        plh = pl_historico(anuais.get(cnpj, {}), e, cot, vm)

    out += ["", "Preço e tendência",
            "- 52 semanas: mínima R$ %s, máxima R$ %s (hoje %s da máxima)" % (
                br(t["min52"]), br(t["max52"]), pct(variacao(p, t["max52"]))),
            "- 3 meses: mínima R$ %s, máxima R$ %s" % (br(t["min3m"]), br(t["max3m"])),
            "- Médias: 50 dias R$ %s, 200 dias R$ %s | IFR 14: %s" % (
                br(t["mm50"]), br(t["mm200"]), br(t["ifr"], 0)),
            "- 12 meses: %s | dividendos em 12 meses: %s (Yahoo, pode faltar algum)" % (pct(t["var12"], True), pct(t["dy"])),
            "- Oscilação anual: %s | pior queda em %s anos: %s | giro médio: %s por dia" % (
                pct(t["vol"]), br(t["anos"], 0), pct(t["queda"]), grana(t["giro"]))]
    if f:
        out += ["", "Resultados (12 meses até %s, CVM%s)" % (
                    data_br(f["fim"]), "" if e["consolidado"] else ", balanço individual"),
                "- Receita: %s (%s) | lucro: %s (%s)" % (
                    grana(f["receita"]) if f["receita"] else "n/d", pct(f["cresc_receita"], True),
                    grana(f["lucro"]), pct(f["cresc_lucro"], True)),
                "- Margem líquida: %s | ROE: %s | caixa das operações: %s" % (
                    pct(f["margem"]), pct(f["roe"]), grana(f["caixa_op"]))]
        if e["financeira"]:
            out.append("- Dívida/EBITDA: não se aplica a banco ou seguradora")
        else:
            out.append("- Dívida líquida: %s | dívida líquida/EBITDA: %s" % (
                grana(f["divida_liq"]), br(f["div_ebitda"], 1)))
        out += ["", "Preço em relação ao resultado",
                "- Valor de mercado: %s | P/L: %s | P/VP: %s" % (grana(vm), br(p_l, 1), br(p_vp, 1)),
                "- P/L típico em 5 anos: %s (aproximado)" % br(plh, 1)]
        if aviso:
            out.append("- Aviso: %s" % aviso)
    else:
        out += ["", "Sem balanço na CVM: é BDR, ETF, fundo imobiliário ou código fora do cadastro. "
                    "Só a parte de preço e notícias vale."]

    # Condições: fatos verificáveis, não recomendação.
    cond = [("Tendência de alta: preço acima da média de 200 dias", t["mm200"] and p > t["mm200"]
             if t["mm200"] else None),
            ("Sem euforia: IFR abaixo de 70", t["ifr"] < 70 if t["ifr"] is not None else None),
            ("Fácil de vender: gira mais de R$ 1 mi por dia", t["giro"] > 1e6)]
    if f:
        prox, prov, prazo = proximo_balanco(e, f["fim"])
        alvo = prov if prov and prov >= dt.date.today() else prazo
        falta = (alvo - dt.date.today()).days
        cond += [("Receita crescendo em 12 meses",
                  f["cresc_receita"] > 0 if f["cresc_receita"] is not None else None),
                 ("Lucro crescendo em 12 meses",
                  f["cresc_lucro"] > 0 if f["cresc_lucro"] is not None
                  else (False if f["lucro"] is not None and f["lucro"] <= 0 else None)),
                 ("Mais barata que o próprio histórico (P/L)", p_l < plh if p_l and plh else None)]
        if not e["financeira"]:
            cond.append(("Dívida sob controle: até 2,5x o EBITDA",
                         f["div_ebitda"] <= 2.5 if f["div_ebitda"] is not None else None))
        cond.append(("Sem balanço nos próximos 10 dias", falta > 10 if falta >= 0 else None))
        if prazo < dt.date.today():
            quando = "prazo legal vencido em %s; confira se atrasou" % prazo.strftime("%d/%m/%Y")
        else:
            quando = "%sprazo legal %s" % (
                "provável perto de %s, " % prov.strftime("%d/%m/%Y")
                if prov and prov >= dt.date.today() else "", prazo.strftime("%d/%m/%Y"))
        out += ["", "Próximo balanço (trimestre até %s): %s" % (prox.strftime("%d/%m/%Y"), quando)]
        out += ["- Atenção: " + a for a in avisos_empresa(e, f)]
    sabidas = [ok for _, ok in cond if ok is not None]
    out += ["", "Condições atendidas: %d de %d" % (sum(map(bool, sabidas)), len(sabidas))]
    out += ["- [%s] %s" % ("?" if ok is None else "x" if ok else " ", nome) for nome, ok in cond]

    n = 3 if resumido else 6
    if cnpj:
        try:
            com = dados.comunicados(cnpj, (dt.date.today() - dt.timedelta(days=30)).isoformat())[:n]
            out += ["", "Comunicados à CVM em 30 dias"] + (
                ["- %s %s: %s\n  %s" % (data_br(x[0]), x[1], x[2][:160], x[3]) for x in com]
                or ["- nenhum"])
        except Falha as err:
            out += ["", "Comunicados: ERRO, %s" % err]
    try:
        # Em BDR a notícia sai com o nome da empresa, não com o código.
        nt = dados.noticias(ticker, cot["nome"], bool(e), limite=n)
        out += ["", "Notícias em 7 dias"] + (
            ["- %s %s\n  %s" % (data_br(x[0]), x[1], x[2]) for x in nt] or ["- nenhuma"])
    except Falha as err:
        out += ["", "Notícias: ERRO, %s" % err]
    return "\n".join(out)


def varias(tickers, resumido):
    empresas = dados.base(lambda s: print(s, file=sys.stderr))
    anuais = dados.lucros_anuais(empresas)
    try:
        dados.comunicados("", "9999")  # baixa uma vez, antes de abrir em paralelo
    except Falha:
        pass

    def um(t):
        try:
            return True, analisar(t, empresas, anuais, resumido)
        except Falha as err:
            return False, "## %s\n\nERRO: %s" % (t.upper(), err)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(um, tickers))


def buscar(fl, empresas):
    """Aplica os filtros. Devolve aprovadas (em ordem), quase, falhas e contagens."""
    vistas, passam, sem = 0, [], 0
    for c, e in empresas.items():
        f = fundamentos(e)
        if not f or dados.dias(f["fim"], dt.date.today().isoformat()) > 240:
            sem += 1
            continue
        vistas += 1
        if None in (f["cresc_receita"], f["cresc_lucro"], f["roe"]) or f["lucro"] <= 0:
            continue
        if f["cresc_receita"] < fl["crescimento_receita_min"] \
                or f["cresc_lucro"] < fl["crescimento_lucro_min"] or f["roe"] < fl["roe_min"]:
            continue
        if not e["financeira"] and (f["div_ebitda"] is None
                                    or f["div_ebitda"] > fl["divida_ebitda_max"]):
            continue
        passam.append((e, f))

    def cotar(par):
        e, f = par
        cots, erros = [], []
        for t in e["tickers"]:
            try:
                cots.append(dados.precos(t, 12))
            except Falha as err:
                erros.append("%s: %s" % (t, err))
        if not cots:
            return None, "; ".join(erros)
        cot = max(cots, key=lambda x: tecnico(x)["giro"])
        t = tecnico(cot)
        vm, aviso = valor_mercado(e, f, cot, cot["ticker"])
        if not vm:
            return None, "%s: %s" % (cot["ticker"], aviso)
        return {"e": e, "f": f, "t": t, "cot": cot, "vm": vm, "aviso": aviso, "pl": vm / f["lucro"]}, None

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        res = list(pool.map(cotar, passam))
    fora = [m for r, m in res if m]
    quase, boas = [], []
    for r in (r for r, _ in res if r):
        motivos = []
        if r["t"]["giro"] < fl["liquidez_min_mi"] * 1e6:
            motivos.append("gira só %s por dia" % grana(r["t"]["giro"]))
        if r["vm"] < fl["valor_mercado_min_mi"] * 1e6:
            motivos.append("pequena demais (%s)" % grana(r["vm"]))
        if r["vm"] > fl["valor_mercado_max_mi"] * 1e6:
            motivos.append("já é grande (%s)" % grana(r["vm"]))
        if r["pl"] > fl["pl_max"]:
            motivos.append("P/L %s" % br(r["pl"], 1))
        (quase if motivos else boas).append((r, motivos))

    # Nota: média da posição em crescimento, ROE e P/L (menor é melhor).
    def ordem(chave, inverte):
        o = sorted(boas, key=lambda x: chave(x[0]), reverse=inverte)
        return {id(x[0]): i for i, x in enumerate(o)}
    pos = [ordem(lambda r: r["f"]["cresc_receita"], True), ordem(lambda r: r["f"]["roe"], True),
           ordem(lambda r: r["pl"], False)]
    boas.sort(key=lambda x: sum(o[id(x[0])] for o in pos))
    quase.sort(key=lambda x: -x[0]["vm"])
    return {"boas": [r for r, _ in boas], "quase": quase, "fora": fora, "vistas": vistas,
            "sem": sem, "passam": len(passam)}


def avisos_empresa(e, f, extra=None):
    """Motivos para desconfiar de um resultado bom demais."""
    x = []
    if f["lucro"] and f["ebit"] and f["lucro"] > f["ebit"] > 0:
        x.append("lucro maior que o resultado operacional: pode haver ganho não recorrente")
    if f["cresc_receita"] and f["cresc_receita"] > 100:
        x.append("receita mais que dobrou: pode ser venda ou evento pontual")
    if f["cresc_lucro"] and f["cresc_lucro"] > 100:
        x.append("lucro mais que dobrou: veja se a base anterior era fraca")
    if f["caixa_op"] is not None and f["caixa_op"] < 0 and not e["financeira"]:
        x.append("a operação consumiu caixa em 12 meses")
    if extra:
        x.append(extra)
    return x


def promissoras(fl, top):
    empresas = dados.base(lambda s: print(s, file=sys.stderr))
    b = buscar(fl, empresas)
    boas, quase, fora = b["boas"], b["quase"], b["fora"]

    out = ["## Empresas menores em crescimento", "",
           "Critérios: receita +%s%% ou mais, lucro +%s%% ou mais, ROE de %s%% ou mais, dívida até "
           "%sx EBITDA, P/L até %s, valor de R$ %s mi a R$ %s mi, giro de R$ %s mi por dia ou mais." % (
               br(fl["crescimento_receita_min"], 0), br(fl["crescimento_lucro_min"], 0),
               br(fl["roe_min"], 0), br(fl["divida_ebitda_max"], 1), br(fl["pl_max"], 0),
               br(fl["valor_mercado_min_mi"], 0), br(fl["valor_mercado_max_mi"], 0),
               br(fl["liquidez_min_mi"], 1)),
           "Analisadas: %d empresas. Sem balanço recente: %d. Passaram nos resultados: %d. "
           "Passaram em tudo: %d." % (b["vistas"], b["sem"], b["passam"], len(boas)), ""]
    if boas:
        out += ["| Ação | Empresa | Setor | Receita | Lucro | ROE | Dív/EBITDA | P/L | Valor | Giro/dia | Balanço |",
                "|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in boas[:top]:
        f = r["f"]
        out.append("| %s | %s | %s | %s | %s | %s | %s | %s | %s | %s | %s |" % (
            r["cot"]["ticker"], r["e"]["nome"], r["e"]["setor"], pct(f["cresc_receita"], True),
            pct(f["cresc_lucro"], True), pct(f["roe"]),
            "banco/seguro" if r["e"]["financeira"] else br(f["div_ebitda"], 1), br(r["pl"], 1),
            grana(r["vm"]), grana(r["t"]["giro"]), data_br(f["fim"])))
    avisos = []
    for r in boas[:top]:
        x = avisos_empresa(r["e"], r["f"], r["aviso"])
        if x:
            avisos.append("- %s: %s" % (r["cot"]["ticker"], "; ".join(x)))
    if avisos:
        out += ["", "Atenção"] + avisos
    if quase:
        out += ["", "Bons resultados, mas fora dos outros critérios"]
        out += ["- %s (%s): %s" % (r["cot"]["ticker"], r["e"]["nome"], ", ".join(m))
                for r, m in quase[:15]]
    if fora:
        out += ["", "Não deu para avaliar: " + " | ".join(fora[:15])]
    return "\n".join(out)


def checar_alertas():
    regras = dados.ler(ALERTAS, [])
    if not regras:
        return "## Alertas\n\nNenhum alerta criado."
    out = ["## Alertas", ""]
    for r in regras:
        nome = "%s %s de R$ %s" % (r["ticker"], r["tipo"], br(r["preco"]))
        try:
            p = dados.precos(r["ticker"], 0.05)["preco"]
        except Falha as err:
            out.append("- ERRO %s: %s" % (nome, err))
            continue
        bateu = p < r["preco"] if r["tipo"] == "abaixo" else p > r["preco"]
        novo = bateu and not r.get("tocou")
        r["tocou"] = bateu
        out.append("- %s: %s (agora R$ %s)" % (
            "ALERTA NOVO" if novo else "segue atingido" if bateu else "aguardando", nome, br(p)))
    dados.gravar(ALERTAS, regras)
    return "\n".join(out)


def preco_digitado(s):
    s = s.replace("R$", "").strip()
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    v = float(s)
    if v <= 0:
        raise ValueError
    return v


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd")
    p = sub.add_parser("analisar", help="condições de entrada de uma ou mais ações")
    p.add_argument("tickers", nargs="+")
    p = sub.add_parser("promissoras", help="empresas menores em crescimento")
    p.add_argument("--top", type=int, default=15)
    for k in PADRAO["filtro"]:
        p.add_argument("--" + k.replace("_", "-"), type=float)
    p = sub.add_parser("alerta", help="alerta PETR4 abaixo 38,50 | listar | checar | remover PETR4")
    p.add_argument("args", nargs="+")
    p = sub.add_parser("favoritas", help="mostra ou troca a lista do painel")
    p.add_argument("tickers", nargs="*")
    p = sub.add_parser("painel", help="tudo: favoritas, promissoras e alertas")
    p.add_argument("tickers", nargs="*")
    a = ap.parse_args()
    cfg = dados.ler(CONFIG, None)
    if cfg is None:
        if os.path.exists(CONFIG):
            raise Falha("%s não é um JSON válido" % CONFIG)
        cfg = {}
    favoritas = cfg.get("favoritas") or PADRAO["favoritas"]
    fl = dict(PADRAO["filtro"], **cfg.get("filtro", {}))
    rodape = "\nDados públicos e contas, não recomendação de investimento. Cotações com atraso."

    if a.cmd == "analisar":
        r = varias(a.tickers, False)
        print("\n\n".join(x for _, x in r) + "\n" + rodape)
        return 0 if all(ok for ok, _ in r) else 1
    if a.cmd == "promissoras":
        fl.update({k: getattr(a, k) for k in fl if getattr(a, k, None) is not None})
        print(promissoras(fl, a.top) + "\n" + rodape)
        return 0
    if a.cmd == "favoritas":
        if a.tickers:
            novas = [t.upper().replace(".SA", "") for t in a.tickers]
            for t in novas:
                dados.precos(t)
            cfg["favoritas"] = favoritas = novas
            dados.gravar(CONFIG, cfg)
        print("Favoritas: " + ", ".join(favoritas))
        return 0
    if a.cmd == "alerta":
        x, regras = a.args, dados.ler(ALERTAS, [])
        if x == ["checar"]:
            print(checar_alertas())
        elif x == ["listar"]:
            print("\n".join("%s %s de R$ %s" % (r["ticker"], r["tipo"], br(r["preco"]))
                            for r in regras) or "Nenhum alerta criado.")
        elif x[0] == "remover" and len(x) == 2:
            fica = [r for r in regras if r["ticker"] != x[1].upper()]
            dados.gravar(ALERTAS, fica)
            print("Removidos: %d" % (len(regras) - len(fica)))
        elif len(x) == 3 and x[1] in ("abaixo", "acima"):
            t = x[0].upper().replace(".SA", "")
            try:
                v = preco_digitado(x[2])
            except ValueError:
                raise Falha("preço inválido: %s" % x[2])
            p = dados.precos(t)["preco"]
            novo = {"ticker": t, "tipo": x[1], "preco": v}
            if not any({k: r[k] for k in novo} == novo for r in regras):
                dados.gravar(ALERTAS, regras + [novo])
            print("Alerta criado: %s %s de R$ %s (agora R$ %s)" % (t, x[1], br(v), br(p)))
        else:
            raise Falha("use: alerta PETR4 abaixo 38,50 | listar | checar | remover PETR4")
        return 0
    if a.cmd == "painel":
        agora = dt.datetime.now()
        partes, ruim = ["# Painel B3: %s" % agora.strftime("%d/%m/%Y %H:%M"), checar_alertas()], False
        r = varias(a.tickers or favoritas, True)
        partes += [x for _, x in r]
        ruim = not all(ok for ok, _ in r)
        try:
            partes.append(promissoras(fl, 10))
        except Falha as err:
            partes.append("## Empresas menores em crescimento\n\nERRO: %s" % err)
            ruim = True
        texto = "\n\n".join(partes) + "\n" + rodape
        arq = os.path.join(dados.PASTA, "relatorios", agora.strftime("%Y-%m-%d-%H%M%S.md"))
        os.makedirs(os.path.dirname(arq), exist_ok=True)
        with open(arq, "w", encoding="utf-8") as fh:
            fh.write(texto + "\n")
        print(texto + "\nRelatório: " + arq)
        return 1 if ruim else 0
    ap.print_help()
    return 2


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Falha as e:
        print("ERRO: %s" % e, file=sys.stderr)
        sys.exit(2)
