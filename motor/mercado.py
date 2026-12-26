"""Indicadores de cada ação e o retrato diário da bolsa inteira, usado no painel e no screener."""
import concurrent.futures
import datetime as dt
import functools
import json
import os
import re
import statistics

import b3
import dados
import historico as hist
from dados import Falha

SPARK = "https://query1.finance.yahoo.com/v8/finance/spark?symbols=%s&range=1d&interval=1d"
IMPOSTO = 0.34   # imposto sobre o lucro das empresas, usado no ROIC

SETORES = [("banco", "Bancos"), ("segurador", "Seguros"), ("bolsa|financ|securit|arrendamento|crédito", "Finanças"),
           ("energia", "Energia elétrica"), ("saneamento", "Saneamento"), ("petróleo|gás", "Petróleo e gás"),
           ("mineral", "Mineração"), ("metal|sider", "Siderurgia e metais"), ("papel", "Papel e celulose"),
           ("embalag|petroqu|químic", "Química"), ("aliment", "Alimentos"), ("bebida", "Bebidas"),
           ("agric", "Agro"), ("têxtil", "Moda"), ("médic", "Saúde"), ("farmac", "Farmácias e remédios"),
           ("educa", "Educação"), ("constru", "Construção"), ("transporte", "Transporte e logística"),
           ("máq|equip", "Indústria"), ("informát", "Tecnologia"), ("telecom", "Telecomunicações"),
           ("turismo|lazer", "Viagem e lazer"), ("comérc|comerc", "Varejo")]


@functools.lru_cache(None)
def resumos():
    """Raiz do código -> [nome conhecido, setor, o que faz, o que mexe com o resultado]."""
    out = {}
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "resumos.txt"), encoding="utf-8") as fh:
        for x in fh:
            if x[0] != "#" and x.count("|") == 4:
                k, *v = x.rstrip("\n").split("|")
                out[k] = v
    return out


def nome_setor(e, ticker=None):
    r = resumos().get((ticker or e["tickers"][0])[:4])
    if r:
        return r[0], r[1]
    s = e["setor"].lower()
    nome = re.sub(r"\s*(S\.?/?A\.?|SA)\b.*$", "", e["nome"], flags=re.I).strip(" -.")
    if nome.isupper():
        nome = " ".join(p if len(p) <= 3 and p not in ("DOS", "DAS", "SAO", "RIO", "CIA") else p.capitalize() for p in nome.split())
    return nome, next((n for p, n in SETORES if re.search(p, s)), "Outros")


def media_anual(anos, n=5):
    """Crescimento médio ao ano entre o último ano e n anos antes; exige os dois positivos."""
    if not anos:
        return None
    u = max(int(a) for a in anos)
    a, b = anos.get(str(u - n)), anos.get(str(u))
    return 100 * ((b / a) ** (1.0 / n) - 1) if a and b and a > 0 and b > 0 else None


def razao(a, b, vezes=1.0):
    return vezes * a / b if a is not None and b and b > 0 else None


