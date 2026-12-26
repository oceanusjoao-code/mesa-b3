"""Rotas do site: cada uma é o trabalho de um agente e devolve um dicionário."""
import datetime as dt
import functools
import os
import re
import statistics
import tempfile

os.environ.setdefault("B3_PASTA", os.path.join(tempfile.gettempdir(), "b3-site"))
import b3  # noqa: E402
import dados  # noqa: E402
from dados import Falha  # noqa: E402

RETRATO = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dados")


@functools.lru_cache(None)
def retrato(nome):
    d = dados.ler(os.path.join(RETRATO, nome + ".json"))
    if d is None:
        raise Falha("faltam os dados da CVM: rode python3 motor/atualizar.py")
    return d


def codigo(q):
    t = (q.get("t") or "").upper().strip().replace(".SA", "")
    if not re.match(r"^[A-Z0-9]{4}\d{1,2}$", t):
        raise Falha("código inválido: use algo como PETR4")
    return t


def empresa(t):
    return b3.achar(retrato("base"), t)


NAO_BR = {"nao_se_aplica": "BDR, ETF e fundos não entregam balanço à CVM"}


def lista(q):
    return {"info": retrato("info"),
            "acoes": sorted([t, e["nome"]] for e in retrato("base").values() for t in e["tickers"])}


def cotacao(q):
    t = codigo(q)
    c = dados.precos(t, 0.08)
    _, e = empresa(t)
    return {"ticker": t, "nome": e["nome"] if e else c["nome"], "setor": e["setor"] if e else None,
            "brasileira": bool(e), "preco": c["preco"], "quando": c["quando"],
            "anterior": c["serie"][-2][1] if len(c["serie"]) > 1 else None,
            "serie": [[x[0], round(x[1], 2)] for x in c["serie"]], "tec": b3.tecnico(c)}


def precos(q):
    """Preço de várias ações, para alertas e carteira."""
    out = {}
    for t in [x for x in (q.get("t") or "").upper().split(",") if x][:20]:
        try:
            out[t] = dados.precos(codigo({"t": t}), 0.03)["preco"]
        except Falha as err:
            out[t] = {"erro": str(err)}
    return {"precos": out}


def trimestres(per):
    """Valores de cada trimestre; o 4º é o ano menos os nove primeiros meses."""
    p = {tuple(k.split("|")): v for k, v in per.items()}
    out = {f: v for (i, f), v in p.items() if 80 <= dados.dias(i, f) <= 100}
    for (i, f), v in p.items():
        if dados.dias(i, f) > 350 and f not in out:
            nove = [x for (i2, f2), x in p.items() if i2 == i and 260 <= dados.dias(i2, f2) <= 285]
            if nove:
                out[f] = v - nove[0]
    return out


def analista(q):
    t = codigo(q)
    cnpj, e = empresa(t)
    if not e:
        return NAO_BR
    f = b3.fundamentos(e)
    if not f:
        raise Falha("a CVM não tem balanço recente desta empresa")
    cot = dados.precos(t, 0.5)
    vm, aviso = b3.valor_mercado(e, f, cot, t)
    pl = vm / f["lucro"] if vm and f["lucro"] and f["lucro"] > 0 else None
    pvp = vm / f["pl"] if vm and f["pl"] and f["pl"] > 0 else None
    plh = b3.pl_historico(e.get("lucros", {}), e, cot, vm) if pl else None
    prox, prov, prazo = b3.proximo_balanco(e, f["fim"])
    hoje = dt.date.today()
    prov = prov if prov and prov >= hoje else None
    c = e["contas"]
    luc = c.get("lucro_controladora", {})
    luc = luc if any(luc.values()) else c.get("lucro_total", {})
    rec, lu = trimestres(c.get("receita", {})), trimestres(luc)
    tri = sorted(set(rec) | set(lu))[-12:]
    return {"f": f, "financeira": e["financeira"], "vm": vm, "p_l": pl, "p_vp": pvp, "pl_tipico": plh,
            "preco_tipico": cot["preco"] * plh / pl if plh and pl else None,
            "avisos": b3.avisos_empresa(e, f, aviso),
            "balanco": {"trimestre": prox.isoformat(), "provavel": prov and prov.isoformat(),
                        "prazo": prazo.isoformat(), "dias": ((prov or prazo) - hoje).days},
            "trimestres": [[x, rec.get(x), lu.get(x)] for x in tri]}


def noticias(q):
    t = codigo(q)
    cnpj, e = empresa(t)
    nome = e["nome"] if e else dados.precos(t, 12)["nome"]
    out = {"comunicados": retrato("comunicados").get(cnpj, [])[:6] if cnpj else [], "noticias": []}
    try:
        out["noticias"] = dados.noticias(t, nome, bool(e), limite=6)
    except Falha as err:
        out["erro"] = str(err)
    return out


def limpo(f):
    return {k: f[k] for k in ("cresc_receita", "cresc_lucro", "roe", "margem", "div_ebitda")}


@functools.lru_cache(None)
def todos():
    out = []
    for c, e in retrato("base").items():
        f = b3.fundamentos(e)
        if f and dados.dias(f["fim"], dt.date.today().isoformat()) <= 240:
            out.append((c, e, limpo(f)))
    return out


