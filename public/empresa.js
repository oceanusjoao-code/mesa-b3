"use strict";
/* Página da empresa: junta o que os agentes trouxeram numa tela só. */
const ICO = {
  empresa: "M4 21V5l8-2v18M12 9h8v12M3 21h18M8 8v0M8 12v0M8 16v0M16 13v0M16 17v0", sinais: "M9 3h6a2 2 0 012 2v14a2 2 0 01-2 2H9a2 2 0 01-2-2V5a2 2 0 012-2zM12 7.5v0M12 12v0M12 16.500v0",
  perfil: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.500-7 8-7s8 3 8 7", preco: "M3 17l6-6 4 4 8-9M15 6h6v6", justo: "M12 3v18M7 21h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z",
  indic: "M4 20V11M10 20V4M16 20v-7M22 20H2", lista: "M4 6l2 2 3-3M4 13l2 2 3-3M4 20l2 2 3-3M13 7h8M13 14h8M13 21h8", divid: "M12 3v18M16.500 7.500C16 6 14.300 5.300 12 5.300c-2.500 0-4.500 1-4.500 3.200 0 4.600 9.300 2.300 9.300 6.900 0 2.200-2.200 3.300-4.800 3.300s-4.500-1-5-2.800",
  setor: "M3 21V10l6-4v4l6-4v4l6-4v15zM8 21v-4M13 21v-4", donos: "M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM2 20c0-3.500 3-6 7-6s7 2.500 7 6M16 4.500a3.500 3.500 0 010 6.300M18 14.500c2.500.8 4 2.800 4 5.500", jornal: "M4 5h13v14a2 2 0 002 2H6a2 2 0 01-2-2zM17 9h3v10a2 2 0 01-2 2M8 9h5M8 13h5M8 17h3", boleta: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"
};
const titulo = (ico, t, sub = "") => `<div class="titulo"><span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICO[ico]}"/></svg></span><div><h2>${t}</h2>${sub ? `<p class="sub">${sub}</p>` : ""}</div></div>`;
const quadro = (ico, t, sub, corpo, lado = "") => `<section class="bloco"><div class="cab">${titulo(ico, t, sub)}${lado}</div>${corpo}</section>`;
const sec = (id, corpo) => `<div class="sec" id="s-${id}">${corpo}</div>`;
const curtoRs = v => rs(v).replace(/,00$/, "");

// Quanto a ação rendeu desde um dia, reaplicando os dividendos.
function rendeu(c, dias) {
  const alvo = new Date(new Date(c.serie.at(-1)[0]) - dias * 864e5).toISOString().slice(0, 10), i = c.serie.findIndex(x => x[0] >= alvo);
  if (i < 0 || (new Date(c.serie[i][0]) - new Date(alvo)) / 864e5 > 12) return null;
  let q = 1; const s = c.serie;
  c.dividendos.forEach(([d, v]) => { if (d < s[i][0]) return; const p = s.find(x => x[0] > d); if (p) q *= 1 + v / p[1]; });
  return 100 * (q * c.preco / s[i][1] - 1);
}

function blocoEmpresa(c, d) {
  const p = d.perfil;
  if (!p?.nome) return quadro("empresa", "O que é esta empresa", "", falhou(p, () => ""));
  const rec = /recupera|fal[êe]ncia|liquida/i.test(p.situacao || "");
  const seg = { NM: "Novo Mercado, o nível mais exigente", N2: "Nível 2", N1: "Nível 1", MA: "Bovespa Mais", MB: "Bovespa Mais" }[p.segmento] || (p.segmento ? "Tradicional" : null);
  const F = [["Setor", p.setor], ["Fundada em", p.fundacao], ["Controle", p.controle?.replace(/ Holding/, "")], ["Regras de governança na B3", seg], ["Valor de mercado", d.analista?.vm ? grana(d.analista.vm) : null], ["Nome oficial", p.razao], ["Nome anterior", p.antes && p.antes.toLowerCase() !== p.razao.toLowerCase() ? p.antes : null], ["Códigos na bolsa", p.codigos.join(", ")]].filter(x => x[1]);
  return quadro("empresa", `O que é a ${esc(p.nome)}`, esc(p.setor), `
    ${rec ? `<p class="nota" style="margin-bottom:14px"><b>Cuidado:</b> a CVM informa “${esc(p.situacao.toLowerCase())}”. Nesse tipo de situação o acionista pode perder quase tudo.</p>` : ""}
    ${p.resumo ? `<p class="resumo">${esc(p.resumo)}</p>` : p.descricao ? `<p class="resumo">${esc(p.descricao)}</p><p class="sub">Descrição que a própria empresa entregou à CVM.</p>` : '<p class="sub">A empresa não entregou uma descrição à CVM.</p>'}
    ${p.cuidado ? `<p style="margin-top:12px;max-width:72ch"><b>O que mais mexe com o resultado:</b> ${esc(p.cuidado)}</p>` : ""}
    <dl class="fatos">${F.map(x => `<div><dt>${x[0]}</dt><dd>${esc(x[1])}</dd></div>`).join("")}${p.site ? `<div><dt>Site</dt><dd><a href="${url(p.site)}" target="_blank" rel="noopener noreferrer">${esc(p.site.replace(/^https:\/\/(www\.)?|\/$/g, ""))}</a></dd></div>` : ""}</dl>`);
}