def indicadores(e, f, cot, tec, vm, lucros, receitas):
    """Tudo o que a página da empresa e o screener mostram. Sem dado confiável, fica None."""
    p, dps = cot["preco"], tec["dy"] * cot["preco"] / 100
    lpa = p * f["lucro"] / vm if vm and f["lucro"] is not None else None
    vpa = p * f["pl"] / vm if vm and f["pl"] is not None else None
    ev = vm + f["divida_liq"] if vm and f["divida_liq"] is not None else None
    capital = f["pl"] + f["divida_liq"] if f["pl"] is not None and f["divida_liq"] is not None else None
    corte = (dt.date.today() - dt.timedelta(days=1826)).isoformat()
    dps5 = sum(v for d, v in cot["dividendos"] if d >= corte) / 5 if tec["anos"] > 4.8 else None
    return {"p_l": razao(vm, f["lucro"]), "p_vp": razao(vm, f["pl"]), "psr": razao(vm, f["receita"]),
            "p_ativo": razao(vm, f["ativo"]), "ev_ebit": razao(ev, f["ebit"]) if ev and ev > 0 else None,
            "ev_ebitda": razao(ev, f["ebitda"]) if ev and ev > 0 else None, "ev": ev, "lpa": lpa, "vpa": vpa,
            "mg_bruta": razao(f["bruto"], f["receita"], 100), "mg_ebitda": razao(f["ebitda"], f["receita"], 100),
            "mg_ebit": razao(f["ebit"], f["receita"], 100), "mg_liq": None if e["financeira"] else f["margem"],
            "giro_ativo": razao(f["receita"], f["ativo"]), "roe": f["roe"], "roa": razao(f["lucro"], f["ativo"], 100),
            "roic": razao(f["ebit"] * (1 - IMPOSTO), capital, 100) if f["ebit"] is not None else None,
            "dy": tec["dy"], "dps": dps, "dps5": dps5, "payout": razao(dps, lpa, 100) if dps else None,
            "liq_corrente": None if e["financeira"] else razao(f["ativo_circ"], f["passivo_circ"]),
            "div_ebitda": f["div_ebitda"], "div_pl": razao(f["divida_liq"], f["pl"]),
            "div_bruta_pl": razao(f["divida_bruta"], f["pl"]), "pl_ativo": razao(f["pl"], f["ativo"], 100),
            "cresc_receita": f["cresc_receita"], "cresc_lucro": f["cresc_lucro"],
            "cagr_receita": media_anual(receitas), "cagr_lucro": media_anual(lucros),
            "graham": (22.5 * lpa * vpa) ** 0.5 if lpa and vpa and lpa > 0 and vpa > 0 else None,
            "bazin": dps5 / 0.06 if dps5 else None}


def linha(t, e, lucros, receitas, prov):
    cot = dados.com_proventos(dados.precos(t, 6), prov)
    tec, f = b3.tecnico(cot), b3.fundamentos(e)
    s = cot["serie"]
    nome, setor = nome_setor(e, t)
    r = {"t": t, "nome": nome, "razao": e["nome"], "setor": setor, "fin": e["financeira"], "preco": cot["preco"],
         "dia": 100 * (cot["preco"] / s[-2][1] - 1) if len(s) > 1 else None, "ult": s[-1][0],
         "min52": tec["min52"], "max52": tec["max52"], "mm200": tec["mm200"], "var12": tec["var12"], "giro": tec["giro"],
         "dy": tec["dy"], "vm": None, "sinal": None, "queda": None, "pl_tipico": None}
    mes = {x[0][:7]: x[1] for x in s}
    fech = [mes[m] for m in sorted(mes)][-37:]
    if len(fech) >= 24:
        r["queda"] = 100 * hist.quedas36(fech)[-1]
    if not f or dados.dias(f["fim"], dt.date.today().isoformat()) > 240:
        return r
    vm, _ = b3.valor_mercado(e, f, cot, t)
    r.update(indicadores(e, f, cot, tec, vm, lucros, receitas), vm=vm, lucro=f["lucro"], fim=f["fim"],
             divida_liq=f["divida_liq"])
    if r["p_l"]:
        r["pl_tipico"] = b3.pl_historico(e.get("lucros", {}), e, cot, vm)
    cons = hist.consolidada([lucros[a] for a in sorted(lucros)])
    if cons is not None and r["queda"] is not None and f["lucro"] is not None:
        cons = cons and f["lucro"] > 0
        g = hist.grupo(cons, r["queda"] / 100, bool(r["p_l"] and r["pl_tipico"] and r["p_l"] < r["pl_tipico"]))
        r["sinal"] = "sem_desconto" if g == "oportunidade" and tec["giro"] < hist.GIRO else g
    return r


def arredonda(r):
    """Quatro algarismos bastam para a tela e deixam o arquivo leve."""
    return {k: float("%.5g" % v) if isinstance(v, float) else v for k, v in r.items() if v is not None}


