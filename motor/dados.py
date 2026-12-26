"""Fontes da skill b3: balanços da CVM, preços do Yahoo e notícias do Google."""
import base64
import csv
import datetime as dt
import email.utils
import io
import json
import os
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

CVM = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/%s/DADOS/%s_cia_aberta_%d.zip"
CHART = "https://query1.finance.yahoo.com/v8/finance/chart/%s.SA?range=5y&interval=1d&events=div,split"
NEWS = "https://news.google.com/rss/search?q=%s&hl=pt-BR&gl=BR&ceid=BR:pt-419"
PASTA = os.path.expanduser(os.environ.get("B3_PASTA", "~/Trader/b3"))
CACHE = os.path.join(PASTA, "cache")
ACAO = re.compile(r"^[A-Z][A-Z0-9]{3}(3|4|5|6|7|8|11)$")
VERSAO_BASE = 3
# Empresas que preencheram o código de negociação errado no cadastro da CVM:
# CNPJ -> (códigos, ações por unit).
CORRIGE = {"30.306.294/0001-45": (["BPAC11", "BPAC3", "BPAC5"], {"BPAC11": 3}),
           "33.042.730/0001-04": (["CSNA3"], {}), "08.902.291/0001-15": (["CMIN3"], {}),
           "03.853.896/0001-40": (["MBRF3"], {}), "45.242.914/0001-05": (["CEAB3"], {}),
           "33.453.598/0001-23": (["RAIZ4"], {})}


BRASILIA = dt.timezone(dt.timedelta(hours=-3))


class Falha(Exception):
    pass