function blocoJusto(c, a) {
  const i = a.ind, dif = v => 100 * (v / c.preco - 1);
  const um = (n, k, v, conta, nao) => `<div class="boleta" style="border-style:solid;border-width:1px;border-color:var(--linha)"><div class="tt">${n}${ajuda(k)}</div>${v ? `<b class="num" style="font-size:28px">${rs(v)}</b> <span class="${cor(dif(v))}"><b>${pct(dif(v), 1)}</b> sobre o preço de hoje</span><p class="sub" style="margin-top:8px">${conta}</p>` : `<p>${nao}</p>`}</div>`;
  const alto = i.graham && a.f.cresc_lucro > 80;
  return quadro("justo", "Preço justo por duas contas clássicas", `Preço de hoje: ${rs(c.preco)}`, `<div class="dupla">
    ${um("Benjamin Graham", "graham", i.graham, `Raiz de 22,5 × ${rs(i.lpa)} de lucro por ação × ${rs(i.vpa)} de patrimônio por ação.`, "Não dá para calcular: a conta pede lucro e patrimônio positivos.")}
    ${um("Décio Bazin", "bazin", i.bazin, `Média de ${rs(i.dps5)} por ação ao ano em dividendos, dividida por 6%. Acima desse preço, o dividendo médio fica abaixo de 6%.`, "Não dá para calcular: faltam 5 anos de bolsa ou não houve dividendos.")}</div>
    <p class="sub" style="margin-top:12px">${alto ? "O lucro subiu muito no último ano. Se não se repetir, o preço de Graham fica alto demais. " : ""}São contas simples, boas para comparar. Não dizem para onde o preço vai.</p>`);
}

function blocoIndicadores(a) {
  return quadro("indic", "Indicadores", `Resultados de 12 meses até ${dia(a.f.fim)}. Toque no ? para entender cada um.`, GRUPOS_IND.map(([g, ks]) => {
    const v = ks.filter(k => (k === "pl_tipico" ? a.pl_tipico : a.ind[k]) != null); if (!v.length) return "";
    return `<div class="grupoind"><h3>${g}</h3><div>${v.map(k => `<div class="ind"><span>${IND[k][0]}${ajuda(k)}</span><b class="num">${IND[k][1](k === "pl_tipico" ? a.pl_tipico : a.ind[k])}</b></div>`).join("")}</div></div>`;
  }).join("") + (a.financeira ? '<p class="sub" style="margin-top:14px">Banco e seguradora não têm margem, EBITDA nem dívida comparáveis aos de outras empresas. Por isso esses números não aparecem.</p>' : ""));
}

