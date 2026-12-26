"use strict";
const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const tela = $("#tela");
const guarda = {
  ler(k, p) { try { return JSON.parse(localStorage.getItem("b3." + k)) ?? p; } catch { return p; } },
  gravar(k, v) { try { localStorage.setItem("b3." + k, JSON.stringify(v)); } catch { avisar("O navegador não deixou salvar neste aparelho."); } }
};
const plano = () => ({ capital: 10000, max: 20, risco: 2, alvo: 20, prazo: "longo", ...guarda.ler("plano", {}) });
const numero = s => { s = String(s).replace(/R\$|\s/g, ""); if (s.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "").replace(",", "."); return Number(s); };
let vez = 0; // muda a cada tela: resposta atrasada de outra ação é descartada

async function api(rota, q = {}) {
  let r;
  try { r = await fetch(`api/${rota}?` + new URLSearchParams(q)); } catch { throw new Error("sem conexão com o servidor"); }
  const j = await r.json().catch(() => { throw new Error("o servidor respondeu com erro " + r.status); });
  if (!r.ok) throw new Error(j.erro || "erro " + r.status);
  return j;
}
function avisar(txt, toque) {
  const d = document.createElement("div");
  if (toque) d.className = "toque";
  d.innerHTML = `<span>${esc(txt)}</span><button class="leve">Fechar</button>`;
  $("button", d).onclick = () => d.remove();
  $("#avisos").append(d);
  if (!toque) setTimeout(() => d.remove(), 6000);
}

/* ------------------------------------------------------------ agentes */
const COLETA = [
  ["cotacao", "Cotações", "Preço e tendência de 5 anos", c => `${rs(c.preco)}, ${c.tec.mm200 ? (c.preco > c.tec.mm200 ? "acima" : "abaixo") + " da média de 200 dias" : "histórico curto"}`],
  ["analista", "Analista", "Balanços entregues à CVM", a => `Lucro ${pct(a.f.cresc_lucro, 1)} em 12 meses, P/L ${br(a.p_l, 1)}`],
  ["comparador", "Comparador", "Empresa contra o setor", c => { const m = [...c.linhas].sort((a, b) => a.posicao / a.de - b.posicao / b.de)[0]; return m ? `${m.nome}: ${m.posicao}º de ${m.de}` : "Sem dados para comparar"; }],
  ["fundos", "Fundos", "Carteira dos fundos do país", f => f.n ? `${f.n} fundos, posição ${pct(f.variacao, 1)}` : "Nenhum fundo com a ação"],
  ["historico", "Histórico", "Quedas de até 16 anos", h => h.queda == null ? "Pouco tempo de bolsa" : h.queda > -10 ? "Perto do topo de 3 anos" : `${pct(h.queda)} do topo; já teve ${h.quedas.length} ${h.quedas.length === 1 ? "queda grande" : "quedas grandes"}`],
  ["insiders", "Diretores e donos", "Quem comanda comprou ou vendeu", i => i.compras + i.vendas ? `${i.compras >= i.vendas ? "Compraram" : "Venderam"} ${grana(Math.abs(i.compras - i.vendas))} a mais` : "Sem negócios em 6 meses"],
  ["noticias", "Notícias", "Imprensa e comunicados", n => `${n.noticias.length} notícias, ${n.comunicados.length} comunicados`]
];
const CALCULO = [
  ["orcamento", "Orçamento", "Quanto comprar"],
  ["risco", "Risco", "Quanto pode perder"],
  ["carteira", "Carteira", "Peso com o que você já tem"],
  ["imposto", "Imposto", "Quanto sobra se der certo"],
  ["ordem", "Ordem", "Boleta para a corretora"]
];
const TOTAL = COLETA.length + CALCULO.length;
const ESTADO = { espera: "na fila", rodando: "lendo", ok: "pronto", erro: "falhou", na: "não se aplica" };
const cartao = ([id, nome, faz]) => `<div class="agente espera" id="ag-${id}"><b>${nome}<span class="estado">na fila</span></b><span class="faz">${faz}</span><span class="achou"></span></div>`;

function marcar(id, estado, achou) {
  const e = $("#ag-" + id); if (!e) return;
  e.className = "agente " + estado;
  $(".estado", e).textContent = ESTADO[estado];
  if (achou != null) $(".achou", e).textContent = achou;
  const f = $("#fio-" + id); if (f) f.setAttribute("class", "fio " + estado);
}
function fios() {
  const m = $(".mesa"), svg = m && $(".fios", m); if (!svg) return;
  const o = m.getBoundingClientRect(), c = $(".centro", m).getBoundingClientRect(), P = r => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
  const k = P(c);
  const liga = (lista, cima) => lista.map(([id], i) => {
    const r = P($("#ag-" + id).getBoundingClientRect()), x1 = r.x + r.w / 2, x2 = k.x + k.w * (i + 1) / (lista.length + 1);
    const y1 = cima ? r.y + r.h : r.y, y2 = cima ? k.y : k.y + k.h, meio = (y1 + y2) / 2;
    const est = $("#ag-" + id).className.replace("agente", "").trim();
    return `<path id="fio-${id}" class="fio ${est}" d="M${x1} ${y1}C${x1} ${meio} ${x2} ${meio} ${x2} ${y2}"/>`;
  }).join("");
  svg.innerHTML = liga(COLETA, true) + liga(CALCULO, false);
}

/* ---------------------------------------------------------- cruzamento */
function cruzar(d) {
  const c = d.cotacao, t = c.tec, a = d.analista?.f ? d.analista : null, f = a?.f, p = c.preco;
  const i = d.insiders?.meses ? d.insiders : null, fu = d.fundos?.n ? d.fundos : null;
  const tem = (v, ok) => v == null ? null : ok(v);
  const pil = [
    ["Empresa", [
      ["Receita crescendo", tem(f?.cresc_receita, v => v > 0), pct(f?.cresc_receita, 1)],
      ["Lucro crescendo", f && prej(f) ? false : tem(f?.cresc_lucro, v => v > 0), prej(f) ? "prejuízo" : pct(f?.cresc_lucro, 1)],
      ["ROE de 12% ou mais", tem(f?.roe, v => v >= 12), pct(f?.roe)],
      ...(a?.financeira ? [] : [["Dívida até 2,5x o EBITDA", tem(f?.div_ebitda, v => v <= 2.5), f?.div_ebitda == null ? "n/d" : br(f.div_ebitda, 1) + "x"]])]],
    ["Preço", [
      ["P/L abaixo do típico da ação", a?.pl_tipico && a.p_l ? a.p_l <= a.pl_tipico : null, `${br(a?.p_l, 1)} contra ${br(a?.pl_tipico, 1)}`],
      ["Mais de 10% abaixo da máxima do ano", p < t.max52 * .9, pct(100 * (p / t.max52 - 1))]]],
    ["Tendência", [
      ["Acima da média de 200 dias", tem(t.mm200, v => p > v), rs(t.mm200)],
      ["Média de 50 acima da de 200", t.mm50 && t.mm200 ? t.mm50 > t.mm200 : null, rs(t.mm50)],
      ["Sem euforia (IFR abaixo de 70)", tem(t.ifr, v => v < 70), br(t.ifr, 0)]]],
    ["Contexto", [
      ["Diretores e donos mais compraram", i && i.compras + i.vendas ? i.compras >= i.vendas : null, i ? grana(i.compras - i.vendas) : "n/d"],
      ["Fundos aumentaram a posição", tem(fu?.variacao, v => v > 0), pct(fu?.variacao, 1)],
      ["Sem balanço em 10 dias", a ? (a.balanco.dias < 0 ? null : a.balanco.dias > 10) : null, a && a.balanco.dias >= 0 ? `faltam ${a.balanco.dias} dias` : "n/d"],
      ["Fácil de vender", t.giro > 1e6, grana(t.giro) + " por dia"]]]
  ].map(([nome, itens]) => { const s = itens.filter(x => x[1] != null); return { nome, itens, sim: s.filter(x => x[1]).length, de: s.length }; });
  const emp = pil[0], alta = pil[2].itens[0][1], barata = pil[1].itens[0][1], semBal = pil[3].itens[2][1], gira = pil[3].itens[3][1], calma = pil[2].itens[2][1];
  let cor = "amarelo", titulo = "Ainda não: espere um gatilho", porque;
  const fr = emp.de ? emp.sim / emp.de : 0;
  if (!a || !emp.de) {
    cor = ""; titulo = "Sinal incompleto";
    porque = d.analista?.nao_se_aplica ? "Esta ação não entrega balanço à CVM, então só dá para ler preço e notícias. Não há sinal de entrada." : "O balanço não pôde ser lido agora. Sem ele não há sinal de entrada.";
  } else if (prej(f) || fr < .5 || (alta === false && barata === false)) {
    cor = "vermelho"; titulo = "Condições desfavoráveis";
    porque = prej(f) ? "A empresa deu prejuízo nos últimos 12 meses." : fr < .5 ? `Só ${emp.sim} de ${emp.de} pontos da empresa estão bem.` : "O preço está abaixo da média de 200 dias e, mesmo assim, caro perto do próprio histórico.";
  } else if (fr >= .75 && alta && barata && semBal !== false && gira && calma !== false) {
    cor = "verde"; titulo = "Condições favoráveis";
    porque = "Empresa saudável, preço abaixo do típico e tendência de alta, sem balanço por perto.";
  } else {
    const falta = [fr < .75 && "a empresa tem pontos fracos", alta === false && "o preço está abaixo da média de 200 dias", alta === null && "falta histórico para ver a tendência", barata === false && "a ação está cara perto do próprio histórico", barata === null && "não dá para comparar o preço com o histórico", semBal === false && "o balanço está muito perto", !gira && "a ação negocia pouco", calma === false && "a alta recente foi forte demais"].filter(Boolean);
    porque = falta.join(", ").replace(/^./, x => x.toUpperCase()) + ".";
  }
  const g = [];
  if (t.mm200) g.push([alta, alta ? `Está acima da média de 200 dias (${rs(t.mm200)}). Perder esse preço muda o sinal.` : `Fechar acima de ${rs(t.mm200)}, a média de 200 dias (${pct(100 * (t.mm200 / p - 1), 1)}).`]);
  if (a?.preco_tipico) g.push([barata, barata ? `Está abaixo de ${rs(a.preco_tipico)}, o preço no P/L típico da ação.` : `Cair até ${rs(a.preco_tipico)}, o preço no P/L típico (${pct(100 * (a.preco_tipico / p - 1), 1)}).`]);
  if (a && a.balanco.dias >= 0) g.push([semBal, `${semBal ? "Próximo balanço" : "Esperar o balanço"}: ${a.balanco.provavel ? "provável perto de " + dia(a.balanco.provavel) : "até " + dia(a.balanco.prazo)}.`]);
  if (a && fr < .75) emp.itens.filter(x => x[1] === false).forEach(x => g.push([false, `Melhorar no próximo balanço: ${x[0].toLowerCase()} (hoje ${x[2]}).`]));
  if (calma === false) g.push([false, `Esperar a alta esfriar: IFR em ${br(t.ifr, 0)}, acima de 70.`]);
  return { cor, titulo, porque, pil, g };
}

