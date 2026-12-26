"use strict";
/* Painel do mercado, screener, comparador e perfil do investidor. */
let _bolsa = null, _hora = 0;
// A bolsa inteira numa resposta só; vale 3 minutos.
function bolsa() {
  if (!_bolsa || Date.now() - _hora > 18e4) {
    _hora = Date.now();
    _bolsa = api("mercado").then(r => {
      r.acoes.forEach(a => {
        a.mgraham = a.graham ? 100 * (a.graham / a.preco - 1) : null;
        a.mbazin = a.bazin ? 100 * (a.bazin / a.preco - 1) : null;
        a.minimo = a.min52 ? Math.max(0, 100 * (a.preco / a.min52 - 1)) : null;
        a.firme = a.sinal === "oportunidade" || a.sinal === "sem_desconto";
      });
      r.por = Object.fromEntries(r.acoes.map(a => [a.t, a]));
      return r;
    });
    _bolsa.catch(() => { _bolsa = null; });
  }
  return _bolsa;
}

/* ---------------------------------------------- glossário e formatos */
const vz = v => v == null ? "n/d" : br(v, 1) + "x", p1 = v => pct(v), n1 = v => br(v, 1), n2 = v => br(v, 2);
// chave: [nome, formato, melhor quando (1 maior, -1 menor, 0 não se compara), explicação]
const IND = {
  preco: ["Preço", rs, 0, "Preço da última negociação, com atraso."],
  dia: ["No dia", v => pct(v, 1), 0, "Variação no último dia de negociação."],
  var12: ["Em 12 meses", v => pct(v, 1), 1, "Quanto o preço mudou em um ano, sem contar dividendos."],
  queda: ["Do topo de 3 anos", p1, 0, "Distância até o maior preço dos últimos 3 anos. -40% quer dizer que caiu 40% desde lá."],
  minimo: ["Acima da mínima", p1, 0, "Quanto o preço está acima do menor valor em 12 meses. Perto de zero, está na mínima."],
  p_l: ["P/L", n1, -1, "Preço dividido pelo lucro. Mostra em quantos anos o lucro de hoje pagaria a ação. Menor é mais barato, mas baixo demais pode ser lucro que não se repete."],
  pl_tipico: ["P/L de costume", n1, 0, "P/L do meio desta ação nos últimos 5 anos. Se o atual está abaixo, ela está mais barata que o normal dela."],
  p_vp: ["P/VP", n2, -1, "Preço dividido pelo patrimônio. Abaixo de 1, a bolsa paga menos do que a empresa tem nos livros."],
  psr: ["P/Receita", n2, -1, "Preço dividido por tudo o que a empresa vende em um ano."],
  p_ativo: ["P/Ativo", n2, -1, "Preço dividido por tudo o que a empresa possui."],
  ev_ebit: ["EV/EBIT", n1, -1, "Valor da empresa com a dívida, dividido pelo lucro da operação. Menor é mais barato."],
  ev_ebitda: ["EV/EBITDA", n1, -1, "Valor da empresa com a dívida, dividido pela geração de caixa aproximada. Menor é mais barato."],
  lpa: ["Lucro por ação", rs, 0, "Lucro de 12 meses dividido pelo número de ações."],
  vpa: ["Patrimônio por ação", rs, 0, "Quanto do patrimônio cabe a cada ação."],
  graham: ["Preço de Graham", rs, 0, "Preço justo pela conta de Benjamin Graham: raiz de 22,5 × lucro por ação × patrimônio por ação. Não serve para empresa com prejuízo nem para as de crescimento rápido."],
  mgraham: ["Margem Graham", v => pct(v, 1), 1, "Quanto o preço de Graham está acima do preço de hoje. Positivo indica desconto por essa conta."],
  bazin: ["Preço teto Bazin", rs, 0, "Preço máximo para receber 6% ao ano em dividendos, pela média paga nos últimos 5 anos."],
  mbazin: ["Margem Bazin", v => pct(v, 1), 1, "Quanto o preço teto de Bazin está acima do preço de hoje. Positivo quer dizer dividendo médio acima de 6% ao ano."],
  mg_bruta: ["Margem bruta", p1, 1, "De cada R$ 100 vendidos, quanto sobra depois do custo do produto."],
  mg_ebitda: ["Margem EBITDA", p1, 1, "De cada R$ 100 vendidos, quanto a operação gera antes de juros, impostos e desgaste."],
  mg_ebit: ["Margem EBIT", p1, 1, "De cada R$ 100 vendidos, quanto sobra da operação antes de juros e impostos."],
  mg_liq: ["Margem líquida", p1, 1, "De cada R$ 100 vendidos, quanto vira lucro no fim."],
  giro_ativo: ["Giro do ativo", n2, 1, "Quanto a empresa vende por ano para cada real que possui."],
  roe: ["ROE", p1, 1, "Lucro sobre o dinheiro dos sócios. 15% quer dizer R$ 15 por ano para cada R$ 100 investidos na empresa."],
  roa: ["ROA", p1, 1, "Lucro sobre tudo o que a empresa possui."],
  roic: ["ROIC", p1, 1, "Retorno sobre o dinheiro dos sócios e o da dívida, juntos. Mostra se o negócio em si é bom."],
  dy: ["Dividendos em 12 meses", p1, 1, "Dividendos dos últimos 12 meses divididos pelo preço. Muito alto pode ser um pagamento que não se repete."],
  dps: ["Dividendo por ação", rs, 0, "Soma dos dividendos e juros sobre capital dos últimos 12 meses, por ação."],
  payout: ["Parte do lucro paga", v => pct(v), 0, "Quanto do lucro virou dividendo. Acima de 100%, pagou mais do que ganhou, e isso não dura."],
  liq_corrente: ["Liquidez corrente", n2, 1, "O que a empresa recebe em um ano dividido pelo que paga em um ano. Abaixo de 1 pede atenção."],
  div_ebitda: ["Dívida/EBITDA", vz, -1, "Quantos anos de geração de caixa pagariam a dívida. Acima de 3 é alto. Negativo quer dizer caixa maior que a dívida."],
  div_pl: ["Dívida líquida/patrimônio", n2, -1, "Dívida, já tirando o caixa, comparada ao dinheiro dos sócios."],
  div_bruta_pl: ["Dívida bruta/patrimônio", n2, -1, "Dívida total comparada ao dinheiro dos sócios."],
  pl_ativo: ["Patrimônio/ativo", p1, 1, "Parte da empresa que é dos sócios, e não de credores."],
  cresc_receita: ["Receita em 12 meses", v => pct(v, 1), 1, "Quanto a receita mudou contra os 12 meses anteriores."],
  cresc_lucro: ["Lucro em 12 meses", v => pct(v, 1), 1, "Quanto o lucro mudou contra os 12 meses anteriores."],
  cagr_receita: ["Receita, 5 anos", v => pct(v, 1), 1, "Crescimento médio da receita por ano, em 5 anos."],
  cagr_lucro: ["Lucro, 5 anos", v => pct(v, 1), 1, "Crescimento médio do lucro por ano, em 5 anos. Fica sem dado se houve prejuízo em uma das pontas."],
  vm: ["Valor de mercado", grana, 0, "Quanto a bolsa paga pela empresa inteira."],
  giro: ["Negociado por dia", grana, 1, "Quanto a ação negocia por dia, em média. Abaixo de R$ 1 milhão pode ser difícil vender."],
  sinal: ["Sinal de longo prazo", v => SINAL[v]?.[1] ?? "sem dado", 0, "A regra do site: lucro firme em 10 anos, queda de 25% ou mais desde o topo de 3 anos e P/L menor que o de costume. Verde cumpre as três."]
};
const SINAL = { oportunidade: ["verde", "Na baixa"], sem_desconto: ["amarelo", "Boa, sem desconto"], irregular: ["vermelho", "Lucro irregular"], arriscada: ["vermelho", "Queda arriscada"] };
const selo = s => SINAL[s] ? `<span class="selo ${SINAL[s][0]}"><i></i>${SINAL[s][1]}</span>` : '<span class="sub">sem dado</span>';
const ajuda = k => `<button type="button" class="i" data-i="${k}" aria-label="O que é ${esc(IND[k]?.[0] ?? "isto")}">?</button>`;
const OUTRAS = {
  sentimento: "Quantas ações subiram e quantas caíram no último dia, entre as que negociam mais de R$ 1 milhão por dia.",
  setores: "Dividendo do meio das empresas de cada setor, em 12 meses. Só setores com 3 empresas ou mais.",
  matriz: "Cada ponto é uma empresa. Mais para a esquerda, mais barata pelo lucro. Mais para cima, mais rentável. O canto de cima à esquerda junta as duas coisas, mas também esconde lucros que não se repetem.",
  magica: "Fórmula de Joel Greenblatt: soma a posição da empresa em preço baixo (EV/EBIT) e em retorno alto (ROIC). Ficam fora bancos, seguros, energia e saneamento.",
  r_roe: "Empresas com lucro firme e o maior retorno sobre o dinheiro dos sócios.",
  r_dy: "Só empresas que pagaram menos do que lucraram. Assim saem os dividendos extraordinários.",
  r_cresc: "Empresas com lucro firme e o maior crescimento médio do lucro por ano, em 5 anos.",
  r_graham: "Empresas com lucro firme e a maior distância até o preço de Graham."
};
const textoAjuda = k => IND[k]?.[3] ?? OUTRAS[k] ?? "";
document.addEventListener("click", e => { const i = e.target.closest?.(".i"); if (i) { e.stopPropagation(); e.preventDefault(); const r = i.getBoundingClientRect(); mostrar({ clientX: r.left, clientY: r.top }, esc(textoAjuda(i.dataset.i))); } else esconder(); }, true);
document.addEventListener("pointerover", e => { const i = e.target.closest?.(".i"); if (i && e.pointerType === "mouse") { const r = i.getBoundingClientRect(); mostrar({ clientX: r.left, clientY: r.top }, esc(textoAjuda(i.dataset.i))); } });
document.addEventListener("pointerout", e => { if (e.target.closest?.(".i") && e.pointerType === "mouse") esconder(); });