function blocoLista(c, a, h) {
  const f = a.f, i = a.ind, ok = (v, t) => v == null ? null : t(v), cons = h?.serie ? h.positivos / h.anos : null;
  const L = [
    ["Lucro em 90% dos últimos anos", ok(cons, v => v >= .9), h?.serie ? `${h.positivos} de ${h.anos}` : "n/d"],
    ["Lucro nos últimos 12 meses", ok(f.lucro, v => v > 0), grana(f.lucro)],
    ["ROE acima de 10%", ok(i.roe, v => v > 10), pct(i.roe)],
    ...(a.financeira ? [] : [["Dívida menor que o patrimônio", ok(i.div_pl, v => v < 1), n2(i.div_pl)], ["Paga as contas do ano com folga", ok(i.liq_corrente, v => v > 1), n2(i.liq_corrente)]]),
    ["Receita cresceu nos últimos 5 anos", ok(i.cagr_receita, v => v > 0), i.cagr_receita == null ? "n/d" : pct(i.cagr_receita, 1) + " ao ano"],
    ["Lucro cresceu nos últimos 5 anos", ok(i.cagr_lucro, v => v > 0), i.cagr_lucro == null ? "n/d" : pct(i.cagr_lucro, 1) + " ao ano"],
    ["Pagou dividendos com parte do lucro", i.dps > 0 ? ok(i.payout, v => v <= 100) : false, i.dps > 0 ? `${pct(i.payout)} do lucro` : "não pagou"],
    ["Mais de 5 anos na bolsa", h?.serie ? h.serie.length >= 60 : null, h?.serie ? `desde ${h.serie[0][0].slice(0, 4)}${h.serie.length >= 190 ? " ou antes" : ""}` : "n/d"],
    ["Negocia mais de R$ 2 milhões por dia", c.tec.giro > 2e6, grana(c.tec.giro)]
  ], s = L.filter(x => x[1]).length;
  return quadro("lista", "Lista de conferência para longo prazo", `${s} de ${L.length} pontos atendidos`, `<div class="medidor" style="margin-bottom:14px"><i style="width:${100 * s / L.length}%"></i></div><ul class="gatilhos" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:11px 24px">${L.map(x => `<li>${icone(x[1])}<span>${x[0]} <span class="sub num">${esc(x[2])}</span></span></li>`).join("")}</ul>`);
}

function blocoDividendos(c, d) {
  const P = d.perfil?.proventos, i = d.analista?.ind;
  const v = P?.length ? P : c.dividendos.map(x => [x[0], x[1], "Dividendo", null]);
  if (!v.length) return quadro("divid", "Dividendos", "", '<p class="sub">Nenhum pagamento nos últimos 5 anos.</p>');
  const hoje = new Date().toISOString().slice(0, 10), nome = s => /JRS|JURO/i.test(s) ? "Juros sobre capital" : /REND/i.test(s) ? "Rendimento" : /REST/i.test(s) ? "Devolução de capital" : "Dividendo";
  const prox = v.filter(x => x[3] && x[3] >= hoje).sort((a, b) => a[3].localeCompare(b[3]));
  return quadro("divid", "Dividendos", "Por ação, já ajustados por desdobramentos", `<div class="numeros"><div><span>Em 12 meses</span><b>${pct(c.tec.dy)}</b></div><div><span>Por ação em 12 meses</span><b>${rs(c.tec.dy * c.preco / 100)}</b></div>${i?.dps5 ? `<div><span>Média de 5 anos, no preço de hoje</span><b>${pct(100 * i.dps5 / c.preco)}</b></div>` : ""}${i?.payout ? `<div><span>Parte do lucro paga</span><b>${pct(i.payout)}</b></div>` : ""}</div>
    ${prox.length ? `<p class="nota" style="margin-top:14px"><b>A receber:</b> ${prox.slice(0, 3).map(x => `${rs(x[1]).replace(/,(\d\d)$/, ",$1")} em ${dia(x[3])}, para quem tinha a ação em ${dia(x[0])}`).join("; ")}.</p>` : ""}
    <div class="dupla" style="margin-top:16px"><div><h3>Pago por ano</h3><div id="g-div"></div><p class="sub">Pela data em que era preciso ter a ação. O ano de ${hoje.slice(0, 4)} vai até hoje.</p></div>
    <div><h3>Últimos pagamentos</h3><div class="rolagem"><table><tr><th>Tipo</th><th class="d">Ter a ação até</th><th class="d">Pagamento</th><th class="d">Valor</th></tr>${[...v].reverse().slice(0, 8).map(x => `<tr><td>${nome(x[2])}</td><td class="d">${dia(x[0])}</td><td class="d">${x[3] ? dia(x[3]) : "n/d"}</td><td class="d">R$ ${br(x[1], 4)}</td></tr>`).join("")}</table></div></div></div>
    <p class="sub" style="margin-top:8px">Sobre juros sobre capital há imposto na fonte, então o valor que cai na conta é menor.</p>`);
}