/* ------------------------------------------- longo prazo: compra na baixa */
// Mesma regra de motor/historico.py, com o resultado medido em dados/estudo.json.
const ZONA = .75;
function longo(d, c) {
  const h = d.historico?.serie ? d.historico : null, a = d.analista?.f ? d.analista : null;
  const base = { cor: "", grupo: null, g: [], contra: [] };
  if (!h || !a) return { ...base, titulo: "Sem estudo de longo prazo", porque: d.historico?.nao_se_aplica ? "Esta ação não entrega balanço à CVM. Sem os lucros de cada ano não dá para saber se a empresa é consolidada." : "O histórico ou o balanço não pôde ser lido agora. Rode de novo em alguns minutos." };
  const f = a.f, queda = 100 * (c.preco / Math.max(h.topo[1], c.preco) - 1), caiu = queda <= -25, alvoQueda = Math.max(h.topo[1], c.preco) * ZONA;
  const barata = a.p_l && a.pl_tipico ? a.p_l < a.pl_tipico : prej(f) ? false : null, liquida = c.tec.giro > 1e6;
  const cons = h.consolidada === null ? null : h.consolidada && !prej(f);
  const firme = `Teve lucro em ${h.positivos} dos últimos ${h.anos} anos.`;
  const g = [
    [cons, cons ? `Empresa consolidada: ${firme.toLowerCase()}` : cons === null ? `Só ${h.anos} anos de balanço. O estudo pede pelo menos 5.` : prej(f) ? "Está com prejuízo nos últimos 12 meses." : `${firme} O estudo pede 90% dos anos.`],
    [caiu, caiu ? `Caiu bastante: está ${pct(-queda)} abaixo do topo de 3 anos (${rs(h.topo[1])} em ${mesAno(h.topo[0])}).` : `Está ${pct(-queda)} abaixo do topo de 3 anos. A regra pede 25% de queda, ou ${rs(alvoQueda)}.`],
    [barata, barata ? `Barata para ela mesma: P/L ${br(a.p_l, 1)}, contra ${br(a.pl_tipico, 1)} de costume.` : barata === null ? "Não dá para comparar o P/L com o histórico." : prej(f) ? "Sem lucro, não há P/L para comparar." : `Cara para ela mesma: P/L ${br(a.p_l, 1)}, contra ${br(a.pl_tipico, 1)} de costume. ${a.preco_tipico ? `Igualaria em ${rs(a.preco_tipico)}.` : ""}`]
  ];
  if (!liquida) g.push([false, `Negocia pouco: ${grana(c.tec.giro)} por dia. Pode ser difícil vender.`]);
  const contra = [];
  if (!a.financeira && f.div_ebitda > 3) contra.push(`Dívida alta: ${br(f.div_ebitda, 1)}x o resultado anual (EBITDA).`);
  if (f.cresc_lucro < -10) contra.push(`O lucro caiu ${pct(Math.abs(f.cresc_lucro))} em 12 meses. Se continuar caindo, o preço pode cair junto.`);
  if (a.pl_tipico > 2.2 * a.p_l) contra.push("O P/L de costume está muito acima do atual. Fusão ou emissão de ações pode distorcer essa conta.");
  if (d.insiders?.meses && d.insiders.vendas > 2 * d.insiders.compras && d.insiders.vendas > 1e7) contra.push(`Diretores e donos venderam ${grana(d.insiders.vendas - d.insiders.compras)} a mais do que compraram em 6 meses.`);
  let r;
  const zona = a.preco_tipico ? Math.min(alvoQueda, a.preco_tipico) : null;
  if (cons === null) r = { cor: "", titulo: "Histórico curto demais", porque: "A empresa entrega balanço há pouco tempo. Não dá para dizer se ela é consolidada.", grupo: null };
  else if (!cons) r = { cor: "vermelho", titulo: caiu ? "Queda arriscada" : "Lucro irregular para longo prazo", grupo: caiu ? "arriscada" : "irregular", porque: caiu ? "Caiu, mas não tem lucro firme ao longo dos anos. Foi o tipo de queda que mais deu prejuízo no estudo." : "Não tem lucro firme ao longo dos anos. Uma queda nesse tipo de empresa costuma ser mais perigosa." };
  else if (caiu && barata && liquida) r = { cor: "verde", titulo: "Oportunidade na baixa", grupo: "oportunidade", porque: "Empresa consolidada, em queda forte e barata para o próprio histórico. É a condição que mais rendeu em 5 anos no estudo." };
  else if (caiu && barata === false) r = { cor: "amarelo", titulo: "Caiu, mas não ficou barata", grupo: "sem_desconto", porque: "A empresa é consolidada e o preço caiu, mas o lucro também encolheu. O desconto ainda não apareceu." };
  else r = { cor: "amarelo", titulo: "Boa empresa, sem desconto agora", grupo: "sem_desconto", porque: zona ? `A empresa é consolidada. Com o lucro de hoje, entraria na zona de oportunidade em ${rs(zona)} (${pct(100 * (zona / c.preco - 1))}).` : "A empresa é consolidada, mas ainda não juntou queda forte e preço barato." };
  return { ...base, ...r, g, contra, queda, zona, h, f };
}