def comparador(q):
    """Posição da empresa contra o setor (ou a bolsa, se o setor for pequeno)."""
    t = codigo(q)
    cnpj, e = empresa(t)
    if not e:
        return NAO_BR
    # "Emp. Adm. Part. - Energia" é a holding do setor "Energia".
    def setor(s):
        return re.sub(r"^Emp\. Adm\. Part\. ?-? ?", "", s) or s
    alvo = setor(e["setor"])
    pares = [x for x in todos() if setor(x[1]["setor"])[:14] == alvo[:14]]
    grupo = "setor: %s" % alvo
    if len(pares) < 5:
        pares, grupo = todos(), "toda a bolsa (o setor tem poucas empresas)"
    meu = next((x[2] for x in pares if x[0] == cnpj), None)
    if not meu:
        raise Falha("sem balanço recente para comparar")
    linhas = []
    for k, nome, maior in (("cresc_receita", "Crescimento da receita", True),
                           ("cresc_lucro", "Crescimento do lucro", True),
                           ("roe", "ROE", True), ("margem", "Margem líquida", True),
                           ("div_ebitda", "Dívida líquida/EBITDA", False)):
        vs = [x[2][k] for x in pares if x[2][k] is not None]
        if meu[k] is None or len(vs) < 4:
            continue
        melhores = sum(1 for v in vs if (v > meu[k] if maior else v < meu[k]))
        linhas.append({"nome": nome, "eu": meu[k], "mediana": statistics.median(vs),
                       "posicao": melhores + 1, "de": len(vs), "pct": k != "div_ebitda"})
    return {"grupo": grupo, "empresas": len(pares), "linhas": linhas}


def fundos(q):
    t = codigo(q)
    if not empresa(t)[1]:
        return NAO_BR
    f = retrato("fundos")
    x = f["acoes"].get(t)
    base = {"mes": f["mes"], "mes_ant": f["mes_ant"]}
    if not x:
        return dict(base, n=0, valor=0, top=[], variacao=None, n_ant=0)
    # Desdobramento entre as duas datas não é compra.
    fator = 1.0
    for quando, r in dados.precos(t, 12)["desdobramentos"]:
        if f["mes_ant"] < quando[:7].replace("-", "") <= f["mes"]:
            fator *= r
    var = 100 * (x["qtd"] / (x["qtd_ant"] * fator) - 1) if x["qtd_ant"] else None
    return dict(base, n=x["n"], n_ant=x["n_ant"], valor=x["valor"], top=x["top"], variacao=var)


def insiders(q):
    cnpj, e = empresa(codigo(q))
    if not e:
        return NAO_BR
    x = retrato("insiders").get(cnpj)
    if not x:
        return {"meses": [], "compras": 0, "vendas": 0, "recompra": 0, "cargos": {}}
    meses = [[m] + v for m, v in sorted(x["meses"].items())]
    ult = meses[-6:]
    return {"meses": meses, "compras": sum(m[1] for m in ult), "vendas": sum(m[2] for m in ult),
            "de": ult[0][0], "ate": ult[-1][0], "recompra": x["recompra"], "cargos": x["cargos"]}


def promissoras(q):
    fl = dict(b3.PADRAO["filtro"])
    for k in fl:
        if q.get(k) not in (None, ""):
            try:
                fl[k] = float(q[k])
            except ValueError:
                raise Falha("filtro inválido: %s" % k)
    # Filtros frouxos demais obrigariam a cotar a bolsa inteira.
    fl["crescimento_receita_min"] = max(fl["crescimento_receita_min"], 5)
    fl["crescimento_lucro_min"] = max(fl["crescimento_lucro_min"], -20)
    fl["roe_min"] = max(fl["roe_min"], 5)
    b = b3.buscar(fl, retrato("base"))

    def linha(r):
        f, t = r["f"], r["t"]
        return dict(limpo(f), ticker=r["cot"]["ticker"], nome=r["e"]["nome"], setor=r["e"]["setor"],
                    financeira=r["e"]["financeira"], pl=r["pl"], vm=r["vm"], giro=t["giro"],
                    preco=r["cot"]["preco"], var12=t["var12"], fim=f["fim"],
                    serie=[x[1] for x in r["cot"]["serie"][-250::5]],
                    avisos=b3.avisos_empresa(r["e"], f, r["aviso"]))
    return {"filtro": fl, "vistas": b["vistas"], "passam": b["passam"],
            "boas": [linha(r) for r in b["boas"][:30]],
            "quase": [{"ticker": r["cot"]["ticker"], "nome": r["e"]["nome"], "motivos": m}
                      for r, m in b["quase"][:12]]}


# rota -> (função, segundos de cache na borda)
ROTAS = {"lista": (lista, 3600), "cotacao": (cotacao, 120), "precos": (precos, 60),
         "analista": (analista, 300), "noticias": (noticias, 600), "comparador": (comparador, 3600),
         "fundos": (fundos, 3600), "insiders": (insiders, 3600), "promissoras": (promissoras, 1800)}


def responder(rota, q):
    """(status, segundos de cache, corpo)"""
    if rota not in ROTAS:
        return 404, 0, {"erro": "rota desconhecida"}
    f, cache = ROTAS[rota]
    try:
        return 200, cache, f(q)
    except Falha as err:
        return 422, 0, {"erro": str(err)}