function blocoPares(c, m) {
  const eu = m?.por?.[c.ticker]; if (!eu) return "";
  const l = unicas(m.acoes.filter(a => a.setor === eu.setor && a.giro > 1e5 && a.razao !== eu.razao)).sort((a, b) => b.vm - a.vm).slice(0, 6);
  if (!l.length) return "";
  const K = ["p_l", "p_vp", "roe", "dy", "mg_liq", "div_ebitda", "vm"];
  return quadro("setor", `Outras empresas de ${esc(eu.setor.toLowerCase())}`, "As maiores do mesmo setor", `<div class="rolagem"><table><tr><th>Ação</th>${K.map(k => `<th class="d">${{ dy: "Dividendos", vm: "Valor", mg_liq: "Margem" }[k] || IND[k][0]}</th>`).join("")}<th>Sinal</th></tr>${[eu, ...l].map((a, i) => `<tr${i ? "" : ' style="background:var(--papel2)"'}><td style="min-width:180px">${estrela(a.t)}${i ? `<button class="leve" data-t="${a.t}">${a.t}</button>` : `<b>${a.t}</b>`} ${esc(a.nome)}</td>${K.map(k => `<td class="d">${a[k] == null ? "n/d" : IND[k][1](a[k])}</td>`).join("")}<td style="white-space:nowrap">${selo(a.sinal)}</td></tr>`).join("")}</table></div>`, `<button class="leve" id="duelar">Comparar lado a lado</button>`);
}

function blocoDonos(d) {
  const s = d.perfil?.socios; if (!s?.length) return "";
  const l = s.map(([n, p]) => [/^outros$/i.test(n) ? "Demais acionistas, na bolsa" : /tesouraria/i.test(n) ? "A própria empresa" : n.replace(/\s*\([^)]*(item|gestor)[^)]*\)/i, ""), p]).sort((a, b) => b[1] - a[1]), M = l[0][1];
  return quadro("donos", "Quem são os donos", "Parte do total de ações, informada à CVM", `<ul class="lista">${l.map(([n, p]) => `<li><div style="display:flex;justify-content:space-between;gap:14px"><span>${esc(n)}</span><b class="num">${pct(p)}</b></div><div class="medidor" style="margin-top:5px"><i style="width:${100 * p / M}%"></i></div></li>`).join("")}</ul>`);
}