// O que a própria ação fez depois de quedas parecidas. Pista, não regra.
function pista(h) {
  const k = ["60", "36"].find(m => h?.parecidas?.[m]?.vezes >= 3); if (!k) return "";
  const z = h.parecidas[k];
  return `<p style="margin-top:10px"><b>Das outras vezes:</b> esta ação já caiu parecido em ${z.vezes} ocasiões. Quem comprou nelas estava no lucro ${k / 12} anos depois em ${br(z.subiu, 0)}% dos meses, com resultado do meio de ${z.mediana > 0 ? "+" : ""}${br(z.mediana, 0)}%.${z.pior < 0 ? ` No pior caso, perdeu ${br(-z.pior, 0)}%.` : ""} É uma pista, não garantia.</p>`;
}
function motivo(x, d, c) {
  const { h, f } = x, topo = Math.max(h.topo[1], c.preco), q = 100 * (c.preco / topo - 1);
  if (q > -10) return "";
  const ib = h.ibov.desde_topo, lu = h.lucro_topo > 0 && f.lucro ? 100 * (f.lucro / h.lucro_topo - 1) : null;
  let s = `Desde o topo de ${mesAno(h.topo[0])}, a ação caiu ${pct(Math.abs(q))}`;
  s += ib == null ? "." : ib < -3 ? ` e o Ibovespa caiu ${pct(Math.abs(ib))}.` : ib > 3 ? `, enquanto o Ibovespa subiu ${pct(ib)}.` : ", com o Ibovespa quase parado.";
  if (ib != null) s += ib <= q * .6 ? " Boa parte da queda acompanhou a bolsa toda." : " A maior parte da queda é da própria empresa ou do setor, não da bolsa.";
  if (lu != null) s += prej(f) ? " No mesmo período o lucro virou prejuízo." : lu < -10 ? ` O lucro encolheu ${pct(Math.abs(lu))} no mesmo período, o que explica parte da queda.` : lu > 5 ? ` O lucro cresceu ${pct(lu)} no mesmo período. Ou seja, o mercado passou a pagar menos pela empresa. Isso costuma vir de receio do futuro ou de juros altos.` : " O lucro ficou parecido, então o mercado passou a pagar menos pela mesma empresa.";
  return s;
}

const NOME_GRUPO = { oportunidade: "empresas consolidadas, em queda e baratas", sem_desconto: "empresas consolidadas sem esse desconto", arriscada: "empresas em queda sem lucro firme", irregular: "empresas sem lucro firme" };
function cenarios(grupo, est, selic) {
  const z = est.grupos[grupo]?.["60"]?.tudo; if (!z) return "";
  const v = p => rs(Math.round(1000 * (1 + p / 100))).replace(",00", ""), rf = selic ? 1000 * (1 + ((1 + selic / 100) ** 5 - 1) * .85) : null;
  const rec = est.grupos[grupo]["60"].desde2018;
  return `<h3>O que pode acontecer com R$ 1.000 em 5 anos</h3><p class="sub">Faixas do que aconteceu com ${NOME_GRUPO[grupo]}, com dividendos. Não é previsão exata.</p>
  <div class="contas"><div><span>Cenário ruim (1 em cada 4 ficou abaixo)</span><b class="num">${v(z.p25)}</b></div><div><span>Cenário do meio</span><b class="num">${v(z.p50)}</b></div><div><span>Cenário bom (1 em cada 4 ficou acima)</span><b class="num">${v(z.p75)}</b></div></div>
  ${rf ? `<p><b>Compare com a renda fixa:</b> a ${br(selic, 2)}% ao ano por 5 anos, R$ 1.000 virariam cerca de ${rs(Math.round(rf)).replace(",00", "")}, já sem 15% de imposto, se o juro não mudasse.</p>` : ""}
  <p class="sub" style="margin-top:8px">No estudo, esse grupo subiu em ${z.subiu}% dos casos de 5 anos, ganhou da renda fixa em ${z.cdi}% e do Ibovespa em ${z.ibov}%. Em 1 de cada 10 casos, R$ 1.000 viraram ${v(z.p10)} ou menos.${rec ? ` Só nas compras desde 2018: subiu em ${rec.subiu}% e ganhou da renda fixa em ${rec.cdi}%.` : ""}</p>`;
}
function tabelaEstudo(est) {
  return `<div class="rolagem"><table><tr><th>Situação na compra</th><th class="d">Subiu em 1 ano</th><th class="d">Subiu em 5 anos</th><th class="d">Ganho do meio em 5 anos</th><th class="d">Ganhou da renda fixa</th></tr>${["oportunidade", "sem_desconto", "irregular", "arriscada"].map(k => { const a = est.grupos[k]["12"].tudo, b = est.grupos[k]["60"].tudo; return `<tr><td>${NOME_GRUPO[k].replace(/^./, x => x.toUpperCase())}</td><td class="d">${a.subiu}%</td><td class="d">${b.subiu}%</td><td class="d">${b.p50 > 0 ? "+" : ""}${b.p50}%</td><td class="d">${b.cdi}%</td></tr>`; }).join("")}</table></div>
  <p class="sub" style="margin-top:10px;max-width:80ch">Estudo com ${est.empresas} empresas, em compras de ${mesAno(est.de)} a ${mesAno(est.ate)}, usando só o balanço que já era público em cada mês. Os números tendem a ser otimistas: empresas que quebraram e saíram da bolsa ficam fora da conta, e meses vizinhos contam quase o mesmo caso.</p>`;
}
function blocoHistorico(c, d, x) {
  const h = d.historico;
  if (!h?.serie) return bloco("Altos e baixos dos últimos anos", "Agente Histórico", falhou(h, () => ""));
  const P = Object.entries(h.parecidas), dur = q => { const n = (q[3] ? 1 : 0) && (+q[3].slice(0, 4) - q[0].slice(0, 4)) * 12 + +q[3].slice(5) - q[0].slice(5); return q[3] ? (n >= 24 ? br(n / 12, 1) + " anos" : n + " meses") : "ainda não voltou"; };
  const porque = x.h ? motivo(x, d, c) : "";
  return `<section class="bloco"><div class="cab"><div><h2>Altos e baixos desde ${h.serie[0][0].slice(0, 4)}</h2><p class="sub">Quanto a ação ficou abaixo do maior preço dos 3 anos anteriores</p></div></div>
  ${porque ? `<p style="max-width:85ch;margin-bottom:14px"><b>Por que está em baixa?</b> ${porque} Veja o motivo do momento nas notícias, mais abaixo.</p>` : ""}<div id="g-quedas"></div>
  <div class="dupla" style="margin-top:18px"><div><h3>Depois de quedas parecidas com a de hoje</h3>${P.length ? `<p class="sub">Nesta ação, com dividendos</p><div class="rolagem"><table><tr><th>Prazo</th><th class="d">Vezes</th><th class="d">Subiu</th><th class="d">Resultado do meio</th><th class="d">Pior</th></tr>${P.map(([m, z]) => `<tr><td style="white-space:nowrap">${m / 12} ${m === "12" ? "ano" : "anos"}</td><td class="d">${z.vezes}</td><td class="d">${br(z.subiu, 0)}%</td><td class="d">${z.mediana > 0 ? "+" : ""}${br(z.mediana, 0)}%</td><td class="d">${br(z.pior, 0)}%</td></tr>`).join("")}</table></div><p class="sub" style="margin-top:8px">São poucas ocasiões separadas, então serve como pista, não como prova.</p>` : `<p class="sub" style="margin-top:6px">${x.queda > -10 ? "A ação está perto do topo. Não há queda para comparar." : "Ela nunca passou por uma queda deste tamanho com tempo suficiente para medir o depois."}</p>`}</div>
  <div><h3>Maiores quedas e quanto demorou para voltar</h3>${h.quedas.length ? `<p class="sub">Só o preço, sem dividendos</p><div class="rolagem"><table><tr><th>Do topo ao fundo</th><th class="d">Queda</th><th class="d">Voltou ao topo em</th></tr>${h.quedas.slice(-6).reverse().map(q => `<tr><td>${mesAno(q[0])} a ${mesAno(q[1])}</td><td class="d">${br(q[2], 0)}%</td><td class="d">${dur(q)}</td></tr>`).join("")}</table></div>` : '<p class="sub" style="margin-top:6px">Nenhuma queda de 25% ou mais no período.</p>'}</div></div>
  <h3 style="margin-top:20px">Lucro de cada ano</h3><div id="g-anos"></div></section>
  ${x.grupo ? `<section class="bloco">${cenarios(x.grupo, h.estudo, h.selic)}<details><summary>Ver o estudo que testou essa regra</summary><div style="margin-top:10px">${tabelaEstudo(h.estudo)}</div></details></section>` : ""}`;
}

