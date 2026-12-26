"use strict";
/* Favoritas: a estrela em toda lista, a busca, a tela e o quadro da tela inicial. */
const estrela = t => `<button type="button" class="estrela" data-fav="${esc(t)}" aria-pressed="${favs().includes(t)}" aria-label="Favoritar ${esc(t)}" title="Favoritar">★</button>`;
const doDia = v => v == null ? "" : `<span class="num ${cor(v)}">${v > 0 ? "↑" : v < 0 ? "↓" : ""} ${br(Math.abs(v), 1)}%</span>`;
let aoFavoritar = () => {}; // a tela inicial usa para redesenhar o quadro
document.addEventListener("click", e => {
  const t = e.target.closest?.("[data-fav]")?.dataset.fav; if (!t) return;
  const s = alternar(t);
  $$("[data-fav]").filter(b => b.dataset.fav === t).forEach(b => { b.setAttribute("aria-pressed", s); if (b.id === "fav") b.textContent = s ? "★ Favorita" : "☆ Favoritar"; });
  aoFavoritar();
});

// Dados das favoritas. BDR e afins não estão no retrato da bolsa: vem só o preço.
async function dadosFavoritas() {
  const l = favs(), r = await bolsa(), fora = l.filter(t => !r.por[t]);
  const pr = fora.length ? (await api("precos", { t: fora.join(",") }).catch(() => ({ precos: {} }))).precos : {};
  return { r, l: l.map(t => r.por[t] || { t, nome: "Sem balanço na CVM", preco: typeof pr[t] === "number" ? pr[t] : null }) };
}

async function favoritas() {
  const v = ++vez; aba("favoritas"); desenhar = () => {}; document.title = "Favoritas · Marcos investimentos";
  tela.innerHTML = `<section class="bloco"><div class="cab"><div><h2>Minhas favoritas</h2><p class="sub" id="quando">Ficam salvas só neste aparelho</p></div></div>
    <form class="linha" id="favoritar" style="margin-bottom:14px"><input name="t" list="acoes" placeholder="ITUB4 ou Itaú" aria-label="Ação para favoritar"><button class="acao">Adicionar</button></form><div id="lista">${carregando("Buscando os preços…")}</div></section>`;
  const pinta = async () => {
    if (!favs().length) { $("#lista").innerHTML = `<div class="vazio"><h1 style="font-size:24px">Nenhuma favorita ainda</h1><p>Toque na estrela ao lado de uma empresa, em qualquer lista ou na página dela. Ela passa a aparecer aqui, na busca e na tela inicial.</p><button class="acao" data-ir="screener">Procurar no screener</button></div>`; return; }
    let d; try { d = await dadosFavoritas(); } catch (e) { if (v === vez) $("#lista").innerHTML = `<p class="nota">Os preços não vieram: ${esc(e.message)}. Tento de novo em 3 minutos.</p>`; return; }
    if (v !== vez) return;
    $("#quando").textContent = `Preços de ${d.r.quando || dia(d.r.feito)}. Atualizam a cada 3 minutos com a página aberta. A lista fica salva só neste aparelho.`;
    const n = (x, f) => x == null ? '<span class="sub">n/d</span>' : f(x);
    $("#lista").innerHTML = `<div class="rolagem"><table><tr><th>Ação</th><th class="d">Preço</th><th class="d">No dia</th><th class="d">12 meses</th><th class="d">Do topo</th><th class="d">P/L</th><th class="d">De costume</th><th class="d">Dividendos</th><th>Sinal de longo prazo</th><th></th></tr>${d.l.map(a => `<tr><td style="min-width:200px"><span class="comestrela">${estrela(a.t)}<span><b>${esc(a.t)}</b> ${esc(a.nome)}</span></span></td><td class="d"><b>${n(a.preco, rs)}</b></td><td class="d">${n(a.dia, doDia)}</td><td class="d ${cor(a.var12)}">${n(a.var12, x => pct(x, 1))}</td><td class="d">${n(a.queda, x => pct(x))}</td><td class="d">${n(a.p_l, n1)}</td><td class="d">${n(a.pl_tipico, n1)}</td><td class="d">${n(a.dy, x => pct(x))}</td><td>${selo(a.sinal)}</td><td style="white-space:nowrap"><button class="acao curto" data-t="${esc(a.t)}">Analisar</button> <button class="leve" data-avisar="${esc(a.t)}">Criar alerta</button></td></tr>`).join("")}</table></div>`;
  };
  $("#favoritar").onsubmit = async e => {
    e.preventDefault(); const c = e.target.t, t = acharAcao(c.value, await bolsa().catch(() => null)); if (v !== vez) return;
    if (!t) return avisar("Não achei. Digite o código, como PETR4, ou o nome da empresa, como Renner.");
    if (favs().includes(t)) return avisar(`${t} já está nas favoritas.`);
    const r = await bolsa().catch(() => null);
    if (r && !r.por[t]) { const p = await api("precos", { t }).catch(() => null); if (typeof p?.precos[t] !== "number") return avisar(`Não achei ${t} na B3.`); }
    if (v !== vez) return;
    alternar(t); c.value = ""; pinta();
  };
  $("#lista").onclick = e => { const t = e.target.dataset.avisar; if (t) { guarda.gravar("alerta_t", t); ir("alertas"); } };
  const relogio = setInterval(() => { if (v !== vez) clearInterval(relogio); else if (!document.hidden) pinta(); }, 185e3);
  pinta();
}