const favs = () => guarda.ler("favoritas", []);
const alternar = t => { const f = favs(); guarda.gravar("favoritas", f.includes(t) ? f.filter(x => x !== t) : [...f, t]); return !f.includes(t); };
const mediana = v => { const s = v.filter(x => x != null).sort((a, b) => a - b); return s.length ? s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2 : null; };
// Uma ação por empresa: a mais negociada.
function unicas(l) { const m = {}; l.forEach(a => { const k = a.razao; if (!m[k] || a.giro > m[k].giro) m[k] = a; }); return Object.values(m); }
const cor = v => v > 0 ? "sobe" : v < 0 ? "desce" : "";
const carregando = txt => `<p class="sub">${txt}</p>`;

/* -------------------------------------------------------------- painel */
const ULTIMAS = ["PETR4", "VALE3", "ITUB4", "BBAS3", "WEGE3"];
async function painel() {
  const v = ++vez; aba(""); desenhar = () => {}; document.title = "Marcos investimentos";
  const ult = guarda.ler("ultimas", ULTIMAS), semPerfil = !guarda.ler("plano", {}).feito;
  tela.innerHTML = `<div class="cab" style="margin:0"><div><h1 style="font-size:24px;font-weight:600;line-height:1.2;letter-spacing:-.01em">Visão do mercado</h1><p class="sub" id="quando">A bolsa inteira, com balanços da CVM</p></div></div>
  ${semPerfil ? `<div class="nota linha" style="justify-content:space-between"><span><b>Comece pelo seu perfil.</b> Diga quanto quer investir e por quanto tempo. Cada empresa passa a mostrar se cabe nas suas regras.</span><button class="acao" data-ir="perfil">Preencher em 1 minuto</button></div>` : ""}
  <section class="bloco"><div class="cab"><h2>Minhas favoritas</h2><button class="leve" data-ir="favoritas">Ver todas</button></div><div id="minhas">${carregando("Buscando os preços…")}</div></section>
  <div class="linha"><span class="sub">Vistas por último</span>${ult.map(t => `<button class="ficha" data-t="${esc(t)}">${esc(t)}</button>`).join("")}</div>
  <div id="painel" style="display:grid;gap:inherit">${carregando("Juntando os números da bolsa…")}</div>`;
  quadroFavoritas();
  let r; try { r = await bolsa(); } catch (e) { if (v === vez) $("#painel").innerHTML = `<p class="nota">O mercado não carregou: ${esc(e.message)}. Recarregue a página em um minuto.</p>`; return; }
  if (v !== vez) return;
  $("#quando").textContent = `Preços de ${r.quando || dia(r.feito)}. Balanços e indicadores de ${dia(r.feito)}.`;
  const liq = r.acoes.filter(a => a.giro >= 1e6), emp = unicas(liq), dias = liq.filter(a => a.dia != null);
  const alta = dias.filter(a => a.dia > 0).length, baixa_ = dias.filter(a => a.dia < 0).length, igual = dias.length - alta - baixa_;
  const vivos = emp.filter(a => a.p_l), abaixoG = emp.filter(a => a.mgraham != null && a.mgraham > 0).length, comG = emp.filter(a => a.mgraham != null).length;
  const na = emp.filter(a => a.sinal === "oportunidade");
  const st = {}; emp.forEach(a => (st[a.setor] ??= []).push(a.dy)); 
  const setores = Object.entries(st).filter(x => x[1].length >= 3).map(([s, x]) => [s, mediana(x)]).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const card = (n, b, s, k) => `<div class="cartao"><span>${n}${k ? ajuda(k) : ""}</span><b class="num">${b}</b><small>${s}</small></div>`;
  const placar = (l, k, f, c) => `<ul class="placar">${l.map(a => `<li>${estrela(a.t)}<button data-t="${a.t}">${a.t}<small>${esc(a.nome)}</small></button><b class="num ${c ? cor(a[k]) : ""}">${f(a[k])}</b></li>`).join("")}</ul>`;
  const top = (l, k, s = -1, n = 5) => [...l].filter(a => a[k] != null).sort((a, b) => s * (a[k] - b[k])).slice(0, n);
  const firmes = emp.filter(a => a.firme), quadro = (t, k, corpo) => `<section class="bloco"><h2 class="tt">${t}${k ? ajuda(k) : ""}</h2>${corpo}</section>`;
  const ib = r.indices.ibov, dl = r.indices.dolar;
  const seta = x => x == null ? "" : `<span class="${cor(x)}">${x > 0 ? "↑" : x < 0 ? "↓" : ""} ${br(Math.abs(x), 1)}%</span>`, antes = i => i[0] / (1 + (i[1] || 0) / 100);
  const parte = (n, v, c) => `<div><dt><i class="ponto ${c}"></i>${n}</dt><dd>${v} <span class="sub">(${br(100 * v / dias.length, 0)}%)</span></dd></div>`;
  mostraLado(`<div class="identidade"><h1>Hoje na bolsa</h1><p class="sub">Último pregão: ${r.quando || dia(r.feito)}</p></div>
    ${ib ? `<section class="dado meio"><h2>Ibovespa <span class="etiq">No dia</span></h2><div class="valor"><b>${br(ib[0], 0)}</b>${seta(ib[1])}</div><dl class="pares"><div><dt>Dia anterior</dt><dd>${br(antes(ib), 0)}</dd></div></dl></section>` : ""}
    ${dl ? `<section class="dado meio"><h2>Dólar <span class="etiq">No dia</span></h2><div class="valor"><b>${rs(dl[0])}</b>${seta(dl[1])}</div><dl class="pares"><div><dt>Dia anterior</dt><dd>${rs(antes(dl))}</dd></div></dl></section>` : ""}
    <section class="dado"><h2>Clima do dia ${ajuda("sentimento")}</h2><div class="clima">${rosca([[alta, "var(--bom)"], [igual, "var(--apagado)"], [baixa_, "var(--ruim)"]], `${alta} ações subiram, ${baixa_} caíram e ${igual} ficaram iguais`)}<dl class="pares">${parte("Subiram", alta, "verde")}${parte("Iguais", igual, "")}${parte("Caíram", baixa_, "vermelho")}</dl></div><p class="sub" style="margin-top:11px">${alta > baixa_ * 1.5 ? "Alta espalhada pela bolsa." : baixa_ > alta * 1.5 ? "Queda espalhada pela bolsa." : "Dia dividido."} Um dia só não muda uma decisão de anos.</p></section>`);
  $("#painel").innerHTML = `
  <div class="cartoes">
    ${card("Juro básico (Selic)", br(r.selic, 2) + "%", "ao ano, para comparar")}
    ${card("P/L do meio", n1(mediana(vivos.map(a => a.p_l))), "metade está abaixo", "p_l")}
    ${card("Dividendo do meio", pct(mediana(emp.map(a => a.dy))), "em 12 meses", "dy")}
    ${card("ROE do meio", pct(mediana(emp.map(a => a.roe))), "retorno dos sócios", "roe")}
    ${card("Abaixo de Graham", `${br(100 * abaixoG / comG, 0)}%`, `${abaixoG} de ${comG} empresas`, "graham")}
    <button class="cartao" data-ir="baixa"><span>Boas empresas na baixa</span><b class="num" style="color:var(--realce)">${na.length}</b><small>Ver a lista</small></button>
    ${card("Ações no site", br(r.acoes.length, 0), `${liq.length} com bom volume`)}
    <button class="cartao" data-ir="screener"><span>Procurar ações</span><b style="color:var(--realce)">Screener</b><small>Filtrar por indicador</small></button>
  </div>
  <div class="tres">
    ${quadro("Maiores altas do dia", null, placar(top(dias, "dia"), "dia", x => pct(x, 1), 1))}
    ${quadro("Maiores quedas do dia", null, placar(top(dias, "dia", 1), "dia", x => pct(x, 1), 1))}
    ${quadro("Setores que mais pagam", "setores", `<ul class="placar">${setores.map(([s, x]) => `<li><button data-setor="${esc(s)}">${esc(s)}</button><b class="num">${pct(x)}</b></li>`).join("")}</ul>`)}
  </div>
  <section class="bloco"><div class="cab"><h2 class="tt" style="margin:0">Preço contra rentabilidade ${ajuda("matriz")}</h2><div class="legenda" style="margin:0"><span><i class="q" style="background:var(--s1);border-radius:50%"></i>Boa empresa na baixa</span><span><i class="q" style="background:var(--s2);border-radius:50%"></i>Demais empresas</span></div></div><div id="g-matriz"></div><p class="sub" style="margin-top:6px">Toque em um ponto para abrir a empresa. Ficam fora as que têm prejuízo, P/L acima de 40 ou ROE acima de 60%. Os mesmos números estão no screener.</p></section>
  <div class="cinco">
    ${quadro("Mais rentáveis", "r_roe", placar(top(firmes, "roe"), "roe", p1))}
    ${quadro("Mais dividendos", "r_dy", placar(top(firmes.filter(a => a.payout && a.payout <= 100), "dy"), "dy", p1))}
    ${quadro("Fórmula Mágica", "magica", placar(top(emp, "magica", 1), "magica", x => x + "º"))}
    ${quadro("Lucro que mais cresce", "r_cresc", placar(top(firmes, "cagr_lucro"), "cagr_lucro", x => pct(x, 1)))}
    ${quadro("Desconto de Graham", "r_graham", placar(top(firmes, "mgraham"), "mgraham", x => pct(x, 1)))}
  </div>
  <p class="sub">As listas mostram números, não recomendações. Só entram ações com mais de R$ 1 milhão negociado por dia, uma por empresa.</p>`;
  const pts = emp.filter(a => a.p_l > 0 && a.p_l <= 40 && a.roe > 0 && a.roe <= 60);
  desenhar = () => dispersao($("#g-matriz"), pts.map(a => ({ t: a.t, x: a.p_l, y: a.roe, on: a.sinal === "oportunidade", dica: `<b>${a.t}</b> ${esc(a.nome)}<br>P/L ${n1(a.p_l)}, ROE ${pct(a.roe)}` })));
  desenhar();
}
document.addEventListener("click", e => {
  const a = e.target.closest?.("[data-ir]"); if (a) ir(a.dataset.ir);
  const s = e.target.closest?.("[data-setor]"); if (s) { guarda.gravar("tela", { f: ["liq"], setor: s.dataset.setor, ord: "dy", sen: -1 }); ir("screener"); }
});