/* ------------------------------------------------------- plano de compra */
function calcular(c) {
  const p = plano(), preco = c.preco, t = c.tec;
  const sup = t.min3m, usaSup = sup < preco * .97 && sup > preco * .75;
  const stop = usaSup ? sup : preco * .9, alvo = preco * (1 + p.alvo / 100);
  const pos = guarda.ler("carteira", []).filter(x => x.t === c.ticker), tenho = pos.reduce((s, x) => s + x.q, 0);
  const porPeso = Math.max(0, p.capital * p.max / 100 / preco - tenho), porRisco = p.capital * p.risco / 100 / (preco - stop);
  const lp = p.prazo === "longo", q = Math.floor(lp ? porPeso : Math.min(porPeso, porRisco)), valor = q * preco;
  const venda = q * alvo, lucro = q * (alvo - preco), isento = c.brasileira && venda <= 20000, ir = isento ? 0 : lucro * .15;
  return { lp, p, preco, stop, usaSup, alvo, tenho, q, valor, limite: lp || porPeso < porRisco ? "peso máximo" : "perda máxima", perda: q * (preco - stop), peso: 100 * (tenho + q) * preco / p.capital, venda, lucro, isento, ir };
}
function agentesCalculo(c, k) {
  marcar("orcamento", "ok", k.q ? `${k.q} ações, ${rs(k.valor)}` : "Nenhuma: passa do seu limite");
  marcar("risco", "ok", k.lp ? (k.q ? `${rs(k.valor * .4)} a menos numa queda de 40%` : "Sem compra, sem risco") : k.q ? `Perde ${rs(k.perda)} se cair a ${rs(k.stop)}` : `Saída de proteção em ${rs(k.stop)}`);
  marcar("carteira", "ok", `${pct(k.peso)} do seu capital`);
  marcar("imposto", "ok", k.lp && k.q ? "15% do lucro na venda, com isenção em vendas pequenas" : !k.q ? "Sem compra, sem imposto" : k.isento ? "Isento até R$ 20 mil vendidos no mês" : `${rs(k.ir)} sobre ${rs(k.lucro)} de lucro`);
  marcar("ordem", "ok", k.q ? "Boleta simulada pronta" : "Sem boleta");
}
function blocoPlano(c, k, cores) {
  const v = plano(), cor = cores[v.prazo];
  return `<div class="cab"><div><h2>Plano de compra</h2><p class="sub">Uma simulação com os seus limites. Mude os números e a conta refaz na hora.</p></div></div>
  ${cor === "verde" ? "" : `<p class="nota" style="margin-bottom:14px">${cor ? `O sinal de ${v.prazo} prazo está <b>${cor}</b>` : `O sinal de ${v.prazo} prazo está <b>incompleto</b>`}. A boleta abaixo só mostra as contas, caso você decida entrar mesmo assim.</p>`}
  <form class="campos" id="plano">
    <label>Prazo<select name="prazo"><option value="longo"${k.lp ? " selected" : ""}>Longo: 5 anos ou mais</option><option value="curto"${k.lp ? "" : " selected"}>Curto: meses</option></select></label>
    <label>Capital para ações (R$)<input name="capital" inputmode="decimal" value="${br(v.capital, 0)}"></label>
    <label>Máximo por ação (%)<input name="max" inputmode="decimal" value="${br(v.max, 0)}"></label>
    ${k.lp ? "" : `<label>Perda máxima por operação (%)<input name="risco" inputmode="decimal" value="${br(v.risco, 1)}"></label>
    <label>Ganho esperado (%)<input name="alvo" inputmode="decimal" value="${br(v.alvo, 0)}"></label>`}
  </form>
  <div class="dupla"><div class="boleta"><b>Boleta de ${esc(c.ticker)}</b>
    ${k.q ? `<dl class="num"><dt>Operação</dt><dd>Compra, ordem limitada</dd><dt>Quantidade</dt><dd>${k.q}${k.q % 100 && c.brasileira ? (k.q > 100 ? ` (${k.q - k.q % 100} em ${esc(c.ticker)} e ${k.q % 100} em ${esc(c.ticker)}F)` : ` (no fracionário, ${esc(c.ticker)}F)`) : ""}</dd><dt>Preço de referência</dt><dd>${rs(k.preco)}</dd><dt>Total</dt><dd>${rs(k.valor)}</dd>${k.lp ? "" : `<dt>Saída de proteção</dt><dd>${rs(k.stop)}</dd><dt>Saída com ganho</dt><dd>${rs(k.alvo)}</dd>`}</dl><button class="leve" id="copiar">Copiar boleta</button>` : `<p style="margin-top:8px">Com esses limites a conta dá zero ações. ${k.tenho ? "Você já tem o peso máximo ou perto dele." : "Aumente o capital ou o máximo por ação."}</p>`}
    <p class="sub" style="margin-top:10px">O site não envia ordens. A decisão e o envio são seus, na corretora.</p></div>
  ${k.lp ? `<div class="numeros" style="align-content:start"><div><span>Se cair mais 20%</span><b>${rs(-k.valor * .2)}</b></div><div><span>Se cair mais 40%</span><b>${rs(-k.valor * .4)}</b></div><div><span>Peso no capital</span><b>${pct(k.peso)}</b></div><p class="sub" style="grid-column:1/-1">No longo prazo a conta não usa saída de proteção: ela venderia justamente na baixa. O cuidado é o tamanho da compra, limitado pelo máximo por ação. Use só dinheiro que pode ficar parado 5 anos. Na venda, há 15% de imposto sobre o lucro${c.brasileira ? ", com isenção se vender até R$ 20 mil em ações no mês" : ""}.</p></div></div>` : `<div class="numeros" style="align-content:start"><div><span>Se cair até a proteção</span><b>${rs(-k.perda)}</b></div><div><span>Se chegar ao ganho</span><b>${rs(k.lucro - k.ir)}</b></div><div><span>Peso no capital</span><b>${pct(k.peso)}</b></div><div><span>Imposto na venda</span><b>${rs(k.ir)}</b></div>
    <p class="sub" style="grid-column:1/-1">Quantidade limitada por: ${k.limite}. Proteção em ${k.usaSup ? "mínima dos últimos 3 meses" : "10% abaixo do preço"}. ${k.isento ? "Isenção vale se você vender até R$ 20 mil em ações no mês, somando todas." : c.brasileira ? "15% sobre o lucro, porque a venda passa de R$ 20 mil." : "Para BDR a conta usa 15% sem isenção; confirme com seu contador."} Não considera day trade nem taxas.</p></div></div>`}`;
}

/* ------------------------------------------------------------- análise */
async function analisar(t) {
  const v = ++vez, t0 = performance.now(), d = {};
  aba("analise"); document.title = `${t} · Mesa B3`;
  tela.innerHTML = `<section class="mesa" aria-label="Agentes trabalhando"><svg class="fios" aria-hidden="true"></svg>
    <div class="fila coleta">${COLETA.map(cartao).join("")}</div>
    <div class="centro"><header><span>Cruzando os dados de ${esc(t)}</span><span id="conta">0 de ${TOTAL}</span></header><div class="barra"><i></i></div><div class="registro" role="log" tabindex="0" aria-label="Registro dos agentes"></div></div>
    <div class="fila calculo">${CALCULO.map(cartao).join("")}</div></section><div id="resultado" style="display:grid;gap:inherit"></div>`;
  fios();
  let prontos = 0;
  const reg = $(".registro");
  const log = s => { if (v !== vez) return; reg.insertAdjacentHTML("beforeend", `<div><time>${br((performance.now() - t0) / 1000, 1)} s</time>${esc(s)}</div>`); reg.scrollTop = reg.scrollHeight; };
  const conta = () => { prontos++; $("#conta").textContent = `${prontos} de ${TOTAL}`; $(".barra i").style.transform = `scaleX(${prontos / TOTAL})`; };
  log("Sete agentes saíram para buscar dados");
  await Promise.all(COLETA.map(async ([id, nome, , frase]) => {
    marcar(id, "rodando");
    try {
      const r = await api(id, { t }); if (v !== vez) return;
      d[id] = r;
      if (r.nao_se_aplica) { marcar(id, "na", r.nao_se_aplica); log(`${nome}: não se aplica`); }
      else { const x = frase(r); marcar(id, "ok", x); log(`${nome}: ${x}`); }
    } catch (e) { if (v !== vez) return; d[id] = { erro: e.message }; marcar(id, "erro", e.message); log(`${nome} falhou: ${e.message}`); }
    conta();
  }));
  if (v !== vez) return;
  if (d.cotacao.erro) {
    CALCULO.forEach(([id]) => { marcar(id, "na", "Sem preço, sem conta"); });
    $("#resultado").innerHTML = `<section class="bloco vazio"><h1>${esc(t)} não abriu</h1><p>${esc(d.cotacao.erro)}. Confira o código, como PETR4 ou VALE3, e rode de novo.</p></section>`;
    return;
  }
  const c = d.cotacao, x = cruzar(d), lg = longo(d, c), k = calcular(c);
  log("Cinco agentes calculam com os dados cruzados");
  agentesCalculo(c, k); CALCULO.forEach(conta);
  log(`Longo prazo: ${lg.titulo}`);
  log(`Curto prazo: ${x.titulo}`);
  resultado(c, d, x, k, lg);
}

