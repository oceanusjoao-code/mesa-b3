#!/usr/bin/env python3
"""Baixa os dados da CVM e grava o retrato que o site usa, em dados/*.json.

Uso: python3 motor/atualizar.py    (cerca de 2 minutos, só biblioteca padrão)
"""
import datetime as dt
import json
import os
import re
import sys
import tempfile

os.environ["B3_PASTA"] = tempfile.mkdtemp(prefix="b3-")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dados  # noqa: E402
import mercado  # noqa: E402

DESTINO = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dados")
CDA = "https://dados.cvm.gov.br/dados/FI/DOC/CDA/DADOS/cda_fi_%s.zip"


# Ação emprestada continua sendo do fundo que a cedeu.
PROPRIAS = ("Ações", "Ações e outros TVM cedidos em empréstimo")


def salvar(nome, obj):
    os.makedirs(DESTINO, exist_ok=True)
    with open(os.path.join(DESTINO, nome), "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    print("%-18s %6.0f KB" % (nome, os.path.getsize(os.path.join(DESTINO, nome)) / 1024))


def mes_atras(n):
    h = dt.date.today()
    t = h.year * 12 + h.month - 1 - n
    return "%04d%02d" % (t // 12, t % 12 + 1)


def carteiras(mes, tickers):
    """ticker -> {fundo: [quantidade, valor, nome]}, ou None se há posições sigilosas."""
    import io
    import zipfile
    z = zipfile.ZipFile(io.BytesIO(dados.baixar(CDA % mes, 300)))
    if any(True for n in z.namelist() if "_fi_CONFID_" in n for _ in dados.linhas(z, n)):
        return None
    out = {}
    for nome in (n for n in z.namelist() if "_BLC_4_" in n):
        for r in dados.linhas(z, nome):
            t = r["CD_ATIVO"]
            if t in tickers and r["TP_APLIC"] in PROPRIAS:
                f = out.setdefault(t, {}).setdefault(r["CNPJ_FUNDO_CLASSE"], [0, 0, r["DENOM_SOCIAL"]])
                f[0] += dados.num(r["QT_POS_FINAL"])
                f[1] += dados.num(r["VL_MERC_POS_FINAL"])
    return out


def fundos(empresas):
    # Enquanto há posições sigilosas o mês vem pela metade e pareceria venda em massa.
    tickers = {t for e in empresas.values() for t in e["tickers"]}
    a = b = None
    for n in range(3, 13):
        try:
            a = carteiras(mes_atras(n), tickers)
        except dados.Falha:
            continue
        if a:
            agora, antes = mes_atras(n), mes_atras(n + 3)
            b = carteiras(antes, tickers)
            break
    if not a or not b or len(a) < 100 or len(b) < 100:
        raise dados.Falha("carteiras de fundos incompletas")
    res = {}
    for t, fs in a.items():
        vivos = [f for f in fs.values() if f[0] > 0]
        ant = [f for f in b.get(t, {}).values() if f[0] > 0]
        res[t] = {"n": len(vivos), "valor": round(sum(f[1] for f in vivos)),
                  "qtd": round(sum(f[0] for f in vivos)), "n_ant": len(ant),
                  "qtd_ant": round(sum(f[0] for f in ant)),
                  "top": [[f[2], round(f[1])] for f in sorted(vivos, key=lambda x: -x[1])[:6]]}
    return {"mes": agora, "mes_ant": antes, "acoes": res}


def insiders(empresas):
    """Compras e vendas à vista de controladores, conselheiros e diretores, por mês."""
    ano = dt.date.today().year
    corte = "%s-%s-01" % (mes_atras(12)[:4], mes_atras(12)[4:])
    regs, versao = {}, {}
    for a in (ano - 1, ano):
        z = dados.pacote("VLMO", a)
        if not z:
            continue
        for r in dados.linhas(z, "vlmo_cia_aberta_con_%d.csv" % a):
            c, m = r["CNPJ_Companhia"], r["Data_Referencia"]
            if c not in empresas or m < corte or r["Tipo_Empresa"] != "Companhia":
                continue
            v = int(dados.num(r["Versao"]))
            if v > versao.get((c, m), 0):
                versao[c, m] = v
                regs[c, m] = []
            if v == versao[c, m]:
                regs[c, m].append(r)
    out = {}
    for (c, m), rs in regs.items():
        e = out.setdefault(c, {"meses": {}, "recompra": 0, "cargos": {}})
        mes = e["meses"].setdefault(m[:7], [0, 0])
        for r in rs:
            mov = r["Tipo_Movimentacao"]
            if mov not in ("Compra à vista", "Venda à vista") or r["Tipo_Ativo"] not in ("Ações", "Units"):
                continue
            v = dados.num(r["Volume"])
            # Volume muito acima do possível é erro de digitação da empresa.
            if v <= 0 or v > 5e10:
                continue
            compra = mov.startswith("Compra")
            cargo = r["Tipo_Cargo"].replace(" ou Vinculado", "").strip()
            if not cargo:
                e["recompra"] += v if compra else 0
                continue
            mes[0 if compra else 1] += round(v)
            q = e["cargos"].setdefault(cargo, [0, 0])
            q[0 if compra else 1] += round(v)
    for e in out.values():
        e["recompra"] = round(e["recompra"])
    return out


def resultado_por_ano(z, a):
    """{"lucro"|"receita": {CNPJ: {ano: valor}}} de um arquivo DFP, com o ano anterior junto."""
    bruto, out = {}, {"lucro": {}, "receita": {}}
    dados.extrair(z, "DFP", a, dados._Tudo(), ["DRE"], bruto)
    for c, x in bruto.items():
        usa = "con" if any(v[0] for k in ("receita", "lucro_total", "lucro_controladora")
                           for v in x.get("con", {}).get(k, {}).values()) else "ind"
        for nome, k in (("lucro", "lucro_controladora"), ("lucro", "lucro_total"), ("receita", "receita")):
            for per, (v, _) in x.get(usa, {}).get(k, {}).items():
                ini, fim = per.split("|")
                if v and dados.dias(ini, fim) > 350:
                    out[nome].setdefault(c, {}).setdefault(fim[:4], round(v))
    return out


def historico():
    """Lucro e receita anuais desde 2009. Anos antigos não mudam: só os dois últimos são relidos."""
    h = {"lucro": dados.ler(os.path.join(DESTINO, "historico.json"), {}),
         "receita": dados.ler(os.path.join(DESTINO, "receitas.json"), {})}
    ano = dt.date.today().year
    for a in range(ano - 1 if h["lucro"] and h["receita"] else 2010, ano + 1):
        z = dados.pacote("DFP", a)
        for nome, cs in (resultado_por_ano(z, a) if z else {}).items():
            for c, x in cs.items():
                for y, v in x.items():
                    # Fica o valor publicado na época, não o reapresentado depois.
                    if int(y) >= a:
                        h[nome].setdefault(c, {})[y] = v
                    else:
                        h[nome].setdefault(c, {}).setdefault(y, v)
    return h


def socios(empresas):
    """CNPJ -> [[nome, % do total de ações]] dos maiores acionistas (Formulário de Referência)."""
    out, ano = {}, dt.date.today().year
    for a in (ano - 1, ano):
        z = dados.pacote("FRE", a)
        melhor, linhas = {}, {}
        for r in dados.linhas(z, "fre_cia_aberta_posicao_acionaria_%d.csv" % a) if z else ():
            c, v = r["CNPJ_Companhia"], (r["Data_Referencia"], int(dados.num(r["Versao"])))
            if c not in empresas or v < melhor.get(c, ("", 0)) or r["ID_Acionista_Relacionado"]:
                continue
            if v > melhor.get(c, ("", 0)):
                melhor[c], linhas[c] = v, {}
            linhas[c][r["ID_Acionista"] or r["Acionista"]] = [r["Acionista"], round(dados.num(r["Percentual_Total_Acoes_Circulacao"]), 2)]
        for c, x in linhas.items():
            v = sorted((s for s in x.values() if s[1] > 0), key=lambda s: -s[1])
            # Soma muito diferente de 100% é formulário preenchido errado.
            if v and 90 <= sum(s[1] for s in v) <= 110:
                out[c] = v[:8]
    return out


def selic():
    """Juro básico ao ano, para comparar com a renda fixa."""
    try:
        return float(json.loads(dados.baixar(
            "https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json", 30))[0]["valor"])
    except (dados.Falha, ValueError, LookupError):
        return dados.ler(os.path.join(DESTINO, "info.json"), {}).get("selic")


def ipca():
    """Inflação de cada mês nos últimos 11 anos."""
    try:
        r = json.loads(dados.baixar("https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados?formato=json&dataInicial=01/01/%d"
                                    % (dt.date.today().year - 11), 30))
        return [[x["data"][6:] + "-" + x["data"][3:5], float(x["valor"])] for x in r]
    except (dados.Falha, ValueError, LookupError):
        return dados.ler(os.path.join(DESTINO, "info.json"), {}).get("ipca", [])


def proventos(empresas):
    """{"acoes": {código: dividendos}, "segmentos": {raiz: segmento}}. O que falhar fica como estava."""
    import concurrent.futures
    velho = dados.ler(os.path.join(DESTINO, "proventos.json"), {"acoes": {}, "segmentos": {}})
    desde = (dt.date.today() - dt.timedelta(days=365 * 5 + 60)).isoformat()
    novo, falhas = {"acoes": {}, "segmentos": {}}, 0
    pares = sorted({(t[:4], c) for c, e in empresas.items() for t in e["tickers"]})

    def uma(x):
        try:
            return dados.proventos(x[0], desde)
        except (dados.Falha, ValueError, LookupError, TypeError):
            return None
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for (raiz, c), r in zip(pares, pool.map(uma, pares)):
            falhas += r is None
            for t in (t for t in empresas[c]["tickers"] if t[:4] == raiz):
                v = dados.do_ticker(t, empresas[c], r[0]) if r else velho["acoes"].get(t)
                if v is not None:
                    novo["acoes"][t] = v
            seg = r[1] if r else velho["segmentos"].get(raiz)
            if seg:
                novo["segmentos"][raiz] = seg
    print("proventos: %d de %d empresas falharam" % (falhas, len(pares)))
    return novo


def main():
    empresas = dados.base(print)
    if len(empresas) < 200:
        raise dados.Falha("só %d empresas: a CVM parece incompleta" % len(empresas))
    for c, x in dados.lucros_anuais(empresas).items():
        empresas[c]["lucros"] = x
    dados.comunicados("", "9999")
    ipe = dados.ler(os.path.join(dados.CACHE, "ipe.json"), {})
    corte = (dt.date.today() - dt.timedelta(days=60)).isoformat()
    com = {c: [x for x in sorted(v, reverse=True) if x[0] >= corte][:12]
           for c, v in ipe.items() if c in empresas}
    f, i, h, s, so = fundos(empresas), insiders(empresas), historico(), selic(), socios(empresas)
    pv = proventos(empresas)
    try:
        m = mercado.retrato(empresas, h["lucro"], h["receita"], pv["acoes"])
    except dados.Falha as err:
        # O Yahoo pode recusar: o site segue com o retrato anterior.
        m = None
        print("mercado.json ficou como estava: %s" % err)
    # Só grava depois que tudo deu certo, para nunca publicar um retrato pela metade.
    salvar("base.json", empresas)
    salvar("comunicados.json", com)
    salvar("fundos.json", f)
    salvar("insiders.json", i)
    salvar("historico.json", h["lucro"])
    salvar("receitas.json", h["receita"])
    salvar("socios.json", so)
    salvar("proventos.json", pv)
    if m:
        salvar("mercado.json", m)
    salvar("info.json", {"atualizado": dt.date.today().isoformat(), "empresas": len(empresas), "selic": s, "ipca": ipca()})


if __name__ == "__main__":
    main()
