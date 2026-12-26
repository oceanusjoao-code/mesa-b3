"""Rotas do site: cada uma é o trabalho de um agente e devolve um dicionário."""
import concurrent.futures
import datetime as dt
import functools
import os
import re
import statistics
import tempfile

os.environ.setdefault("B3_PASTA", os.path.join(tempfile.gettempdir(), "b3-site"))
import b3  # noqa: E402
import dados  # noqa: E402
import historico as hist  # noqa: E402
import mercado as merc  # noqa: E402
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
    return {"info": {k: v for k, v in retrato("info").items() if k != "ipca"},
            "acoes": sorted([t, merc.nome_setor(e, t)[0]] for e in retrato("base").values() for t in e["tickers"])}


def cotar(t, horas=0.5):
    """Preços com os dividendos oficiais da B3, quando existem."""
    return dados.com_proventos(dados.precos(t, horas), retrato("proventos")["acoes"].get(t))


def cotacao(q):
    t = codigo(q)
    c = cotar(t, 0.08)
    _, e = empresa(t)
    nome, setor = merc.nome_setor(e, t) if e else (c["nome"], None)
    return {"ticker": t, "nome": nome, "razao": e["nome"] if e else None, "setor": setor, "dividendos": c["dividendos"],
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
    cot = cotar(t)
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
    receitas = retrato("receitas").get(cnpj, {})
    ind = merc.indicadores(e, f, cot, b3.tecnico(cot), vm, retrato("historico").get(cnpj, {}), receitas)
    return {"ind": ind, "receitas": sorted([int(a), v] for a, v in receitas.items())[-15:], "f": f, "financeira": e["financeira"], "vm": vm, "p_l": pl, "p_vp": pvp, "pl_tipico": plh,
            "preco_tipico": cot["preco"] * plh / pl if plh and pl else None,
            "avisos": b3.avisos_empresa(e, f, aviso),
            "balanco": {"trimestre": prox.isoformat(), "provavel": prov and prov.isoformat(),
                        "prazo": prazo.isoformat(), "dias": ((prov or prazo) - hoje).days},
            "trimestres": [[x, rec.get(x), lu.get(x)] for x in tri]}


def perfil(q):
    """O que a empresa faz, quem manda nela e o que já pagou aos sócios."""
    t = codigo(q)
    cnpj, e = empresa(t)
    if not e:
        return NAO_BR
    r, p = merc.resumos().get(t[:4]), e.get("perfil", {})
    nome, setor = merc.nome_setor(e, t)
    pv = retrato("proventos")
    fator = lambda d: functools.reduce(lambda a, x: a * x[1] if x[0] > d else a, dados.precos(t, 6)["desdobramentos"], 1.0)
    site = re.sub(r"^(https?://)?", "https://", (p.get("site") or "").strip().lower()) if p.get("site") else None
    return {"nome": nome, "razao": e["nome"], "setor": setor, "setor_cvm": e["setor"], "cnpj": cnpj,
            "resumo": r[2] if r else None, "cuidado": r[3] if r else None, "descricao": p.get("descricao"),
            "fundacao": p.get("fundacao"), "controle": p.get("controle"), "situacao": p.get("situacao"),
            "antes": p.get("antes"), "site": site, "codigos": e["tickers"], "segmento": pv["segmentos"].get(t[:4]),
            "socios": retrato("socios").get(cnpj, []),
            "acoes": sum((e.get("acoes") or {}).get(k, 0) for k in ("on", "pn")) or None,
            "proventos": [[d, v / fator(d), n, g] for d, v, n, g in pv["acoes"].get(t, [])]}


def mercado(q):
    """A bolsa inteira, com o preço de agora: alimenta o painel, o screener e o comparador."""
    return dict(merc.atualizado(retrato("mercado")), selic=retrato("info").get("selic"))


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
        return dict(limpo(f), ticker=r["cot"]["ticker"], nome=merc.nome_setor(r["e"], r["cot"]["ticker"])[0], setor=r["e"]["setor"],
                    financeira=r["e"]["financeira"], pl=r["pl"], vm=r["vm"], giro=t["giro"],
                    preco=r["cot"]["preco"], var12=t["var12"], fim=f["fim"],
                    serie=[x[1] for x in r["cot"]["serie"][-250::5]],
                    avisos=b3.avisos_empresa(r["e"], f, r["aviso"]))
    return {"filtro": fl, "vistas": b["vistas"], "passam": b["passam"],
            "boas": [linha(r) for r in b["boas"][:30]],
            "quase": [{"ticker": r["cot"]["ticker"], "nome": merc.nome_setor(r["e"], r["cot"]["ticker"])[0], "motivos": m}
                      for r, m in b["quase"][:12]]}


def lucros_de(cnpj):
    return {int(a): v for a, v in retrato("historico").get(cnpj, {}).items()}


def historico(q):
    """Quedas passadas, consistência do lucro e o que veio depois de quedas parecidas."""
    t = codigo(q)
    cnpj, e = empresa(t)
    if not e:
        return NAO_BR
    try:
        s, ib = hist.mensal(t + ".SA"), hist.mensal("^BVSP")
    except (KeyError, TypeError, IndexError):
        raise Falha("a fonte não devolveu o histórico de preços")
    luc = lucros_de(cnpj)
    anos = sorted(luc)
    cinco = "%d%s" % (int(s[-1][0][:4]) - 5, s[-1][0][4:])
    s = hist.com_dividendos(s, cotar(t, 6)["dividendos"], cinco)
    qd = hist.quedas36([x[1] for x in s])
    desde = "%d%s" % (int(s[-1][0][:4]) - 16, s[-1][0][4:])
    jan = s[-37:]
    topo = max(jan, key=lambda x: x[1])
    em = {x[0]: x[1] for x in ib}
    cons = hist.consolidada([luc[a] for a in anos])
    base = [x for x in ib[-37:]]
    return {"serie": [[x[0], round(x[1], 2), round(100 * d, 1)] for x, d in zip(s, qd) if x[0] >= desde],
            "queda": 100 * qd[-1] if len(s) >= 24 else None, "topo": topo[:2], "consolidada": cons,
            "lucros": [[a, luc[a]] for a in anos[-15:]], "positivos": sum(luc[a] > 0 for a in anos[-10:]),
            "anos": len(anos[-10:]), "lucro_topo": luc.get(hist.ano_conhecido(topo[0])),
            "quedas": hist.grandes_quedas(s, desde),
            "parecidas": hist.depois_de_parecidas(s, qd, qd[-1], desde) if qd[-1] <= -0.10 else {},
            "propria": hist.qualquer_mes(s, desde),
            "retornos": hist.retornos(s, ib, retrato("info").get("ipca", [])),
            "ibov": {"desde_topo": 100 * (ib[-1][1] / em[topo[0]] - 1) if topo[0] in em else None,
                     "queda": 100 * (ib[-1][1] / max(x[1] for x in base) - 1)},
            "estudo": retrato("estudo"), "selic": retrato("info").get("selic")}


def oportunidades(q):
    """Todas as empresas da bolsa que hoje cumprem a regra testada no estudo."""
    def uma(par):
        cnpj, e, f = par
        cots = []
        for t in e["tickers"]:
            try:
                cots.append(cotar(t, 12))
            except Falha:
                pass
        if not cots:
            return None
        cot = max(cots, key=lambda c: b3.tecnico(c)["giro"])
        tec = b3.tecnico(cot)
        vm, aviso = b3.valor_mercado(e, f, cot, cot["ticker"])
        if not vm or tec["giro"] < hist.GIRO:
            return None
        mes = {x[0][:7]: x[1] for x in cot["serie"]}
        fech = [mes[m] for m in sorted(mes)][-37:]
        plh = b3.pl_historico(e.get("lucros", {}), e, cot, vm)
        if len(fech) < 24 or not plh:
            return None
        qd, pl = hist.quedas36(fech)[-1], vm / f["lucro"]
        extra = [aviso] if aviso else []
        if plh > 2.2 * pl:
            extra.append("P/L típico muito acima do atual: fusão ou emissão de ações pode distorcer a conta")
        return dict(limpo(f), ticker=cot["ticker"], nome=merc.nome_setor(e, cot["ticker"])[0], setor=e["setor"], preco=cot["preco"],
                    financeira=e["financeira"], queda=100 * qd, pl=pl, pl_tipico=plh, vm=vm, dy=tec["dy"],
                    serie=[x[1] for x in cot["serie"][-750::15]], avisos=b3.avisos_empresa(e, f, None) + extra,
                    sinal=hist.grupo(True, qd, pl < plh))
    cand = []
    for cnpj, e in retrato("base").items():
        luc, f = lucros_de(cnpj), b3.fundamentos(e)
        if f and f["lucro"] and f["lucro"] > 0 and hist.consolidada([luc[a] for a in sorted(luc)]) \
                and dados.dias(f["fim"], dt.date.today().isoformat()) <= 240:
            cand.append((cnpj, e, f))
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        res = [r for r in pool.map(uma, cand) if r]
    if cand and len(res) < len(cand) * 0.3:
        raise Falha("a fonte de preços não respondeu; tente de novo em alguns minutos")
    ok = sorted((r for r in res if r["sinal"] == "oportunidade"), key=lambda r: (len(r["avisos"]) > 0, -r["vm"]))
    return {"boas": ok, "vistas": len(res), "consolidadas": len(cand), "estudo": retrato("estudo"),
            "selic": retrato("info").get("selic")}


# rota -> (função, segundos de cache na borda)
ROTAS = {"lista": (lista, 3600), "cotacao": (cotacao, 120), "precos": (precos, 60),
         "analista": (analista, 300), "noticias": (noticias, 600), "comparador": (comparador, 3600),
         "fundos": (fundos, 3600), "insiders": (insiders, 3600), "promissoras": (promissoras, 1800),
         "historico": (historico, 1800), "oportunidades": (oportunidades, 1800),
         "perfil": (perfil, 3600), "mercado": (mercado, 180)}


def responder(rota, q):
    """(status, segundos de cache, corpo)"""
    if rota not in ROTAS:
        return 404, 0, {"erro": "rota desconhecida"}
    f, cache = ROTAS[rota]
    try:
        return 200, cache, f(q)
    except Falha as err:
        return 422, 0, {"erro": str(err)}