const bloco = (titulo, sub, corpo) => `<section class="bloco"><div class="cab"><div><h2>${titulo}</h2><p class="sub">${sub}</p></div></div>${corpo}</section>`;
const falhou = (r, corpo) => r?.erro ? `<p class="nota">Não carregou: ${esc(r.erro)}. Rode a ação de novo.</p>` : r?.nao_se_aplica ? `<p class="sub">${esc(r.nao_se_aplica)}.</p>` : corpo();
const prej = f => f?.lucro != null && f.lucro <= 0; // null <= 0 seria verdadeiro
const icone = ok => ok == null ? '<span class="ic q" aria-label="sem dado">?</span>' : ok ? '<span class="ic s" aria-label="sim">✓</span>' : '<span class="ic n" aria-label="não">✕</span>';
const url = u => /^https?:\/\//.test(u) ? esc(u) : "#";

function resultado(c, d, x, k, lg) {
  const a = d.analista, f = a.f, t = c.tec, var1 = c.anterior ? 100 * (c.preco / c.anterior - 1) : null;
  const R = $("#resultado");
  R.innerHTML = `
  <section class="sinal ${lg.cor}"><div class="farol" aria-hidden="true"><i></i><i></i><i></i></div>
    <div><p class="num"><b>${esc(c.ticker)}</b> ${esc(c.nome)}: <b>${rs(c.preco)}</b> ${pct(var1, 1)} no dia <span class="sub">em ${esc(c.quando)}</span></p><p class="prazo" style="margin-top:12px">Longo prazo, 5 anos ou mais</p><h1>${lg.titulo}</h1><p>${esc(lg.porque)}</p>${pista(lg.h)}${lg.cor === "verde" ? `<p style="margin-top:10px"><b>Precisa de paciência:</b> em 1 ano, foi pouco melhor que cara ou coroa. Subiu em ${d.historico.estudo.grupos.oportunidade["12"].tudo.subiu}% das vezes.</p>` : ""}</div>
    <div>${lg.g.length ? `<h2>As 3 condições do estudo</h2><ul class="gatilhos">${lg.g.map(g => `<li>${icone(g[0])}<span>${esc(g[1])}</span></li>`).join("")}</ul>` : ""}${lg.contra.length ? `<h2 style="margin-top:16px">Pontos contra</h2><ul class="gatilhos">${lg.contra.map(g => `<li><span class="ic" aria-hidden="true">⚠</span><span>${esc(g)}</span></li>`).join("")}</ul>` : ""}</div></section>
  <section class="sinal ${x.cor}"><div class="farol" aria-hidden="true"><i></i><i></i><i></i></div>
    <div><p class="prazo">Curto prazo, a favor da alta</p><h1 class="menor">${x.titulo}</h1><p>${esc(x.porque)}</p></div>
    <div>${x.g.length ? `<h2>${x.cor === "verde" ? "O que sustenta o sinal" : "O que falta para melhorar"}</h2><ul class="gatilhos">${x.g.sort((p, q) => (p[0] === true) - (q[0] === true)).slice(0, 4).map(g => `<li>${icone(g[0])}<span>${esc(g[1])}</span></li>`).join("")}</ul>` : ""}</div></section>
  ${blocoHistorico(c, d, lg)}
  <section class="bloco"><div class="pilares">${x.pil.map(p => `<div class="pilar"><h3><span>${p.nome}</span><span class="num">${p.de ? p.sim + " de " + p.de : "n/d"}</span></h3><div class="medidor"><i style="width:${p.de ? 100 * p.sim / p.de : 0}%"></i></div><ul>${p.itens.map(i => `<li>${icone(i[1])}<span>${i[0]}<br><span class="sub num">${esc(i[2])}</span></span></li>`).join("")}</ul></div>`).join("")}</div>
    <details><summary>Como o sinal de curto prazo é decidido</summary><p style="max-width:75ch;margin-top:8px"><b>Verde</b> exige tudo isto: pelo menos 75% dos pontos da empresa, preço acima da média de 200 dias, P/L abaixo do típico, IFR abaixo de 70, mais de R$ 1 milhão negociado por dia e nenhum balanço em 10 dias. <b>Vermelho</b>: prejuízo, menos de metade dos pontos da empresa, ou preço abaixo da média de 200 dias e caro ao mesmo tempo. O resto é <b>amarelo</b>. Diretores e fundos aparecem como contexto e não mudam a cor. Esta regra de curto prazo não foi testada no passado.</p></details></section>
  ${a.avisos?.length ? `<p class="nota"><b>Atenção:</b> ${esc(a.avisos.join("; "))}.</p>` : ""}
  <section class="bloco"><div class="cab"><div><h2>Preço e níveis que importam</h2><p class="sub">Fechamento diário, ajustado por desdobramentos</p></div><div class="seg" id="faixa">${[["6 meses", 126], ["1 ano", 252], ["5 anos", 1300]].map(([n, q]) => `<button data-d="${q}" aria-pressed="${q === 252}">${n}</button>`).join("")}</div></div>
    <div class="legenda"><span><i style="background:var(--s1)"></i>Preço</span><span><i style="background:var(--s2)"></i>Média de 200 dias</span></div><div id="g-preco"></div>
    <div class="numeros" style="margin-top:18px"><div><span>Mínima do ano</span><b>${rs(t.min52)}</b></div><div><span>Máxima do ano</span><b>${rs(t.max52)}</b></div><div><span>Em 12 meses</span><b>${pct(t.var12, 1)}</b></div><div><span>Dividendos em 12 meses</span><b>${pct(t.dy)}</b></div><div><span>Oscilação anual</span><b>${pct(t.vol)}</b></div><div><span>Pior queda em ${br(t.anos, 0)} anos</span><b>${pct(t.queda)}</b></div></div>
    <details><summary>Ver preços em tabela</summary><div class="rolagem"><table><tr><th>Fim do mês</th><th class="d">Preço</th></tr>${c.serie.filter((s, i, l) => i === l.length - 1 || l[i + 1][0].slice(0, 7) !== s[0].slice(0, 7)).slice(-13).reverse().map(s => `<tr><td>${dia(s[0])}</td><td class="d">${rs(s[1])}</td></tr>`).join("")}</table></div></details></section>
  ${f ? `<div class="dupla">${bloco("Receita por trimestre", `12 meses: ${grana(f.receita)}, ${pct(f.cresc_receita, 1)}`, '<div id="g-rec"></div>')}${bloco("Lucro por trimestre", `12 meses: ${grana(f.lucro)}, ${pct(f.cresc_lucro, 1)}`, '<div id="g-luc"></div>')}</div>
  <section class="bloco"><div class="numeros"><div><span>Valor de mercado</span><b>${grana(a.vm)}</b></div><div><span>P/L (anos de lucro)</span><b>${br(a.p_l, 1)}</b></div><div><span>P/VP (sobre patrimônio)</span><b>${br(a.p_vp, 1)}</b></div><div><span>ROE (lucro dos sócios)</span><b>${pct(f.roe)}</b></div><div><span>Margem líquida</span><b>${pct(f.margem)}</b></div><div><span>${f.divida_liq < 0 ? "Caixa líquido" : "Dívida líquida"}</span><b>${a.financeira ? "não se aplica" : grana(f.divida_liq == null ? null : Math.abs(f.divida_liq))}</b></div></div></section>` : bloco("Balanço", "CVM", falhou(a, () => ""))}
  <div class="dupla">${bloco("Contra o setor", d.comparador.grupo ? esc(`Comparada com ${d.comparador.empresas} empresas, ${d.comparador.grupo}`) : "Comparação", falhou(d.comparador, () => `<div class="legenda"><span><i class="q" style="background:var(--s1)"></i>${esc(c.ticker)}</span><span><i class="q" style="background:var(--apagado)"></i>Empresa do meio do grupo</span></div>${comparacao(d.comparador.linhas)}`))}
  ${bloco("Diretores, conselheiros e controladores", "Compras menos vendas na bolsa, por mês", falhou(d.insiders, () => d.insiders.meses.length ? `<div id="g-ins"></div><p class="sub" style="margin-top:8px">Em 6 meses: compraram ${grana(d.insiders.compras)} e venderam ${grana(d.insiders.vendas)}. A própria empresa recomprou ${grana(d.insiders.recompra)} em 12 meses. Vender pode ter motivo pessoal, como partilha ou imposto.</p>` : '<p class="sub">Nada informado nos últimos 12 meses.</p>'))}</div>
  <section class="bloco" id="b-plano">${blocoPlano(c, k, { longo: lg.cor, curto: x.cor })}</section>
  <div class="dupla">${bloco("Fundos com a ação", d.fundos.mes ? `Posição de ${mesAno(d.fundos.mes.slice(0, 4) + "-" + d.fundos.mes.slice(4))}, o último mês sem posições sigilosas` : "Carteiras na CVM", falhou(d.fundos, () => d.fundos.n ? `<p style="margin-bottom:10px"><b>${d.fundos.n} fundos</b>, eram ${d.fundos.n_ant} três meses antes. Quantidade de ações: ${pct(d.fundos.variacao, 1)}.</p><ul class="lista">${d.fundos.top.map(q => `<li style="display:flex;justify-content:space-between;gap:14px"><span>${esc(nomeFundo(q[0]))}</span><b class="num" style="white-space:nowrap">${grana(q[1])}</b></li>`).join("")}</ul>` : '<p class="sub">Nenhum fundo informou esta ação.</p>'))}
  ${bloco("Notícias e comunicados", "Leia antes de decidir", falhou(d.noticias, () => `<ul class="lista">${d.noticias.comunicados.slice(0, 4).map(n => `<li><a href="${url(n[3])}" target="_blank" rel="noopener noreferrer">${esc(n[2] || n[1])}</a><br><span class="sub">${dia(n[0])}, ${esc(n[1])} na CVM</span></li>`).join("")}${d.noticias.noticias.map(n => { const i = n[1].lastIndexOf(" - "); return `<li><a href="${url(n[2])}" target="_blank" rel="noopener noreferrer">${esc(i > 0 ? n[1].slice(0, i) : n[1])}</a><br><span class="sub">${dia(n[0])}${i > 0 ? ", " + esc(n[1].slice(i + 3)) : ""}</span></li>`; }).join("")}</ul>${d.noticias.erro ? `<p class="nota">A busca de notícias falhou: ${esc(d.noticias.erro)}</p>` : d.noticias.comunicados.length + d.noticias.noticias.length ? "" : '<p class="sub">Nada nos últimos dias.</p>'}`))}</div>`;

  let dias = 252;
  desenhar = () => {
    fios();
    graficoPreco($("#g-preco"), c.serie, dias, [{ n: "P/L típico", v: a.preco_tipico }, { n: "Mínima de 3 meses", v: t.min3m }]);
    if (f) for (const [id, i, cor] of [["#g-rec", 1, "var(--s1)"], ["#g-luc", 2, "var(--s1)"]]) colunas($(id), a.trimestres.map(q => ({ r: `${Math.ceil(+q[0].slice(5, 7) / 3)}T${q[0].slice(2, 4)}`, v: q[i] })), cor);
    if ($("#g-quedas")) {
      const h = d.historico, hoje = 100 * (c.preco / Math.max(h.topo[1], c.preco) - 1);
      graficoQuedas($("#g-quedas"), h.serie, hoje);
      colunas($("#g-anos"), h.lucros.map(z => ({ r: String(z[0]), v: z[1] })), "var(--s1)");
    }
    if ($("#g-ins")) colunas($("#g-ins"), d.insiders.meses.map(m => ({ r: mesAno(m[0]), v: m[1] - m[2], dica: `${mesAno(m[0])}<br>Compras: ${grana(m[1])}<br>Vendas: ${grana(m[2])}` })), "var(--pos)");
  };
  desenhar();
  $("#faixa").onclick = e => { const b = e.target.closest("button"); if (!b) return; dias = +b.dataset.d; $$("#faixa button").forEach(q => q.setAttribute("aria-pressed", q === b)); desenhar(); };
  ligarPlano(c, { longo: lg.cor, curto: x.cor });
}
let desenhar = () => {};
const nomeFundo = s => s.replace(/\b(FUNDO DE INVESTIMENTO( FINANCEIRO)?|CLASSE DE INVESTIMENTO( FINANCEIRO)?|RESPONSABILIDADE LIMITADA|RESP LIMITADA|MULTIMERCADO|CR[ÉE]DITO PRIVADO|INVESTIMENTO NO EXTERIOR|(EM|DE) A[ÇC][ÕO]ES|FIF|FIA|CIC)\b/g, "").replace(/\s*-\s*(?=-|$)/g, "").replace(/\s+/g, " ").trim() || s;