def baixar(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for tentativa in range(3):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 429 or e.code >= 500:
                time.sleep(2 * (tentativa + 1))
                continue
            raise Falha("HTTP %d em %s" % (e.code, url))
        except (urllib.error.URLError, OSError) as e:
            if tentativa == 2:
                raise Falha("sem resposta de %s (%s)" % (url, e))
            time.sleep(1)
    raise Falha("a fonte recusou por excesso de consultas: %s" % url)


def ler(caminho, padrao=None):
    try:
        with open(caminho, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return padrao


def gravar(caminho, dados):
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    tmp = "%s.%d-%d.tmp" % (caminho, os.getpid(), threading.get_ident())
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(dados, fh, ensure_ascii=False)
    os.replace(tmp, caminho)


def recente(caminho, horas):
    return os.path.exists(caminho) and time.time() - os.path.getmtime(caminho) < horas * 3600


# ------------------------------------------------------------------ CVM

def pacote(tipo, ano):
    """O zip anual da CVM, ou None se o ano ainda não foi publicado."""
    try:
        return zipfile.ZipFile(io.BytesIO(baixar(CVM % (tipo, tipo.lower(), ano))))
    except Falha as e:
        if "HTTP 404" in str(e):
            return None
        raise


def linhas(z, nome):
    if nome not in z.namelist():
        return
    with z.open(nome) as fh:
        for r in csv.DictReader(io.TextIOWrapper(fh, "latin-1"), delimiter=";",
                                quoting=csv.QUOTE_NONE):
            yield r


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return 0.0


def conta(quadro, cod, desc):
    """Traduz uma linha do balanço para o nome usado aqui (ou None)."""
    d = desc.lower()
    if quadro == "DRE":
        if cod == "3.01":
            return "receita"
        if cod == "3.03" and d.startswith("resultado bruto"):
            return "bruto"
        if d.startswith("resultado antes do resultado financeiro"):
            return "ebit"
        if re.match(r"3\.\d+\.01$", cod) and "atribu" in d and "controladora" in d:
            return "lucro_controladora"
        if re.match(r"3\.\d+$", cod) and "lucro" in d and "per" in d and "odo" in d \
                and "antes" not in d:
            return "lucro_total"
        if re.match(r"3\.99\.01\.\d+$", cod):
            return "lpa"
    elif quadro == "BPA" and cod in ("1.01.01", "1.01.02") \
            and (d.startswith("caixa") or d.startswith("aplica")):
        return "caixa" if cod.endswith("1") else "aplicacoes"
    elif quadro == "BPA" and cod in ("1", "1.01") and d.startswith("ativo"):
        return "ativo" if cod == "1" else "ativo_circ" if d.startswith("ativo circulante") else None
    elif quadro == "BPP":
        if cod == "2.01" and d.startswith("passivo circulante"):
            return "passivo_circ"
        if cod in ("2.01.04", "2.02.01") and d.startswith("empr"):
            return "divida_curta" if cod == "2.01.04" else "divida_longa"
        if re.match(r"2\.\d+$", cod) and d.startswith("patrim"):
            return "pl_total"
        if re.match(r"2\.\d+\.\d+$", cod) and "controladores" in d:
            return "pl_minoritarios"
    elif quadro == "DVA" and cod == "7.04.01":
        return "depreciacao"
    elif quadro.startswith("DFC") and cod == "6.01":
        return "caixa_operacional"
    return None


def cadastro(ano):
    """CNPJ -> nome, setor, ações na bolsa e composição da unit."""
    z = usado = None
    for a in (ano, ano - 1):
        z = pacote("FCA", a)
        # Em janeiro o arquivo novo ainda vem quase vazio.
        if z and sum(1 for _ in linhas(z, "fca_cia_aberta_geral_%d.csv" % a)) > 300:
            usado = a
            break
    if not usado:
        raise Falha("a CVM não devolveu o cadastro de empresas")
    out, melhor = {}, {}
    for r in linhas(z, "fca_cia_aberta_geral_%d.csv" % usado):
        c, v = r["CNPJ_Companhia"], (r["Data_Referencia"], int(num(r["Versao"])))
        if v >= melhor.get(c, ("", 0)):
            melhor[c] = v
            out[c] = {"nome": r["Nome_Empresarial"], "setor": r["Setor_Atividade"],
                      "tickers": [], "unit": {}, "perfil": {
                          "descricao": r["Descricao_Atividade"], "fundacao": r["Data_Constituicao"][:4],
                          "controle": r["Especie_Controle_Acionario"], "site": r["Pagina_Web"],
                          "situacao": r["Situacao_Emissor"], "antes": r["Nome_Empresarial_Anterior"]}}
    hoje = dt.date.today().isoformat()
    for r in linhas(z, "fca_cia_aberta_valor_mobiliario_%d.csv" % usado):
        c, t = r["CNPJ_Companhia"], (r["Codigo_Negociacao"] or "").strip().upper()
        fim = r["Data_Fim_Negociacao"]
        if c not in out or not ACAO.match(t) or r["Mercado"] != "Bolsa" or (fim and fim < hoje) \
                or (r["Data_Referencia"], int(num(r["Versao"]))) != melhor[c]:
            continue
        if t not in out[c]["tickers"]:
            out[c]["tickers"].append(t)
        if t.endswith("11"):
            n = sum(int(x) for x in re.findall(r"(\d+)\s+[A-Za-zÀ-ú]", r["Composicao_BDR_Unit"] or ""))
            if n:
                out[c]["unit"][t] = n
    for c, (ts, unit) in CORRIGE.items():
        if c in out and not out[c]["tickers"]:
            out[c].update(tickers=list(ts), unit=dict(unit))
    return {c: e for c, e in out.items() if e["tickers"]}


def extrair(z, tipo, ano, cnpjs, quadros, alvo):
    """Acumula em alvo[cnpj][con|ind][conta][período] = [valor, versão]."""
    base = "%s_cia_aberta_" % tipo.lower()
    for quadro in quadros:
        for esc in ("con", "ind"):
            for r in linhas(z, "%s%s_%s_%d.csv" % (base, quadro, esc, ano)):
                c = r["CNPJ_CIA"]
                if c not in cnpjs:
                    continue
                k = conta(quadro, r["CD_CONTA"], r["DS_CONTA"])
                if not k:
                    continue
                v = num(r["VL_CONTA"])
                if k != "lpa" and r["ESCALA_MOEDA"] == "MIL":
                    v *= 1000
                ini = r.get("DT_INI_EXERC") or ""
                per = "%s|%s" % (ini, r["DT_FIM_EXERC"])
                ordem = "%s-%03d" % (r["DT_REFER"], int(num(r["VERSAO"])))
                d = alvo.setdefault(c, {}).setdefault(esc, {}).setdefault(k, {})
                if k == "receita" and re.search("intermedia|segurador", r["DS_CONTA"].lower()):
                    alvo[c]["financeira"] = True
                atual = d.get(per)
                # Mais de uma linha serve (ex.: Banco do Brasil): vale a última não nula.
                if atual is None or ordem > atual[1] or (ordem == atual[1] and v):
                    d[per] = [v, ordem]


def base(avisar=lambda s: None):
    """Dados de todas as empresas da bolsa. Refeito uma vez por dia."""
    arq = os.path.join(CACHE, "base.json")
    b = ler(arq) if recente(arq, 24) else None
    if b and b.get("versao") == VERSAO_BASE:
        return b["empresas"]
    avisar("Atualizando os balanços da CVM (cerca de 1 minuto, uma vez por dia)...")
    ano = dt.date.today().year
    empresas = cadastro(ano)
    bruto, quadros = {}, ["DRE", "BPA", "BPP", "DVA", "DFC_MI", "DFC_MD"]
    # Em janeiro a DFP do ano que acabou ainda não saiu: a de dois anos atrás completa.
    for tipo, a in (("DFP", ano - 2), ("DFP", ano - 1), ("ITR", ano - 2), ("ITR", ano - 1),
                    ("ITR", ano)):
        z = pacote(tipo, a)
        if not z:
            continue
        extrair(z, tipo, a, empresas, quadros, bruto)
        for r in linhas(z, "%s_cia_aberta_%d.csv" % (tipo.lower(), a)):
            if r["CNPJ_CIA"] in empresas:
                q = empresas[r["CNPJ_CIA"]].setdefault("entregas", {})
                q[r["DT_REFER"]] = min(q.get(r["DT_REFER"], "9999"), r["DT_RECEB"])
        for r in linhas(z, "%s_cia_aberta_composicao_capital_%d.csv" % (tipo.lower(), a)):
            e = empresas.get(r["CNPJ_CIA"])
            chave = "%s-%03d" % (r["DT_REFER"], int(num(r["VERSAO"])))
            if e and chave >= e.get("acoes", {}).get("ref", ""):
                e["acoes"] = {
                    "ref": chave,
                    "on": num(r["QT_ACAO_ORDIN_CAP_INTEGR"]) - num(r["QT_ACAO_ORDIN_TESOURO"]),
                    "pn": num(r["QT_ACAO_PREF_CAP_INTEGR"]) - num(r["QT_ACAO_PREF_TESOURO"])}
    if not bruto:
        raise Falha("a CVM não devolveu balanços")
    for c, e in empresas.items():
        d = bruto.get(c, {})
        con = d.get("con", {})
        usa = "con" if any(v[0] for k in ("receita", "lucro_total", "lucro_controladora")
                           for v in con.get(k, {}).values()) else "ind"
        e["consolidado"] = usa == "con"
        e["financeira"] = bool(d.get("financeira")) or bool(
            re.search("banco|segurador|intermedia..o financeira", e["setor"].lower()))
        e["contas"] = {k: {p: v[0] for p, v in per.items()} for k, per in d.get(usa, {}).items()}
    gravar(arq, {"versao": VERSAO_BASE, "empresas": empresas})
    return empresas


def lucros_anuais(empresas):
    """CNPJ -> {fim do exercício: lucro} dos últimos anos, para o P/L histórico."""
    out = {}
    ano = dt.date.today().year
    for a in range(ano - 6, ano - 2):
        arq = os.path.join(CACHE, "lucros-%d.json" % a)
        d = ler(arq)
        if d is None:
            z = pacote("DFP", a)
            bruto = {}
            if z:
                extrair(z, "DFP", a, _Tudo(), ["DRE"], bruto)
            d = {}
            for c, x in bruto.items():
                for esc in ("con", "ind"):
                    for k in ("lucro_controladora", "lucro_total"):
                        for per, (v, _) in x.get(esc, {}).get(k, {}).items():
                            ini, fim = per.split("|")
                            if v and dias(ini, fim) > 350:
                                d.setdefault(c, {}).setdefault(fim, v)
            gravar(arq, d)
        for c, x in d.items():
            if c in empresas:
                out.setdefault(c, {}).update(x)
    return out


class _Tudo(object):
    def __contains__(self, _):
        return True


def dias(a, b):
    try:
        return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days
    except ValueError:
        return 0


def comunicados(cnpj, desde):
    """Fatos relevantes e comunicados entregues à CVM desde uma data."""
    ano = dt.date.today().year
    arq = os.path.join(CACHE, "ipe.json")
    d = ler(arq) if recente(arq, 6) else None
    if d is None:
        d = {}
        corte = (dt.date.today() - dt.timedelta(days=120)).isoformat()
        for a in (ano - 1, ano):
            z = pacote("IPE", a)
            if not z:
                continue
            for r in linhas(z, "ipe_cia_aberta_%d.csv" % a):
                if r["Data_Entrega"] >= corte and r["Categoria"] in (
                        "Fato Relevante", "Comunicado ao Mercado", "Aviso aos Acionistas",
                        "Calendário de Eventos Corporativos"):
                    d.setdefault(r["CNPJ_Companhia"], []).append(
                        [r["Data_Entrega"], r["Categoria"],
                         (r["Assunto"] or r["Tipo"]).replace("||", "; "), r["Link_Download"]])
        gravar(arq, d)
    return sorted((x for x in d.get(cnpj, []) if x[0] >= desde), reverse=True)


# --------------------------------------------------------- preços e notícias

def precos(ticker, horas=0.5):
    """Histórico diário de 5 anos, já ajustado por desdobramentos."""
    ticker = ticker.upper()
    if not re.match(r"^[A-Z0-9]{5,7}$", ticker):
        raise Falha("código inválido: %s" % ticker)
    arq = os.path.join(CACHE, "precos", ticker + ".json")
    if recente(arq, horas):
        return ler(arq)
    try:
        r = json.loads(baixar(CHART % ticker, 30).decode("utf-8"))["chart"]["result"][0]
    except Falha as e:
        if "HTTP 404" in str(e):
            raise Falha("%s não foi encontrado na B3" % ticker)
        raise
    q = r.get("indicators", {}).get("quote", [{}])[0]
    serie = [[dt.date.fromtimestamp(t).isoformat(), c, v or 0, h or c, l or c]
             for t, c, v, h, l in zip(r.get("timestamp", []), q.get("close", []),
                                      q.get("volume", []), q.get("high", []), q.get("low", []))
             if c]
    if not serie:
        raise Falha("%s está sem negócios" % ticker)
    m, ev = r["meta"], r.get("events", {})
    d = {"ticker": ticker, "nome": m.get("longName") or m.get("shortName") or ticker,
         "preco": m.get("regularMarketPrice") or serie[-1][1],
         "quando": dt.datetime.fromtimestamp(m.get("regularMarketTime", 0), BRASILIA).strftime("%d/%m/%Y %H:%M"),
         "serie": serie,
         "dividendos": [[dt.date.fromtimestamp(x["date"]).isoformat(), x["amount"]]
                        for x in ev.get("dividends", {}).values()],
         "desdobramentos": [[dt.date.fromtimestamp(x["date"]).isoformat(),
                             x["numerator"] / x["denominator"]]
                            for x in ev.get("splits", {}).values() if x.get("denominator")]}
    gravar(arq, d)
    return d


GENERICAS = set("banco companhia grupo brasil brasileira brasileiro holding participacoes centrais "
                "energia sociedade empresa industrias petroleo bco cia the".split())


def _simples(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.findall(r"[a-z0-9]+", s)


def noticias(ticker, nome, brasileira=True, dias_atras=7, limite=6):
    """Notícias com o código ou a marca no título: a busca pura traz muito ruído."""
    marca = next((p for p in _simples(nome) if len(p) >= 3 and p not in GENERICAS), None)
    busca = ticker if brasileira else '"%s" ações' % nome
    url = NEWS % urllib.parse.quote("%s when:%dd" % (busca, dias_atras))
    try:
        itens = ET.fromstring(baixar(url, 30)).findall(".//item")
    except ET.ParseError:
        raise Falha("notícias em formato inesperado")
    out = []
    for i in itens:
        titulo = (i.findtext("title") or "").rsplit(" - ", 1)[0]
        palavras = _simples(titulo)
        if marca not in palavras and not any(p.startswith(ticker[:4].lower()) and p[4:].isdigit()
                                             for p in palavras):
            continue
        try:
            q = email.utils.parsedate_to_datetime(i.findtext("pubDate"))
        except (TypeError, ValueError):
            continue
        out.append([q.strftime("%Y-%m-%d"), i.findtext("title") or "", i.findtext("link") or ""])
    return sorted(out, reverse=True)[:limite]


# ------------------------------------------------------------- dividendos

B3 = "https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/%s/%s"
TIPO_ACAO = {"3": "ON", "4": "PN", "5": "PNA", "6": "PNB", "7": "PNC", "8": "PND", "11": "UNT"}
ISIN = {"OR": "ON", "PR": "PN", "PA": "PNA", "PB": "PNB", "PC": "PNC", "PD": "PND"}


def _b3(metodo, **q):
    q["language"] = "pt-br"
    d = json.loads(baixar(B3 % (metodo, base64.b64encode(json.dumps(q).encode()).decode()), 30) or b"null")
    return json.loads(d) if isinstance(d, str) else d


def _data(s):
    return "%s-%s-%s" % (s[6:10], s[3:5], s[:2]) if s and len(s) >= 10 and s[6:10] < "2100" else None


def _real(s):
    return num((s or "").replace(".", "").replace(",", "."))


def proventos(raiz, desde):
    """({tipo de ação: [[data com, valor por ação, nome, pagamento]]}, segmento de listagem), da B3."""
    s = _b3("GetListedSupplementCompany", issuingCompany=raiz)
    s = s[0] if s else None
    if not s or not s.get("tradingName"):
        return {}, None
    # A lista recente traz o pagamento; a completa traz o passado. Parcelas iguais são linhas repetidas.
    recente_, tudo = {}, {}
    for x in s.get("cashDividends") or []:
        d, v = _data(x["lastDatePrior"]), _real(x["rate"])
        t = ISIN.get(x["assetIssued"][9:11], "UNT")
        if d and d >= desde and v > 0:
            recente_.setdefault((t, d, round(v, 6), x["label"]), []).append(_data(x["paymentDate"]))
    nome, pag = re.sub(r"[/.]", "", s["tradingName"]).strip(), 1
    while True:
        r = _b3("GetListedCashDividends", pageNumber=pag, pageSize=120, tradingName=nome)
        for x in r["results"]:
            d = x["lastDateTimePriorEx"][:10] if x.get("lastDateTimePriorEx") else _data(x["lastDatePriorEx"])
            v = _real(x["valueCash"]) / (_real(x["quotedPerShares"]) or 1)
            if d and d >= desde and v > 0:
                k = (x["typeStock"].strip(), d, round(v, 6), x["corporateAction"])
                tudo[k] = tudo.get(k, 0) + 1
        # A lista vem por tipo de ação, não por data: é preciso ler todas as páginas.
        if pag >= r["page"]["totalPages"]:
            break
        pag += 1
    out = {}
    for k in set(tudo) | set(recente_):
        pg = recente_.get(k, [])
        for i in range(max(tudo.get(k, 0), len(pg))):
            out.setdefault(k[0], []).append([k[1], k[2], k[3], pg[i] if i < len(pg) else None])
    return {t: sorted(v, key=lambda x: (x[0], x[1], x[3] or "")) for t, v in out.items()}, (s.get("segment") or "").strip()


def do_ticker(ticker, e, tipos):
    """Dividendos do código; unit sem lista própria soma as ações que a formam."""
    t = TIPO_ACAO.get(ticker[4:])
    if t in tipos or t != "UNT":
        return tipos.get(t, [])
    pn = next((k for k in ("PN", "PNA", "PNB") if k in tipos), None)
    n = e["unit"].get(ticker)
    if not n or not pn or "ON" not in tipos:
        return None
    soma = {}
    for k, peso in (("ON", 1), (pn, n - 1)):
        for d, v, nome, pg in tipos[k]:
            soma[d, nome, pg] = soma.get((d, nome, pg), 0) + v * peso
    return sorted([[d, round(v, 6), nome, pg] for (d, nome, pg), v in soma.items()], key=lambda x: (x[0], x[1]))


def com_proventos(cot, lista):
    """A cotação com os dividendos da B3 no lugar dos do Yahoo, ajustados por desdobramento."""
    if lista is None:
        return cot
    v = []
    for d, x, *_ in lista:
        for quando, fator in cot["desdobramentos"]:
            if quando > d:
                x /= fator
        v.append([d, x])
    hoje = dt.date.today().isoformat()
    return dict(cot, dividendos=[x for x in v if x[0] <= hoje])