function resultado(c, d, x, k, lg, rg, m) {
  const a = d.analista, f = a.f, t = c.tec, bruta = c.anterior ? 100 * (c.preco / c.anterior - 1) : null, var1 = m?.por?.[c.ticker]?.dia ?? bruta, exdiv = bruta != null && var1 - bruta > .2, h = d.historico?.serie ? d.historico : null;
  const nome = d.perfil?.nome || c.nome, P = [[30, "1 mês"], [91, "3 meses"], [365, "1 ano"], [730, "2 anos"], [1824, "5 anos"]];
  const IDX = [["empresa", "A empresa"], ["sinais", "Sinais"], ["regras", "Meu plano"], ["preco", "Preço"], f && ["indic", "Indicadores"], ["divid", "Dividendos"], h && ["hist", "Quedas passadas"], f && ["result", "Resultados"], ["setor", "Setor e donos"], ["boleta", "Boleta"], ["not", "Notícias"]].filter(Boolean);
  const par = (n, v, k, c = "") => `<div><dt>${n}${k ? ajuda(k) : ""}</dt><dd class="${c}">${v}</dd></div>`;
  const luz = (s, q, n, tx) => `<li><button data-s="${s}"><i class="ponto ${q}"></i>${n}<small>${esc(tx)}</small></button></li>`;
  mostraLado(`<div class="identidade" style="display:grid;gap:13px"><div class="migalha"><button data-ir="">Mercado</button><span>/</span>${c.setor ? `<button data-setor="${esc(c.setor)}">${esc(c.setor)}</button><span>/</span>` : ""}<span>${esc(c.ticker)}</span></div>
    <div class="emp"><span class="tijolo" aria-hidden="true">${esc(c.ticker.slice(0, 4))}</span><div><h1>${esc(nome)}</h1><p class="sub"><b>${esc(c.ticker)}</b>, ${esc(c.quando)}</p></div></div>
    <div class="acoes"><button class="leve" id="fav" data-fav="${esc(c.ticker)}" aria-pressed="${favs().includes(c.ticker)}">${favs().includes(c.ticker) ? "★ Favorita" : "☆ Favoritar"}</button><button class="leve" id="comparar">Comparar</button><button class="leve" id="alertar">Criar alerta</button></div></div>
  <section class="dado"><h2>Preço <span class="etiq">No dia</span></h2><div class="valor"><b>${rs(c.preco)}</b>${var1 == null ? "" : `<span class="${cor(var1)}">${var1 > 0 ? "↑" : var1 < 0 ? "↓" : ""} ${br(Math.abs(var1), 1)}%</span>`}</div><dl class="pares">${par("Dia anterior", rs(c.anterior))}${par("Em 12 meses", pct(t.var12, 1), "var12", cor(t.var12))}</dl>${exdiv ? `<p class="sub" style="margin-top:9px">A variação do dia já desconta o dividendo que saiu do preço.</p>` : ""}</section>
  <section class="dado"><h2>Sinais <span class="etiq">Resumo</span></h2><ul class="resumosinal">${luz("sinais", lg.cor, "Longo prazo", lg.titulo)}${luz("sinais", x.cor, "Curto prazo", x.titulo)}${luz("regras", rg.falta ? "" : rg.cor, "Seu plano", rg.falta ? "Preencha o seu perfil" : rg.titulo)}</ul></section>
  <section class="dado"><h2>Principais números</h2><dl class="pares">${par("P/L", f && prej(f) ? "prejuízo" : n1(a.p_l), "p_l")}${a.pl_tipico ? par("P/L de costume", n1(a.pl_tipico)) : ""}${par("P/VP", n2(a.p_vp), "p_vp")}${par("Dividendos", pct(t.dy), "dy")}</dl></section>`);
  const R = $("#resultado");
  R.innerHTML = `<div class="indice" role="navigation" aria-label="Partes da página">${IDX.map(i => `<button data-s="${i[0]}">${i[1]}</button>`).join("")}</div>
  ${sec("empresa", blocoEmpresa(c, d))}
  ${sec("sinais", `<div style="display:grid;gap:18px"><section class="sinal ${lg.cor}"><div class="farol" aria-hidden="true"><i></i><i></i><i></i></div>
    <div><p class="prazo">Longo prazo, 5 anos ou mais</p><h1>${lg.titulo}</h1><p>${esc(lg.porque)}</p>${pista(lg.h)}${lg.cor === "verde" ? `<p style="margin-top:10px"><b>Precisa de paciência:</b> em 1 ano, foi pouco melhor que cara ou coroa. Subiu em ${d.historico.estudo.grupos.oportunidade["12"].tudo.subiu}% das vezes.</p>` : ""}</div>
    <div>${lg.g.length ? `<h2>As 3 condições do estudo</h2><ul class="gatilhos">${lg.g.map(g => `<li>${icone(g[0])}<span>${esc(g[1])}</span></li>`).join("")}</ul>` : ""}${lg.contra.length ? `<h2 style="margin-top:16px">Pontos contra</h2><ul class="gatilhos">${lg.contra.map(g => `<li><span class="ic" aria-hidden="true">⚠</span><span>${esc(g)}</span></li>`).join("")}</ul>` : ""}</div></section>
  <section class="sinal ${x.cor}"><div class="farol" aria-hidden="true"><i></i><i></i><i></i></div>
    <div><p class="prazo">Curto prazo, a favor da alta</p><h1 class="menor">${x.titulo}</h1><p>${esc(x.porque)}</p></div>
    <div>${x.g.length ? `<h2>${x.cor === "verde" ? "O que sustenta o sinal" : "O que falta para melhorar"}</h2><ul class="gatilhos">${x.g.sort((p, q) => (p[0] === true) - (q[0] === true)).slice(0, 4).map(g => `<li>${icone(g[0])}<span>${esc(g[1])}</span></li>`).join("")}</ul>` : ""}</div></section>
  ${a.avisos?.length ? `<p class="nota"><b>Atenção:</b> ${esc(a.avisos.join("; "))}.</p>` : ""}</div>`)}
  ${sec("regras", blocoRegras(c, rg, h))}
  ${sec("preco", `<section class="bloco"><div class="cab">${titulo("preco", "Preço e níveis que importam", "Fechamento diário, ajustado por desdobramentos")}<div class="seg" id="faixa">${[["1 mês", 22], ["6 meses", 126], ["1 ano", 252], ["5 anos", 1300]].map(([n, q]) => `<button data-d="${q}" aria-pressed="${q === 252}">${n}</button>`).join("")}</div></div>
    <div class="legenda"><span><i style="background:var(--s1)"></i>Preço</span><span><i style="background:repeating-linear-gradient(90deg,var(--s2) 0 5px,transparent 5px 8px)"></i>Média de 200 dias</span></div><div id="g-preco"></div>
    <form class="linha" id="setivesse" style="justify-content:center;margin:16px 0 4px"><span>Se você tivesse investido</span><input name="v" inputmode="decimal" aria-label="Valor em reais" value="${curtoRs(plano().aporte)}" style="width:130px"><span>há</span><select name="q" aria-label="Tempo">${P.slice(1).map(q => `<option value="${q[0]}"${q[0] === 365 ? " selected" : ""}>${q[1]}</option>`).join("")}</select><span>hoje teria <b id="teria"></b></span></form><p class="sub" style="text-align:center">Reaplicando os dividendos, sem impostos nem taxas.</p>
    <h3 style="margin-top:20px">Rentabilidade com dividendos</h3><div class="rolagem"><table><tr><th></th>${P.map(q => `<th class="d">${q[1]}</th>`).join("")}<th class="d">10 anos</th></tr><tr><td><b>${esc(c.ticker)}</b></td>${P.map(q => { const r = rendeu(c, q[0]); return `<td class="d ${cor(r)}">${pct(r, 1)}</td>`; }).join("")}<td class="d ${cor(h?.retornos?.[120]?.acao)}">${pct(h?.retornos?.[120]?.acao, 1)}</td></tr>${h?.retornos ? [["Ibovespa", "ibov"], ["Inflação (IPCA)", "ipca"]].map(([n, q]) => `<tr><td>${n}</td><td class="d sub">n/d</td><td class="d sub">n/d</td>${[12, 24, 60, 120].map(z => `<td class="d">${pct(h.retornos[z]?.[q], 1)}</td>`).join("")}</tr>`).join("") : ""}</table></div>${h?.retornos ? '<p class="sub" style="margin-top:6px">Ibovespa e inflação usam meses fechados, então podem variar alguns dias.</p>' : ""}
    <div class="numeros" style="margin-top:18px"><div><span>Mínima do ano</span><b>${rs(t.min52)}</b></div><div><span>Máxima do ano</span><b>${rs(t.max52)}</b></div><div><span>Oscilação anual</span><b>${pct(t.vol)}</b></div><div><span>Pior queda em ${br(t.anos, 0)} anos</span><b>${pct(t.queda)}</b></div><div><span>Negociado por dia</span><b>${grana(t.giro)}</b></div></div>
    <details><summary>Ver preços em tabela</summary><div class="rolagem"><table><tr><th>Fim do mês</th><th class="d">Preço</th></tr>${c.serie.filter((s, i, l) => i === l.length - 1 || l[i + 1][0].slice(0, 7) !== s[0].slice(0, 7)).slice(-13).reverse().map(s => `<tr><td>${dia(s[0])}</td><td class="d">${rs(s[1])}</td></tr>`).join("")}</table></div></details></section>`)}
  ${f ? sec("indic", `<div style="display:grid;gap:18px">${blocoJusto(c, a)}${blocoIndicadores(a)}${blocoLista(c, a, d.historico)}</div>`) : sec("indic", quadro("indic", "Balanço", "CVM", falhou(a, () => "")))}
  ${sec("divid", blocoDividendos(c, d))}
  ${sec("hist", `<div style="display:grid;gap:18px">${blocoHistorico(c, d, lg)}</div>`)}
  ${f ? sec("result", `<div style="display:grid;gap:18px">${a.receitas?.length ? quadro("indic", "Receita e lucro de cada ano", "Balanços anuais entregues à CVM", `<div class="dupla"><div><h3>Receita</h3><div id="g-ra"></div></div><div><h3>Lucro</h3><div id="g-la"></div></div></div>`) : ""}
  <div class="dupla">${bloco("Receita por trimestre", `12 meses: ${grana(f.receita)}, ${pct(f.cresc_receita, 1)}`, '<div id="g-rec"></div>')}${bloco("Lucro por trimestre", `12 meses: ${grana(f.lucro)}, ${pct(f.cresc_lucro, 1)}`, '<div id="g-luc"></div>')}</div>
  <section class="bloco"><div class="cab">${titulo("sinais", "Os quatro lados da análise", "Empresa, preço, tendência e contexto")}</div><div class="pilares">${x.pil.map(p => `<div class="pilar"><h3><span>${p.nome}</span><span class="num">${p.de ? p.sim + " de " + p.de : "n/d"}</span></h3><div class="medidor"><i style="width:${p.de ? 100 * p.sim / p.de : 0}%"></i></div><ul>${p.itens.map(i => `<li>${icone(i[1])}<span>${i[0]}<br><span class="sub num">${esc(i[2])}</span></span></li>`).join("")}</ul></div>`).join("")}</div>
    <details><summary>Como o sinal de curto prazo é decidido</summary><p style="max-width:75ch;margin-top:8px"><b>Verde</b> exige tudo isto: pelo menos 75% dos pontos da empresa, preço acima da média de 200 dias, P/L abaixo do típico, IFR abaixo de 70, mais de R$ 1 milhão negociado por dia e nenhum balanço em 10 dias. <b>Vermelho</b>: prejuízo, menos de metade dos pontos da empresa, ou preço abaixo da média de 200 dias e caro ao mesmo tempo. O resto é <b>amarelo</b>. Diretores e fundos aparecem como contexto e não mudam a cor. Esta regra de curto prazo não foi testada no passado.</p></details></section></div>`) : ""}
  ${sec("setor", `<div style="display:grid;gap:18px">${blocoPares(c, m)}
  <div class="dupla">${bloco("Contra o setor", d.comparador.grupo ? esc(`Comparada com ${d.comparador.empresas} empresas, ${d.comparador.grupo}`) : "Comparação", falhou(d.comparador, () => `<div class="legenda"><span><i class="q" style="background:var(--s1)"></i>${esc(c.ticker)}</span><span><i class="q" style="background:var(--apagado)"></i>Empresa do meio do grupo</span></div>${comparacao(d.comparador.linhas)}`))}
  ${blocoDonos(d) || bloco("Quem são os donos", "", '<p class="sub">Sem dados confiáveis na CVM.</p>')}</div>
  <div class="dupla">${bloco("Diretores, conselheiros e controladores", "Compras menos vendas na bolsa, por mês", falhou(d.insiders, () => d.insiders.meses.length ? `<div id="g-ins"></div><p class="sub" style="margin-top:8px">Em 6 meses: compraram ${grana(d.insiders.compras)} e venderam ${grana(d.insiders.vendas)}. A própria empresa recomprou ${grana(d.insiders.recompra)} em 12 meses. Vender pode ter motivo pessoal, como partilha ou imposto.</p>` : '<p class="sub">Nada informado nos últimos 12 meses.</p>'))}
  ${bloco("Fundos com a ação", d.fundos.mes ? `Posição de ${mesAno(d.fundos.mes.slice(0, 4) + "-" + d.fundos.mes.slice(4))}, o último mês sem posições sigilosas` : "Carteiras na CVM", falhou(d.fundos, () => d.fundos.n ? `<p style="margin-bottom:10px"><b>${d.fundos.n} fundos</b>, eram ${d.fundos.n_ant} três meses antes. Quantidade de ações: ${pct(d.fundos.variacao, 1)}.</p><ul class="lista">${d.fundos.top.map(q => `<li style="display:flex;justify-content:space-between;gap:14px"><span>${esc(nomeFundo(q[0]))}</span><b class="num" style="white-space:nowrap">${grana(q[1])}</b></li>`).join("")}</ul>` : '<p class="sub">Nenhum fundo informou esta ação.</p>'))}</div></div>`)}
  ${sec("boleta", `<section class="bloco" id="b-plano">${blocoPlano(c, k, { longo: lg.cor, curto: x.cor })}</section>`)}
  ${sec("not", quadro("jornal", "Notícias e comunicados", "Leia antes de decidir", falhou(d.noticias, () => `<ul class="lista">${d.noticias.comunicados.slice(0, 4).map(n => `<li><a href="${url(n[3])}" target="_blank" rel="noopener noreferrer">${esc(n[2] || n[1])}</a><br><span class="sub">${dia(n[0])}, ${esc(n[1])} na CVM</span></li>`).join("")}${d.noticias.noticias.map(n => { const i = n[1].lastIndexOf(" - "); return `<li><a href="${url(n[2])}" target="_blank" rel="noopener noreferrer">${esc(i > 0 ? n[1].slice(0, i) : n[1])}</a><br><span class="sub">${dia(n[0])}${i > 0 ? ", " + esc(n[1].slice(i + 3)) : ""}</span></li>`; }).join("")}</ul>${d.noticias.erro ? `<p class="nota">A busca de notícias falhou: ${esc(d.noticias.erro)}</p>` : d.noticias.comunicados.length + d.noticias.noticias.length ? "" : '<p class="sub">Nada nos últimos dias.</p>'}`)))}`;

  let dias = 252;
  const porAno = {}; (d.perfil?.proventos?.length ? d.perfil.proventos : c.dividendos).forEach(p => { if (p[0] <= new Date().toISOString().slice(0, 10)) porAno[p[0].slice(0, 4)] = (porAno[p[0].slice(0, 4)] || 0) + p[1]; });
  const ano = new Date().getFullYear(), anos = [4, 3, 2, 1, 0].map(q => String(ano - q));
  desenhar = () => {
    fios();
    graficoPreco($("#g-preco"), c.serie, dias, [{ n: "P/L típico", v: a.preco_tipico }, { n: "Mínima de 3 meses", v: t.min3m }]);
    if (f) for (const [id, i] of [["#g-rec", 1], ["#g-luc", 2]]) colunas($(id), a.trimestres.map(q => ({ r: `${Math.ceil(+q[0].slice(5, 7) / 3)}T${q[0].slice(2, 4)}`, v: q[i] })), "var(--s1)");
    if ($("#g-ra")) { colunas($("#g-ra"), a.receitas.map(z => ({ r: String(z[0]), v: z[1] })), "var(--s1)"); colunas($("#g-la"), (d.historico?.lucros || []).map(z => ({ r: String(z[0]), v: z[1] })), "var(--s1)"); }
    if ($("#g-div")) colunas($("#g-div"), anos.map(q => ({ r: q, v: porAno[q] || 0 })), "var(--s1)", v => br(v, 2));
    if ($("#g-quedas")) graficoQuedas($("#g-quedas"), d.historico.serie, 100 * (c.preco / Math.max(d.historico.topo[1], c.preco) - 1));
    if ($("#g-ins")) colunas($("#g-ins"), d.insiders.meses.map(m => ({ r: mesAno(m[0]), v: m[1] - m[2], dica: `${mesAno(m[0])}<br>Compras: ${grana(m[1])}<br>Vendas: ${grana(m[2])}` })), "var(--s1)");
  };
  desenhar();
  $("#faixa").onclick = e => { const b = e.target.closest("button"); if (!b) return; dias = +b.dataset.d; $$("#faixa button").forEach(q => q.setAttribute("aria-pressed", q === b)); desenhar(); };
  $(".indice").onclick = e => { const s = e.target.dataset.s; if (s) $("#s-" + s)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); };
  const st = $("#setivesse"), conta = () => { const v = numero(st.v.value), r = rendeu(c, +st.q.value); $("#teria").innerHTML = !(v > 0) ? "n/d" : r == null ? "n/d, ainda não estava na bolsa" : `<span class="${cor(r)}">${rs(v * (1 + r / 100))}</span> (${pct(r, 1)})`; };
  st.oninput = conta; st.onsubmit = e => e.preventDefault(); conta();
  const junta = l => { guarda.gravar("duelo", [...new Set(l)].slice(0, 4)); ir("comparador"); };
  $("#comparar").onclick = () => { const q = guarda.ler("duelo", []); junta(q.includes(c.ticker) || q.length < 4 ? [...q, c.ticker] : [c.ticker]); };
  if ($("#duelar")) $("#duelar").onclick = () => junta([c.ticker, ...$$("#s-setor [data-t]").slice(0, 3).map(b => b.dataset.t)]);
  $("#alertar").onclick = () => { guarda.gravar("alerta_t", c.ticker); ir("alertas"); };
  $("#ir-perfil").onclick = () => { guarda.gravar("volta", c.ticker); ir("perfil"); };
  ligarPlano(c, { longo: lg.cor, curto: x.cor });
}