function ligarPlano(c, cores) {
  $("#plano").onchange = e => {
    const n = e.target.name, v = n === "prazo" ? e.target.value : numero(e.target.value);
    const lim = { capital: 1e9, max: 100, risco: 100, alvo: 1000 }[n];
    if (n !== "prazo" && !(v > 0 && v <= lim)) { avisar("Use um número maior que zero" + (lim <= 1000 ? ` e até ${lim}.` : ".")); e.target.value = br(plano()[n], 0); return; }
    guarda.gravar("plano", { ...plano(), [n]: v });
    const k = calcular(c); agentesCalculo(c, k);
    $("#b-plano").innerHTML = blocoPlano(c, k, cores); ligarPlano(c, cores); $(`#plano [name=${n}]`).focus();
  };
  $("#plano").onsubmit = e => e.preventDefault();
  const b = $("#copiar"); if (b) b.onclick = async () => {
    const k = calcular(c);
    try { await navigator.clipboard.writeText(`${c.ticker}: compra de ${k.q} ações, limite ${rs(k.preco)}, total ${rs(k.valor)}.${k.lp ? " Prazo: 5 anos ou mais." : ` Proteção ${rs(k.stop)}. Ganho ${rs(k.alvo)}.`}`); b.textContent = "Boleta copiada"; }
    catch { avisar("O navegador não deixou copiar. Selecione o texto da boleta."); }
  };
}