// Quadro da tela inicial
function quadroFavoritas() {
  const v = vez;
  const pinta = async () => {
    const el = $("#minhas"); if (!el) return;
    if (!favs().length) { el.innerHTML = `<p class="sub">Toque na estrela de uma empresa para acompanhar o preço dela aqui.</p>`; return; }
    const d = await dadosFavoritas().catch(() => null); if (!d || v !== vez || !$("#minhas")) return;
    el.innerHTML = `<div class="favs">${d.l.slice(0, 8).map(a => `<div class="favo">${estrela(a.t)}<button data-t="${esc(a.t)}"><b>${esc(a.t)}</b><small>${esc(a.nome)}</small></button><span><b class="num">${a.preco == null ? "n/d" : rs(a.preco)}</b>${doDia(a.dia)}</span></div>`).join("")}</div>`;
  };
  aoFavoritar = pinta; pinta();
}

/* --------------------------------------------------------------- busca */
const campo = $("#entrada"), sug = $("#sugestoes");
const fecharBusca = () => { sug.hidden = true; campo.setAttribute("aria-expanded", "false"); };
let _digitou = 0;
async function abrirBusca() {
  const q = campo.value.trim(), eu = ++_digitou;
  const linha = a => `<div class="sug">${estrela(a.t)}<button type="button" data-t="${esc(a.t)}"><b>${esc(a.t)}</b> <span>${esc(a.nome || "")}</span></button><span class="sugp">${a.preco == null ? "" : `<b class="num">${rs(a.preco)}</b>`}${doDia(a.dia)}</span></div>`;
  const monta = r => {
    const de = t => r?.por[t] || { t }, limpa = x => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (q) {
      const k = limpa(q), nota = a => (limpa(a.t).startsWith(k) ? 2 : 0) + (limpa(a.nome).startsWith(k) ? 2 : 0) + (favs().includes(a.t) ? 1 : 0);
      const l = r ? r.acoes.filter(a => limpa(a.t).includes(k) || limpa(a.nome).includes(k) || limpa(a.razao).includes(k)).sort((a, b) => nota(b) - nota(a) || b.giro - a.giro).slice(0, 8) : [];
      sug.innerHTML = l.length ? l.map(linha).join("") : `<p class="sub">${r ? "Nenhuma empresa com esse nome. Se for um BDR, digite o código e toque em Analisar." : "Procurando…"}</p>`;
    } else {
      const f = favs(), u = guarda.ler("ultimas", ULTIMAS).filter(t => !f.includes(t)).slice(0, 5);
      sug.innerHTML = `<h2>Favoritas ${f.length ? '<button type="button" class="leve" data-ir="favoritas">Ver todas</button>' : ""}</h2>${f.length ? f.slice(0, 8).map(t => linha(de(t))).join("") : '<p class="sub">Toque na estrela de uma empresa para ela ficar aqui.</p>'}${u.length ? `<h2>Vistas por último</h2>${u.map(t => linha(de(t))).join("")}` : ""}`;
    }
  };
  sug.hidden = false; campo.setAttribute("aria-expanded", "true");
  if (!_bolsa) monta(null);
  const r = await bolsa().catch(() => null);
  if (eu === _digitou && !sug.hidden) monta(r);
}
campo.addEventListener("focus", abrirBusca);
campo.addEventListener("click", () => { if (sug.hidden) abrirBusca(); });
campo.addEventListener("input", abrirBusca);
$(".busca").addEventListener("keydown", e => {
  if (e.key === "Escape") { fecharBusca(); return; }
  if (sug.hidden || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
  e.preventDefault();
  const l = [campo, ...$$(".sug [data-t]", sug)], i = l.indexOf(document.activeElement);
  l[Math.max(0, Math.min(l.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))].focus({ preventScroll: false });
});
$(".busca").addEventListener("focusout", e => { if (e.relatedTarget && !$(".busca").contains(e.relatedTarget)) fecharBusca(); });
document.addEventListener("pointerdown", e => { if (!e.target.closest(".busca")) fecharBusca(); });
sug.addEventListener("click", e => { if (e.target.closest("[data-t],[data-ir]")) { campo.value = ""; fecharBusca(); } });