/* ------------------------------------------------------------ screener */
const CHIPS = [
  ["fav", "★ Favoritas", a => favs().includes(a.t)], ["baixa", "Na baixa (regra do site)", a => a.sinal === "oportunidade"],
  ["firme", "Lucro firme em 10 anos", a => a.firme], ["graham", "Graham: 20% de desconto", a => a.mgraham >= 20],
  ["bazin", "Bazin: dividendo acima de 6%", a => a.mbazin >= 0 && a.mbazin != null], ["pl", "P/L até 15", a => a.p_l > 0 && a.p_l <= 15],
  ["roe", "ROE de 15% ou mais", a => a.roe >= 15], ["roic", "ROIC de 12% ou mais", a => a.roic >= 12],
  ["rec", "Receita cresce 10% ao ano", a => a.cagr_receita >= 10], ["luc", "Lucro cresce 10% ao ano", a => a.cagr_lucro >= 10],
  ["div", "Dívida baixa", a => a.fin || (a.div_ebitda != null && a.div_ebitda <= 2.5)], ["liq", "Negocia mais de R$ 1 mi por dia", a => a.giro >= 1e6]
];
const COLUNAS = ["preco", "dia", "sinal", "queda", "p_l", "pl_tipico", "graham", "mgraham", "bazin", "mbazin", "dy", "dps", "p_vp", "roe", "roic", "mg_bruta", "mg_liq", "div_ebitda", "liq_corrente", "cagr_receita", "cagr_lucro", "lpa", "vpa", "ev_ebit", "var12", "minimo", "vm", "giro"];
const COLORIDAS = ["dia", "mgraham", "mbazin", "cagr_receita", "cagr_lucro", "var12"];
async function screener() {
  const v = ++vez; aba("screener"); desenhar = () => {}; document.title = "Screener · Marcos investimentos";
  const e0 = { f: ["liq"], setor: "", ord: "vm", sen: -1, ...guarda.ler("tela", {}) }; let busca = "";
  tela.innerHTML = `<section class="bloco"><div class="cab"><div><h2>Screener</h2><p class="sub">Ligue os filtros que importam para você. Toque no nome da coluna para ordenar e no código para abrir a empresa.</p></div><button class="leve" id="zerar">Limpar filtros</button></div>
    <div class="filtros" id="chips">${CHIPS.map(c => `<button data-f="${c[0]}" aria-pressed="false">${c[1]}</button>`).join("")}</div>
    <div class="linha" style="margin-bottom:12px"><input id="busca" placeholder="Buscar por código ou nome" aria-label="Buscar por código ou nome"><select id="setor" aria-label="Setor"><option value="">Todos os setores</option></select><span class="sub" id="total" role="status"></span></div>
    <div id="lista">${carregando("Juntando os números da bolsa…")}</div>
    <details><summary>O que cada coluna quer dizer</summary><dl class="fatos" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">${COLUNAS.map(k => `<div><dt style="color:var(--tinta);font-weight:650">${IND[k][0]}</dt><dd class="sub" style="font-weight:400">${IND[k][3]}</dd></div>`).join("")}</dl></details></section>`;
  let r; try { r = await bolsa(); } catch (e) { if (v === vez) $("#lista").innerHTML = `<p class="nota">Não carregou: ${esc(e.message)}. Recarregue a página em um minuto.</p>`; return; }
  if (v !== vez) return;
  $("#setor").innerHTML += [...new Set(r.acoes.map(a => a.setor))].sort((a, b) => a.localeCompare(b, "pt")).map(s => `<option${s === e0.setor ? " selected" : ""}>${esc(s)}</option>`).join("");
  const semAcento = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const pinta = () => {
    guarda.gravar("tela", e0);
    $$("#chips button").forEach(b => b.setAttribute("aria-pressed", e0.f.includes(b.dataset.f)));
    const fs = CHIPS.filter(c => e0.f.includes(c[0])).map(c => c[2]), q = semAcento(busca), s = e0.sen, k = e0.ord;
    const l = r.acoes.filter(a => fs.every(f => f(a)) && (!e0.setor || a.setor === e0.setor) && (!q || semAcento(a.t + " " + a.nome + " " + a.razao).includes(q)));
    const ordem = { oportunidade: 0, sem_desconto: 1, irregular: 2, arriscada: 3 };
    l.sort((a, b) => {
      if (k === "t" || k === "nome" || k === "setor") return s * a[k].localeCompare(b[k], "pt");
      const x = k === "sinal" ? ordem[a.sinal] : a[k], y = k === "sinal" ? ordem[b.sinal] : b[k];
      return x == null ? (y == null ? 0 : 1) : y == null ? -1 : s * (x - y); // sem dado fica no fim
    });
    $("#total").textContent = `${l.length} de ${r.acoes.length} ações`;
    const cab = (id, n, d) => `<th scope="col"${d ? ' class="d"' : ""}${k === id ? ` aria-sort="${s > 0 ? "ascending" : "descending"}"` : ""}><button data-o="${id}"${IND[id] ? ` title="${esc(IND[id][3])}"` : ""}>${n}${k === id ? (s > 0 ? " ↑" : " ↓") : ""}</button></th>`;
    const velha = $(".grade"), px = velha?.scrollLeft || 0;
    $("#lista").innerHTML = l.length ? `<div class="grade" tabindex="0" aria-label="Tabela de ações"><table><thead><tr>${cab("t", "Ação")}${cab("nome", "Empresa")}${cab("setor", "Setor")}${COLUNAS.map(c => cab(c, IND[c][0], c !== "sinal")).join("")}</tr></thead><tbody>${l.map(a => `<tr><th scope="row">${estrela(a.t)}<button data-t="${a.t}">${a.t}</button></th><td>${esc(a.nome)}</td><td class="sub">${esc(a.setor)}</td>${COLUNAS.map(c => c === "sinal" ? `<td>${selo(a.sinal)}</td>` : `<td class="d ${COLORIDAS.includes(c) ? cor(a[c]) : ""}">${a[c] == null ? '<span class="sub">n/d</span>' : IND[c][1](a[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : `<p class="nota">Nenhuma ação passa em todos esses filtros. Desligue um deles.</p>`;
    if (px && $(".grade")) $(".grade").scrollLeft = px;
  };
  $("#chips").onclick = e => { const f = e.target.dataset.f; if (!f) return; e0.f = e0.f.includes(f) ? e0.f.filter(x => x !== f) : [...e0.f, f]; pinta(); };
  $("#zerar").onclick = () => { Object.assign(e0, { f: ["liq"], setor: "", ord: "vm", sen: -1 }); busca = $("#busca").value = $("#setor").value = ""; pinta(); };
  $("#busca").oninput = e => { busca = e.target.value.trim(); pinta(); };
  $("#setor").onchange = e => { e0.setor = e.target.value; pinta(); };
  $("#lista").onclick = e => {
    const o = e.target.closest("[data-o]")?.dataset.o;
    if (o) { if (e0.ord === o) e0.sen *= -1; else { e0.ord = o; e0.sen = ["t", "nome", "setor", "sinal", "queda", "minimo"].includes(o) || IND[o]?.[2] === -1 ? 1 : -1; } pinta(); }
  };
  pinta();
}

/* ---------------------------------------------------------- comparador */
const GRUPOS_IND = [
  ["Preço", ["p_l", "pl_tipico", "p_vp", "psr", "p_ativo", "ev_ebit", "ev_ebitda", "lpa", "vpa"]],
  ["Rentabilidade", ["roe", "roic", "roa"]],
  ["Margens", ["mg_bruta", "mg_ebitda", "mg_ebit", "mg_liq", "giro_ativo"]],
  ["Dividendos", ["dy", "dps", "payout"]],
  ["Dívida", ["div_ebitda", "div_pl", "div_bruta_pl", "liq_corrente", "pl_ativo"]],
  ["Crescimento", ["cresc_receita", "cresc_lucro", "cagr_receita", "cagr_lucro"]]
];
async function comparador() {
  const v = ++vez; aba("comparador"); desenhar = () => {}; document.title = "Comparador · Marcos investimentos";
  tela.innerHTML = `<section class="bloco"><div class="cab"><div><h2>Comparador</h2><p class="sub">Até 4 ações lado a lado. O ✓ marca o melhor número de cada linha.</p></div></div>
  <form class="linha" id="duelo" style="margin-bottom:14px"><input name="t" list="acoes" placeholder="ITUB4 ou Itaú" aria-label="Ação para comparar"><button class="acao">Adicionar</button><button type="button" class="leve" id="limpar">Limpar</button></form><div id="lista">${carregando("Juntando os números da bolsa…")}</div></section>`;
  let r; try { r = await bolsa(); } catch (e) { if (v === vez) $("#lista").innerHTML = `<p class="nota">Não carregou: ${esc(e.message)}. Recarregue a página em um minuto.</p>`; return; }
  if (v !== vez) return;
  const pinta = () => {
    const l = guarda.ler("duelo", []).map(t => r.por[t]).filter(Boolean);
    if (!l.length) { $("#lista").innerHTML = `<div class="vazio"><h1 style="font-size:24px">Escolha duas ou mais ações</h1><p>Compare empresas do mesmo setor. Um banco e uma mineradora têm números normais bem diferentes.</p><div class="fichas"><button class="ficha" data-duo="ITUB4,BBAS3,BBDC4,SANB11">Bancos</button><button class="ficha" data-duo="LREN3,CEAB3,RIAA3,AZZA3">Moda</button><button class="ficha" data-duo="CYRE3,CURY3,DIRR3,MRVE3">Construtoras</button><button class="ficha" data-duo="EGIE3,CPLE3,TAEE11,ISAE4">Energia</button></div></div>`; return; }
    const lin = k => {
      const s = IND[k][2], vs = l.map(a => a[k]), ok = vs.filter(x => x != null && !(["p_l", "ev_ebit", "ev_ebitda", "p_vp"].includes(k) && x <= 0));
      const m = s && ok.length > 1 ? (s > 0 ? Math.max(...ok) : Math.min(...ok)) : null;
      return `<tr><th scope="row"><span class="linha" style="gap:7px;flex-wrap:nowrap">${IND[k][0]}${ajuda(k)}</span></th>${vs.map(x => `<td class="d"><span class="${m != null && x === m ? "melhor" : ""}">${x == null ? "n/d" : IND[k][1](x)}</span></td>`).join("")}</tr>`;
    };
    const setores = new Set(l.map(a => a.setor));
    $("#lista").innerHTML = `${setores.size > 1 && l.length > 1 ? `<p class="nota" style="margin-bottom:12px">Estas empresas são de setores diferentes. Margem, dívida e P/L normais mudam de um setor para outro.</p>` : ""}<div class="grade" style="max-height:none"><table><thead><tr><th scope="col">Indicador</th>${l.map(a => `<th scope="col" class="d">${estrela(a.t)}<button data-t="${a.t}" style="color:var(--realce);font-size:16px">${a.t}</button><br><span class="sub">${esc(a.nome)}</span><br><button class="sub" data-tira="${a.t}" style="text-decoration:underline">Tirar</button></th>`).join("")}</tr></thead><tbody>
    <tr><th scope="row">Setor</th>${l.map(a => `<td class="d">${esc(a.setor)}</td>`).join("")}</tr><tr><th scope="row"><span class="linha" style="gap:7px">Sinal ${ajuda("sinal")}</span></th>${l.map(a => `<td class="d">${selo(a.sinal)}</td>`).join("")}</tr>
    ${["preco", "var12", "queda", "vm", "giro", "graham", "mgraham", "bazin", "mbazin"].map(lin).join("")}${GRUPOS_IND.map(g => `<tr><th scope="row" style="color:var(--tinta2);padding-top:18px">${g[0]}</th>${l.map(() => "<td></td>").join("")}</tr>${g[1].map(lin).join("")}`).join("")}</tbody></table></div>`;
  };
  $("#duelo").onsubmit = e => {
    e.preventDefault(); const t = acharAcao(e.target.t.value, r), d = guarda.ler("duelo", []);
    if (!t || !r.por[t]) return avisar("Não achei essa ação entre as que entregam balanço à CVM.");
    if (d.includes(t)) return avisar(`${t} já está na comparação.`);
    if (d.length >= 4) return avisar("O limite é 4. Tire uma antes.");
    guarda.gravar("duelo", [...d, t]); e.target.t.value = ""; pinta();
  };
  $("#limpar").onclick = () => { guarda.gravar("duelo", []); pinta(); };
  $("#lista").onclick = e => {
    const x = e.target.dataset;
    if (x.duo) guarda.gravar("duelo", x.duo.split(",")); else if (x.tira) guarda.gravar("duelo", guarda.ler("duelo", []).filter(t => t !== x.tira)); else return;
    pinta();
  };
  pinta();
}
// "renner", "itau" ou "ITUB4" -> código. Com nome, vale a ação mais negociada.
function acharAcao(s, r) {
  const limpa = x => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(), q = limpa(s), m = s.toUpperCase().match(/^\s*([A-Z][A-Z0-9]{3}\d{1,2})\b/);
  if (m) return m[1];
  if (q.length < 3 || !r) return null;
  const l = r.acoes.filter(a => limpa(a.nome).includes(q) || limpa(a.razao).includes(q));
  const nota = a => (limpa(a.nome) === q ? 4 : 0) + (limpa(a.nome).split(/\s+/).includes(q) ? 2 : 0) + (limpa(a.nome).startsWith(q) ? 1 : 0);
  return l.sort((a, b) => nota(b) - nota(a) || b.giro - a.giro)[0]?.t ?? null;
}

/* -------------------------------------------------- perfil do investidor */
function perfilTela() {
  const v = ++vez; aba("perfil"); desenhar = () => {}; document.title = "Meu perfil · Marcos investimentos";
  const p = plano(), op = (n, l) => `<div class="opcoes">${l.map(([x, t]) => `<label><input type="radio" name="${n}" value="${x}"${String(p[n]) === String(x) ? " checked" : ""} required>${t}</label>`).join("")}</div>`;
  tela.innerHTML = `<section class="bloco"><div class="cab"><div><h2>Meu perfil de investidor</h2><p class="sub">Fica salvo só neste aparelho. Com essas respostas, cada empresa mostra se cabe nas suas regras e quanto você poderia ganhar ou perder em reais.</p></div></div>
  <form id="perfil" style="max-width:820px">
    <fieldset class="pergunta"><legend>Quanto dinheiro você tem para ações, no total?</legend><p class="sub">Só a parte que vai para ações. Não conte a reserva nem a renda fixa.</p><input type="text" name="capital" inputmode="decimal" aria-label="Total para ações em reais" value="${br(p.capital, 0)}"></fieldset>
    <fieldset class="pergunta"><legend>Quanto pretende investir em uma empresa agora?</legend><p class="sub">É o valor usado nas contas de ganho e perda.</p><input type="text" name="aporte" inputmode="decimal" aria-label="Valor por compra em reais" value="${br(p.aporte, 0)}"></fieldset>
    <fieldset class="pergunta"><legend>Por quanto tempo esse dinheiro pode ficar parado?</legend>${op("anos", [[1, "Até 1 ano"], [3, "Uns 3 anos"], [5, "5 anos ou mais"]])}</fieldset>
    <fieldset class="pergunta"><legend>Se a ação cair, quanto você aguenta sem vender no susto?</legend><p class="sub">Quedas de 30% são comuns, até em empresas boas.</p>${op("aguenta", [[10, "Até 10%"], [20, "Até 20%"], [30, "Até 30%"], [50, "50% ou mais"]])}</fieldset>
    <fieldset class="pergunta"><legend>Você tem uma reserva para emergências, fora das ações?</legend>${op("reserva", [["sim", "Tenho"], ["nao", "Ainda não"]])}</fieldset>
    <fieldset class="pergunta"><legend>O que você procura?</legend>${op("busca", [["crescer", "Valorização"], ["renda", "Dividendos"], ["os dois", "Os dois"]])}</fieldset>
    <fieldset class="pergunta"><legend>Aceita empresa que dá prejuízo em alguns anos?</legend>${op("irregular", [["nao", "Não"], ["sim", "Aceito o risco"]])}</fieldset>
    <fieldset class="pergunta"><legend>Qual o máximo do seu dinheiro em uma empresa só?</legend><p class="sub">Com 20%, uma empresa que quebra leva no máximo um quinto do total.</p>${op("max", [[5, "5%"], [10, "10%"], [20, "20%"], [30, "30%"]])}</fieldset>
    <button class="acao">Salvar meu perfil</button></form></section>`;
  if (!$("[name=max]:checked")) $("[name=max][value='20']").checked = true;
  $("#perfil").onsubmit = e => {
    e.preventDefault(); const f = new FormData(e.target), capital = numero(f.get("capital")), aporte = numero(f.get("aporte"));
    if (!(capital > 0 && capital <= 1e9) || !(aporte > 0)) return avisar("Preencha os dois valores em reais, maiores que zero.");
    if (aporte > capital) return avisar("O valor por compra não pode passar do total para ações.");
    const anos = +f.get("anos");
    guarda.gravar("plano", { ...plano(), capital, aporte, anos, aguenta: +f.get("aguenta"), reserva: f.get("reserva"), busca: f.get("busca"), irregular: f.get("irregular"), max: +f.get("max"), prazo: anos >= 3 ? "longo" : "curto", feito: true });
    avisar("Perfil salvo. Abra uma empresa para ver se ela cabe nas suas regras.");
    const volta = guarda.ler("volta", null); guarda.gravar("volta", null); ir(volta || "");
  };
}

// Compara a empresa com as respostas do perfil. São as regras da própria pessoa, não uma recomendação.
function regras(d, c, lg, m) {
  const p = plano(), h = { 1: "12", 3: "36", 5: "60" }[p.anos] || "60", a = d.analista?.f ? d.analista : null, est = d.historico?.estudo;
  if (!guarda.ler("plano", {}).feito) return { falta: true };
  const z = lg.grupo && est ? est.grupos[lg.grupo]?.[h]?.tudo : null, z1 = d.historico?.propria?.[h], L = [];
  const n = v => v == null ? "n/d" : br(v, 0) + "%", anos = p.anos === 1 ? "1 ano" : `${p.anos} anos`;
  L.push(p.reserva === "sim" ? [true, "Você tem reserva para emergências."] : [false, "Você ainda não tem reserva. Sem ela, um imprevisto pode obrigar a vender na baixa."]);
  L.push(p.anos >= 5 ? [true, "Seu prazo é de 5 anos ou mais, o que mais favoreceu quem comprou no estudo."] : p.anos === 3 ? [null, "Seu prazo é de uns 3 anos. É menos que os 5 anos em que a regra foi melhor."] : [false, "Seu prazo é curto demais para ações. Em 1 ano o resultado é quase cara ou coroa."]);
  if (lg.grupo) {
    const firme = lg.grupo === "oportunidade" || lg.grupo === "sem_desconto";
    L.push(firme ? [true, "A empresa tem lucro firme ao longo dos anos."] : p.irregular === "sim" ? [null, "A empresa não tem lucro firme. Você disse que aceita esse risco."] : [false, "A empresa não tem lucro firme, e você prefere evitar isso."]);
    L.push(lg.grupo === "oportunidade" ? [true, "Está em queda forte e barata para o próprio histórico."] : lg.grupo === "arriscada" ? [false, "Caiu muito sem lucro firme. Foi o grupo que mais perdeu no estudo."] : [null, lg.zona ? `Sem o desconto da regra. Entraria nela perto de ${rs(lg.zona)}.` : "Sem o desconto da regra do site."]);
  } else L.push([null, "Faltam dados para dizer se a empresa é consolidada."]);
  if (z) L.push(-z.perda <= p.aguenta ? [true, `Quando deu errado em ${anos}, a perda típica foi de ${n(-z.perda)}. Você aguenta até ${p.aguenta}%.`] : [false, `Quando deu errado em ${anos}, a perda típica foi de ${n(-z.perda)}. Você disse que aguenta até ${p.aguenta}%.`]);
  const cart = guarda.ler("carteira", []), tenho = cart.filter(x => x.t === c.ticker).reduce((s, x) => s + x.q * c.preco, 0), peso = 100 * (tenho + p.aporte) / p.capital;
  L.push(peso <= p.max + .01 ? [true, `Com ${curtoRs(p.aporte)}, a empresa ficaria com ${pct(peso)} do seu dinheiro. Seu limite é ${p.max}%.`] : [false, `Com ${curtoRs(p.aporte)}, a empresa ficaria com ${pct(peso)} do seu dinheiro. Seu limite é ${p.max}%.`]);
  const meu = m?.por?.[c.ticker];
  if (meu && cart.length) {
    const noSetor = cart.filter(x => x.t !== c.ticker && m.por[x.t]?.setor === meu.setor).reduce((s, x) => s + x.q * m.por[x.t].preco, 0), ps = 100 * (noSetor + tenho + p.aporte) / p.capital;
    if (noSetor) L.push(ps <= 40 ? [true, `O setor de ${meu.setor.toLowerCase()} ficaria com ${pct(ps)} do seu dinheiro.`] : [null, `O setor de ${meu.setor.toLowerCase()} ficaria com ${pct(ps)} do seu dinheiro. É bastante para um setor só.`]);
  }
  if (p.busca === "renda") { const dm = a?.ind?.dps5 ? 100 * a.ind.dps5 / c.preco : c.tec.dy; L.push(dm >= 6 ? [true, `Pagou em média ${pct(dm)} ao ano em dividendos, sobre o preço de hoje.`] : [null, `Você busca dividendos, e ela pagou em média ${pct(dm)} ao ano sobre o preço de hoje.`]); }
  if (p.aporte > c.tec.giro * .02) L.push([false, `Seu valor é grande perto do que a ação negocia por dia (${grana(c.tec.giro)}). Pode ser difícil vender.`]);
  if (/recupera|fal[êe]ncia|liquida/i.test(d.perfil?.situacao || "")) L.push([false, `A CVM informa: ${d.perfil.situacao.toLowerCase()}. Nesse caso o acionista pode perder quase tudo.`]);
  lg.contra.forEach(x => L.push([null, x]));
  const nao = L.filter(x => x[0] === false).length, talvez = L.filter(x => x[0] === null).length;
  const cor_ = nao ? "vermelho" : talvez ? "amarelo" : "verde";
  return { p, L, z, z1, h, anos, cor: cor_, titulo: nao ? "Não passa nas suas regras" : talvez ? "Passa com ressalvas" : "Passa nas suas regras", porque: nao ? `${nao} ${nao === 1 ? "ponto vai" : "pontos vão"} contra o que você respondeu no perfil.` : talvez ? `Nada vai contra o seu perfil, mas ${talvez === 1 ? "há 1 ponto" : `há ${talvez} pontos`} para pesar.` : "Tudo combina com o que você respondeu no perfil." };
}
function blocoRegras(c, g, h) {
  if (g.falta) return `<section class="bloco"><div class="cab">${titulo("perfil", "Cabe no seu plano?", "Responda 8 perguntas rápidas. Depois, cada empresa mostra se passa nas suas regras e quanto você poderia ganhar ou perder.")}<button class="acao" id="ir-perfil">Preencher meu perfil</button></div></section>`;
  const { p, z, z1 } = g, A = p.aporte, din = v => v == null ? "n/d" : (v > 0 ? "+" : "") + rs(Math.round(A * v / 100)).replace(",00", ""), sel = h?.selic, liquido = { 1: .825, 3: .85, 5: .85 }[p.anos] || .85;
  const rf = sel ? ((1 + sel / 100) ** p.anos - 1) * 100 * liquido : null;
  const lin = (n, x) => `<tr><td style="min-width:190px">${n}</td><td class="d">${br(x.subiu, 0)} em cada 100</td><td class="d sobe">${x.ganho == null ? "n/d" : `${din(x.ganho)} <span class="sub">(+${br(x.ganho, 0)}%)</span>`}</td><td class="d desce">${x.perda == null ? "nunca caiu" : `${din(x.perda)} <span class="sub">(${br(x.perda, 0)}%)</span>`}</td><td class="d">${din(x.p50 ?? x.mediana)}</td></tr>`;
  return `<section class="sinal ${g.cor}"><div class="farol" aria-hidden="true"><i></i><i></i><i></i></div>
    <div><p class="prazo">Cabe no seu plano?</p><h1 class="menor">${g.titulo}</h1><p>${g.porque}</p><p class="sub" style="margin-top:10px">Esta conferência usa só as suas respostas e os números do passado. Quem decide é você.</p><button class="leve" id="ir-perfil" style="margin-top:12px">Mudar meu perfil</button></div>
    <ul class="gatilhos">${g.L.map(x => `<li>${x[0] === null ? '<span class="ic" aria-label="atenção" style="color:var(--atencao)">!</span>' : icone(x[0])}<span>${esc(x[1])}</span></li>`).join("")}</ul></section>
  ${z || z1 ? `<section class="bloco" style="margin-top:18px"><h2>Quanto ${rs(A).replace(",00", "")} poderiam ganhar ou perder em ${g.anos}</h2><p class="sub" style="margin-bottom:10px">Números do que já aconteceu, com dividendos. O futuro pode ser diferente.</p>
    <div class="rolagem"><table><tr><th>De onde vem o número</th><th class="d">Terminou no lucro</th><th class="d">Quando subiu, ganho típico</th><th class="d">Quando caiu, perda típica</th><th class="d">Resultado do meio</th></tr>
    ${z ? lin(`<b>Empresas nesta situação</b><br><span class="sub">${esc(NOME_GRUPO_CURTO(z))}</span>`, z) : ""}${z1 ? lin(`<b>Só ${esc(c.ticker)}</b><br><span class="sub">Quem comprou em qualquer mês desde ${h.serie[0][0].slice(0, 4)}</span>`, z1) : ""}
    ${rf ? `<tr><td><b>Renda fixa</b><br><span class="sub">A ${br(sel, 2)}% ao ano, já sem imposto</span></td><td class="d">100 em cada 100</td><td class="d sobe">${din(rf)} <span class="sub">(+${br(rf, 0)}%)</span></td><td class="d">não se aplica</td><td class="d">${din(rf)}</td></tr>` : ""}</table></div>
    <p class="sub" style="margin-top:10px">“Típico” é o valor do meio: metade dos casos foi melhor e metade foi pior.${z ? ` Em 1 de cada 10 casos do estudo, a perda foi de ${br(-z.p10, 0)}% ou mais.` : ""}</p></section>` : ""}`;
}
const NOME_GRUPO_CURTO = z => `Estudo com ${z.empresas} empresas desde 2013`;