/* --------------------------------------------------------- promissoras */
const FILTROS = [["crescimento_receita_min", "Receita cresceu ao menos (%)", 15], ["crescimento_lucro_min", "Lucro cresceu ao menos (%)", 0], ["roe_min", "ROE mínimo (%)", 12], ["divida_ebitda_max", "Dívida até (x EBITDA)", 2.5], ["pl_max", "P/L até", 25], ["valor_mercado_max_mi", "Valor até (R$ milhões)", 15000], ["liquidez_min_mi", "Giro mínimo (R$ mi por dia)", 1]];
async function promissoras() {
  const v = ++vez; aba("promissoras"); desenhar = () => {}; document.title = "Promissoras · Mesa B3";
  const val = { ...Object.fromEntries(FILTROS.map(f => [f[0], f[2]])), ...guarda.ler("filtro", {}) };
  tela.innerHTML = `<section class="bloco"><div class="cab"><div><h2>Empresas menores em crescimento</h2><p class="sub">Toda a bolsa, filtrada pelos balanços da CVM e pelo preço de agora</p></div></div>
    <form class="campos" id="filtro">${FILTROS.map(([k, n]) => `<label>${n}<input name="${k}" inputmode="decimal" value="${String(val[k]).replace(".", ",")}"></label>`).join("")}<button class="acao">Buscar</button></form><div id="lista"><p class="sub">Lendo os balanços e cotando as aprovadas…</p></div></section>`;
  $("#filtro").onsubmit = e => {
    e.preventDefault();
    const o = {}; for (const [k, , p] of FILTROS) { const n = numero(e.target[k].value); o[k] = isFinite(n) && e.target[k].value.trim() ? n : p; }
    guarda.gravar("filtro", o); promissoras();
  };
  let r; try { r = await api("promissoras", val); } catch (e) { if (v === vez) $("#lista").innerHTML = `<p class="nota">A busca falhou: ${esc(e.message)}. Tente de novo.</p>`; return; }
  if (v !== vez) return;
  const setores = {}; r.boas.forEach(b => { const s = /constru|const\. civil/i.test(b.setor) ? "construção e imóveis" : b.setor; setores[s] = (setores[s] || 0) + 1; });
  const maior = Object.entries(setores).sort((a, b) => b[1] - a[1])[0];
  $("#lista").innerHTML = `<p style="margin-bottom:12px"><b>${r.boas.length} de ${r.vistas} empresas</b> passaram em tudo. É um ponto de partida para estudo.</p>
  ${maior && maior[1] > 2 && maior[1] / r.boas.length > .4 ? `<p class="nota" style="margin-bottom:12px"><b>Lista concentrada:</b> ${maior[1]} de ${r.boas.length} são de ${esc(maior[0])}. Comprar várias não dilui o risco.</p>` : ""}
  ${r.boas.length ? `<div class="rolagem"><table><tr><th>Ação</th><th>12 meses</th><th class="d">Preço</th><th class="d">Receita</th><th class="d">Lucro</th><th class="d">ROE</th><th class="d">Dívida</th><th class="d">P/L</th><th class="d">Valor</th><th></th></tr>${r.boas.map(b => `<tr><td style="min-width:210px"><b>${b.ticker}</b> ${esc(b.nome)}${b.avisos.length ? `<br><span class="sub">⚠ ${esc(b.avisos.join("; "))}</span>` : ""}</td><td>${faisca(b.serie)}</td><td class="d">${rs(b.preco)}</td><td class="d">${pct(b.cresc_receita, 1)}</td><td class="d">${pct(b.cresc_lucro, 1)}</td><td class="d">${pct(b.roe)}</td><td class="d">${b.financeira ? "banco" : br(b.div_ebitda, 1) + "x"}</td><td class="d">${br(b.pl, 1)}</td><td class="d">${grana(b.vm)}</td><td><button class="leve" data-t="${b.ticker}">Analisar</button></td></tr>`).join("")}</table></div>` : `<p class="nota">Nenhuma passou. Afrouxe um filtro, como o P/L ou o crescimento.</p>`}
  ${r.quase.length ? `<details><summary>Bons resultados, mas fora de outro filtro (${r.quase.length})</summary><ul class="lista" style="margin-top:10px">${r.quase.map(q => `<li><b>${q.ticker}</b> ${esc(q.nome)}: ${esc(q.motivos.join(", "))}</li>`).join("")}</ul></details>` : ""}`;
}

/* ------------------------------------------------------------ na baixa */
async function baixa() {
  const v = ++vez; aba("baixa"); desenhar = () => {}; document.title = "Na baixa · Mesa B3";
  tela.innerHTML = `<section class="bloco"><div class="cab"><div><h2>Consolidadas na baixa</h2><p class="sub">Lucro em 90% dos últimos anos, 25% ou mais abaixo do topo e P/L menor que o de costume</p></div></div><div id="lista"><p class="sub">Olhando a bolsa inteira. Leva uns 10 segundos na primeira vez…</p></div></section>`;
  let r; try { r = await api("oportunidades"); } catch (e) { if (v === vez) $("#lista").innerHTML = `<p class="nota">A busca falhou: ${esc(e.message)}. Tente de novo.</p>`; return; }
  if (v !== vez) return;
  $("#lista").innerHTML = `<p style="margin-bottom:12px"><b>${r.boas.length} de ${r.vistas} empresas consolidadas</b> estão nessa condição hoje. ${r.boas.length > r.vistas * .3 ? "São muitas ao mesmo tempo: boa parte da bolsa está barata, não só elas. " : ""}É uma lista para estudar, não para comprar tudo.</p>
  ${r.boas.length ? `<div class="rolagem"><table><tr><th>Ação</th><th>3 anos</th><th class="d">Preço</th><th class="d">Do topo</th><th class="d">P/L</th><th class="d">De costume</th><th class="d">Lucro 12 meses</th><th class="d">Dívida</th><th class="d">Dividendos</th><th class="d">Valor</th><th></th></tr>${r.boas.map(b => `<tr><td style="min-width:210px"><b>${b.ticker}</b> ${esc(b.nome)}${b.avisos.length ? `<br><span class="sub">⚠ ${esc(b.avisos.join("; "))}</span>` : ""}</td><td>${faisca(b.serie)}</td><td class="d">${rs(b.preco)}</td><td class="d">${br(b.queda, 0)}%</td><td class="d">${br(b.pl, 1)}</td><td class="d">${br(b.pl_tipico, 1)}</td><td class="d">${pct(b.cresc_lucro, 1)}</td><td class="d">${b.financeira ? "não se aplica" : b.div_ebitda == null ? "n/d" : br(b.div_ebitda, 1) + "x"}</td><td class="d">${pct(b.dy)}</td><td class="d">${grana(b.vm)}</td><td><button class="leve" data-t="${b.ticker}">Analisar</button></td></tr>`).join("")}</table></div><p class="sub" style="margin-top:10px">Primeiro as que não têm aviso, da maior para a menor.</p>` : '<p class="nota">Nenhuma empresa cumpre as três condições hoje.</p>'}
  <div style="margin-top:22px">${cenarios("oportunidade", r.estudo, r.selic)}</div><details><summary>Ver o estudo que testou essa regra</summary><div style="margin-top:10px">${tabelaEstudo(r.estudo)}</div></details>`;
}

/* --------------------------------------------------- carteira e alertas */
async function carteira() {
  const v = ++vez; aba("carteira"); desenhar = () => {}; document.title = "Carteira · Mesa B3";
  const pos = guarda.ler("carteira", []);
  tela.innerHTML = `<section class="bloco"><div class="cab"><div><h2>Minha carteira</h2><p class="sub">Fica salva só neste navegador. Não vai para o servidor nem para a corretora.</p></div></div>
  <form class="campos" id="nova"><label>Ação<input name="t" list="acoes" required placeholder="PETR4"></label><label>Quantidade<input name="q" inputmode="decimal" required></label><label>Preço médio pago (R$)<input name="pm" inputmode="decimal" required></label><button class="acao">Adicionar</button></form><div id="lista">${pos.length ? '<p class="sub">Buscando preços…</p>' : '<p class="sub">Adicione o que você já tem. O agente Carteira passa a avisar quando uma compra pesar demais.</p>'}</div></section>`;
  $("#nova").onsubmit = e => {
    e.preventDefault(); const t = e.target.t.value.trim().toUpperCase(), q = numero(e.target.q.value), pm = numero(e.target.pm.value);
    if (!/^[A-Z0-9]{4}\d{1,2}$/.test(t) || !(q > 0) || !(pm > 0)) return avisar("Preencha um código como PETR4, a quantidade e o preço pago.");
    guarda.gravar("carteira", [...pos, { t, q, pm }]); carteira();
  };
  if (!pos.length) return;
  let pr; try { pr = (await api("precos", { t: [...new Set(pos.map(p => p.t))].join(",") })).precos; } catch (e) { if (v === vez) $("#lista").innerHTML = `<p class="nota">Os preços não vieram: ${esc(e.message)}.</p>`; return; }
  if (v !== vez) return;
  const L = pos.map((p, i) => ({ ...p, i, agora: typeof pr[p.t] === "number" ? pr[p.t] : null })), total = L.reduce((s, p) => s + (p.agora ?? p.pm) * p.q, 0), custo = L.reduce((s, p) => s + p.pm * p.q, 0);
  const peso = {}; L.forEach(p => peso[p.t] = (peso[p.t] || 0) + 100 * (p.agora ?? p.pm) * p.q / total);
  const max = plano().max, acima = Object.entries(peso).filter(x => x[1] > max);
  $("#lista").innerHTML = `<div class="numeros" style="margin-bottom:16px"><div><span>Valor hoje</span><b>${rs(total)}</b></div><div><span>Resultado</span><b>${rs(total - custo)}</b></div><div><span>Variação</span><b>${pct(100 * (total / custo - 1), 1)}</b></div></div>
  ${acima.length ? `<p class="nota" style="margin-bottom:12px"><b>Acima do seu limite de ${br(max, 0)}% por ação:</b> ${acima.map(x => `${esc(x[0])} (${pct(x[1])})`).join(", ")}.</p>` : ""}
  <div class="rolagem"><table><tr><th>Ação</th><th class="d">Quantidade</th><th class="d">Pago</th><th class="d">Agora</th><th class="d">Resultado</th><th>Peso na carteira</th><th></th></tr>${L.map(p => { const w = 100 * (p.agora ?? p.pm) * p.q / total; return `<tr><td><b>${esc(p.t)}</b></td><td class="d">${br(p.q, 0)}</td><td class="d">${rs(p.pm)}</td><td class="d">${p.agora ? rs(p.agora) : "sem preço"}</td><td class="d">${p.agora ? `${rs((p.agora - p.pm) * p.q)} (${pct(100 * (p.agora / p.pm - 1), 1)})` : "n/d"}</td><td style="min-width:140px"><span class="num">${pct(w)}</span><div class="medidor" style="margin-top:3px"><i style="width:${w}%"></i></div></td><td style="white-space:nowrap"><button class="leve" data-t="${esc(p.t)}">Analisar</button> <button class="leve" data-rm="${p.i}">Remover</button></td></tr>`; }).join("")}</table></div>`;
  $("#lista").onclick = e => { const i = e.target.dataset.rm; if (i != null) { guarda.gravar("carteira", pos.filter((_, j) => j !== +i)); carteira(); } };
}