def retrato(empresas, lucros, receitas, prov):
    def uma(x):
        t, c, e = x
        try:
            return linha(t, e, lucros.get(c, {}), receitas.get(c, {}), prov.get(t))
        except Falha:
            return None
    todas = [(t, c, e) for c, e in empresas.items() for t in e["tickers"]]
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        res = [r for r in pool.map(uma, todas) if r]
    if len(res) < 0.6 * len(todas):
        raise Falha("só %d de %d ações com preço" % (len(res), len(todas)))
    # Código parado há mais de um mês não serve para comparar.
    corte = (dt.date.today() - dt.timedelta(days=30)).isoformat()
    res = [r for r in res if r["ult"] >= corte]
    # Fórmula Mágica: soma da posição em lucro sobre o preço total e em retorno do capital.
    m = [r for r in res if not r["fin"] and r["giro"] >= hist.GIRO and r.get("ev_ebit") and (r.get("roic") or 0) > 0
         and r["setor"] != "Energia elétrica" and r["setor"] != "Saneamento"]
    melhor = {}
    for r in sorted(m, key=lambda r: -r["giro"]):
        melhor.setdefault(r["t"][:4], r)
    m = list(melhor.values())
    a = {r["t"]: i for i, r in enumerate(sorted(m, key=lambda r: r["ev_ebit"]))}
    b = {r["t"]: i for i, r in enumerate(sorted(m, key=lambda r: -r["roic"]))}
    for i, r in enumerate(sorted(m, key=lambda r: a[r["t"]] + b[r["t"]])):
        r["magica"] = i + 1
    return {"feito": dt.date.today().isoformat(), "acoes": [arredonda(r) for r in sorted(res, key=lambda r: r["t"])]}


def agora(simbolos):
    """símbolo do Yahoo -> [preço, variação do dia %, hora]. O que falhar fica de fora."""
    def lote(xs):
        try:
            r = json.loads(dados.baixar(SPARK % ",".join(xs), 15))
        except (Falha, ValueError):
            return {}
        return {k: [v["fulldayPrice"], v.get("fulldayChangePercent"), (v.get("timestamp") or [0])[-1]]
                for k, v in r.items() if isinstance(v, dict) and v.get("fulldayPrice")}
    out = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for r in pool.map(lote, [simbolos[i:i + 20] for i in range(0, len(simbolos), 20)]):
            out.update(r)
    return out


def atualizado(ret):
    """O retrato do dia com o preço de agora. Os múltiplos acompanham o preço."""
    vivo = agora(["^BVSP", "BRL=X"] + [r["t"] + ".SA" for r in ret["acoes"]])
    out, hoje = [], dt.date.today()
    for r in ret["acoes"]:
        r, v = dict(r), vivo.get(r["t"] + ".SA")
        # Pulo enorme é desdobramento que o retrato ainda não conhece.
        if v and 0.6 < v[0] / r["preco"] < 1.6:
            x = v[0] / r["preco"]
            r["preco"] = v[0]
            if v[1] is not None:
                r["dia"] = round(v[1], 2)
            # Sem negócio recente não há alta nem queda do dia.
            if (hoje - dt.date.fromtimestamp(v[2])).days > 5:
                r["dia"] = None
            for k in ("p_l", "p_vp", "psr", "p_ativo", "vm"):
                if r.get(k) is not None:
                    r[k] *= x
            if r.get("dy") is not None:
                r["dy"] /= x
            for k in ("var12", "queda"):
                if r.get(k) is not None:
                    r[k] = 100 * ((1 + r[k] / 100) * x - 1)
            if r.get("queda") is not None:
                r["queda"] = min(0, r["queda"])
        out.append(arredonda(r))
    ind = {n: vivo[k][:2] for n, k in (("ibov", "^BVSP"), ("dolar", "BRL=X")) if k in vivo}
    hora = max((v[2] for k, v in vivo.items() if k.endswith(".SA")), default=0)
    return {"feito": ret["feito"], "acoes": out, "indices": ind, "vivos": len(vivo),
            "quando": dt.datetime.fromtimestamp(hora, dados.BRASILIA).strftime("%d/%m/%Y") if hora else None}