function criarAlerta(t, tipo, preco) {
  const l = guarda.ler("alertas", []);
  if (!l.some(a => a.t === t && a.tipo === tipo && a.preco === preco)) guarda.gravar("alertas", [...l, { t, tipo, preco }]);
}
async function checar() {
  const l = guarda.ler("alertas", []); if (!l.length) return {};
  const pr = (await api("precos", { t: [...new Set(l.map(a => a.t))].join(",") })).precos;
  // Relê: a pessoa pode ter mexido na lista enquanto os preços vinham.
  const atual = guarda.ler("alertas", []);
  atual.forEach(a => {
    const p = pr[a.t]; if (typeof p !== "number") return;
    const bateu = a.tipo === "abaixo" ? p < a.preco : p > a.preco;
    if (bateu && !a.tocou) avisar(`${a.t} está em ${rs(p)}, ${a.tipo} de ${rs(a.preco)}.`, true);
    a.tocou = bateu;
  });
  guarda.gravar("alertas", atual);
  return pr;
}
async function alertas() {
  const v = ++vez; aba("alertas"); desenhar = () => {}; document.title = "Alertas · Mesa B3";
  tela.innerHTML = `<section class="bloco"><div class="cab"><div><h2>Alertas de preço</h2><p class="sub">Checados a cada 2 minutos enquanto esta página estiver aberta. Ficam salvos só neste navegador.</p></div></div>
  <form class="campos" id="novo"><label>Ação<input name="t" list="acoes" required placeholder="VALE3"></label><label>Avisar quando ficar<select name="tipo"><option value="abaixo">abaixo de</option><option value="acima">acima de</option></select></label><label>Preço (R$)<input name="p" inputmode="decimal" required></label><button class="acao">Criar alerta</button></form><div id="lista"></div></section>`;
  $("#novo").onsubmit = e => {
    e.preventDefault(); const t = e.target.t.value.trim().toUpperCase(), p = numero(e.target.p.value);
    if (!/^[A-Z0-9]{4}\d{1,2}$/.test(t) || !(p > 0)) return avisar("Preencha um código como VALE3 e um preço.");
    criarAlerta(t, e.target.tipo.value, p); alertas();
  };
  let pr = {}, erro; try { pr = await checar(); } catch (e) { erro = e.message; }
  if (v !== vez) return;
  const l = guarda.ler("alertas", []);
  $("#lista").innerHTML = (erro ? `<p class="nota">Os preços não vieram: ${esc(erro)}.</p>` : "") + (l.length ? `<div class="rolagem"><table><tr><th>Alerta</th><th class="d">Agora</th><th>Situação</th><th></th></tr>${l.map((a, i) => `<tr><td><b>${esc(a.t)}</b> ${a.tipo} de ${rs(a.preco)}</td><td class="d">${typeof pr[a.t] === "number" ? rs(pr[a.t]) : esc(pr[a.t]?.erro || "sem preço")}</td><td>${a.tocou ? "✓ atingido" : "aguardando"}</td><td><button class="leve" data-rm="${i}">Remover</button></td></tr>`).join("")}</table></div>` : '<p class="sub">Nenhum alerta ainda. Também dá para digitar “alerta VALE3 abaixo 50” no topo.</p>');
  $("#lista").onclick = e => { const i = e.target.dataset.rm; if (i != null) { guarda.gravar("alertas", l.filter((_, j) => j !== +i)); alertas(); } };
}

/* ------------------------------------------------------------ comandos */
function aba(n) { $$("nav button").forEach(b => b.dataset.tela === n ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")); scrollTo(0, 0); }
function inicio() {
  vez++; aba("analise"); desenhar = () => {}; document.title = "Mesa B3";
  const ult = guarda.ler("ultimas", ["PETR4", "VALE3", "ITUB4", "BBAS3", "WEGE3"]);
  tela.innerHTML = `<section class="bloco vazio"><h1>Digite uma ação e veja 12 agentes cruzarem os dados</h1><p>Eles leem preço, balanços, quedas passadas, fundos, diretores e notícias. Depois mostram dois sinais: um para o longo prazo e um para o curto.</p><div class="fichas">${ult.map(t => `<button class="ficha" data-t="${esc(t)}">${esc(t)}</button>`).join("")}</div></section>`;
}
function rota() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (/^[A-Z0-9]{4}\d{1,2}$/.test(h)) {
    guarda.gravar("ultimas", [h, ...guarda.ler("ultimas", ["PETR4", "VALE3", "ITUB4", "BBAS3", "WEGE3"]).filter(x => x !== h)].slice(0, 6));
    return analisar(h);
  }
  const t = { baixa, promissoras, carteira, alertas }[h];
  t ? t() : inicio();
}
const ir = h => { if (location.hash.slice(1) === h) rota(); else location.hash = h; };
$("#comando").onsubmit = e => {
  e.preventDefault(); const s = $("#entrada").value.trim(), m = s.toLowerCase();
  if (!s) return;
  const al = s.match(/^alerta\s+([a-z0-9]{4}\d{1,2})\s+(abaixo|acima)\s+(?:de\s+)?(?:r\$\s*)?([\d.,]+)$/i);
  const t = s.toUpperCase().match(/\b[A-Z][A-Z0-9]{3}\d{1,2}\b/);
  if (al && numero(al[3]) > 0) { criarAlerta(al[1].toUpperCase(), al[2].toLowerCase(), numero(al[3])); ir("alertas"); }
  else if (/^alerta/.test(m)) { if (/^alertas?$/.test(m)) ir("alertas"); else return avisar("Escreva assim: alerta VALE3 abaixo 50"); }
  else if (/^(na )?baixa$|oportunidade/.test(m)) ir("baixa");
  else if (/promissora/.test(m)) ir("promissoras");
  else if (/^(minha )?carteira/.test(m)) ir("carteira");
  else if (t) ir(t[0]);
  else return avisar("Não entendi. Tente um código como PETR4, “promissoras” ou “alerta VALE3 abaixo 50”.");
  $("#entrada").value = ""; $("#entrada").blur();
};
$("nav").onclick = e => { const n = e.target.dataset.tela; if (n) ir(n === "analise" ? "" : n); };
document.addEventListener("click", e => { const t = e.target.dataset?.t; if (t) ir(t); });
$(".marca").onclick = e => { e.preventDefault(); ir(""); };
addEventListener("hashchange", rota);
let espera; addEventListener("resize", () => { clearTimeout(espera); espera = setTimeout(() => desenhar(), 150); });
const tema = t => { document.documentElement.dataset.tema = t; };
tema(guarda.ler("tema", matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro"));
$("#tema").onclick = () => { const t = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro"; tema(t); guarda.gravar("tema", t); };
api("lista").then(l => {
  $("#acoes").innerHTML = l.acoes.map(a => `<option value="${esc(a[0])}">${esc(a[1])}</option>`).join("");
  const velho = (Date.now() - new Date(l.info.atualizado)) / 864e5 > 10;
  $("#retrato").innerHTML = `Balanços, fundos e diretores lidos na CVM em ${dia(l.info.atualizado)}.${velho ? " <b>Estão desatualizados: rode a atualização.</b>" : ""}`;
}).catch(e => { $("#retrato").textContent = "Lista de ações não carregou: " + e.message + "."; });
setInterval(() => { if (!document.hidden) checar().catch(() => {}); }, 12e4);
checar().catch(() => {});
document.fonts?.ready.then(() => fios());
rota();
