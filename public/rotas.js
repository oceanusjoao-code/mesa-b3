"use strict";
/* ------------------------------------------------------------ comandos */
function aba(n) { $$("nav button").forEach(b => b.dataset.tela === n ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")); mostraLado(""); aoFavoritar = () => {}; scrollTo(0, 0); $("nav [aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" }); }
// Coluna creme com os números do momento. Vazia, ela some.
function mostraLado(h) { const l = $("#lado"); l.hidden = !h; l.innerHTML = h ? `<div class="ladodentro">${h}</div>` : ""; }
$("#lado").addEventListener("click", e => { const s = e.target.closest("[data-s]")?.dataset.s; if (s) $("#s-" + s)?.scrollIntoView(); });
function rota() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (/^[A-Z0-9]{4}\d{1,2}$/.test(h)) {
    guarda.gravar("ultimas", [h, ...guarda.ler("ultimas", ULTIMAS).filter(x => x !== h)].slice(0, 6));
    return analisar(h);
  }
  const t = { favoritas, baixa, promissoras, carteira, alertas, screener, comparador, perfil: perfilTela }[h];
  t ? t() : painel();
}
const ir = h => { if (location.hash.slice(1) === h) rota(); else location.hash = h; };
$("#comando").onsubmit = async e => {
  e.preventDefault(); const s = $("#entrada").value.trim(), m = s.toLowerCase();
  if (!s) return;
  fecharBusca();
  const al = s.match(/^alerta\s+([a-z0-9]{4}\d{1,2})\s+(abaixo|acima)\s+(?:de\s+)?(?:r\$\s*)?([\d.,]+)$/i);
  const t = s.toUpperCase().match(/\b[A-Z][A-Z0-9]{3}\d{1,2}\b/);
  if (al && numero(al[3]) > 0) { criarAlerta(al[1].toUpperCase(), al[2].toLowerCase(), numero(al[3])); ir("alertas"); }
  else if (/^alerta/.test(m)) { if (/^alertas?$/.test(m)) ir("alertas"); else return avisar("Escreva assim: alerta VALE3 abaixo 50"); }
  else if (/^(na )?baixa$|oportunidade/.test(m)) ir("baixa");
  else if (/promissora/.test(m)) ir("promissoras");
  else if (/^(minhas )?favorit/.test(m)) ir("favoritas");
  else if (/^(minha )?carteira/.test(m)) ir("carteira");
  else if (/^(screener|comparador|perfil|mercado)$/.test(m)) ir(m === "mercado" ? "" : m);
  else if (t) ir(t[0]);
  else {
    const n = acharAcao(s, await bolsa().catch(() => null));
    if (!n) return avisar("Não achei. Digite o código, como PETR4, ou o nome da empresa, como Renner.");
    ir(n);
  }
  $("#entrada").value = ""; $("#entrada").blur();
};
$("nav").onclick = e => { const n = e.target.closest("[data-tela]")?.dataset.tela; if (n != null) ir(n); };
document.addEventListener("click", e => { const t = e.target.closest?.("[data-t]")?.dataset.t; if (t) ir(t); });
$(".marca").onclick = e => { e.preventDefault(); ir(""); };
addEventListener("hashchange", rota);
let espera; addEventListener("resize", () => { clearTimeout(espera); espera = setTimeout(() => desenhar(), 150); });
const tema = t => { document.documentElement.dataset.tema = t; };
tema(guarda.ler("visual2", "claro"));
$("#tema").onclick = () => { const t = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro"; tema(t); guarda.gravar("visual2", t); };
api("lista").then(l => {
  $("#acoes").innerHTML = l.acoes.map(a => `<option value="${esc(a[0])}">${esc(a[1])}</option>`).join("");
  const velho = (Date.now() - new Date(l.info.atualizado)) / 864e5 > 10;
  $("#retrato").innerHTML = `Balanços, fundos e diretores lidos na CVM em ${dia(l.info.atualizado)}.${velho ? " <b>Estão desatualizados: rode a atualização.</b>" : ""}`;
}).catch(e => { $("#retrato").textContent = "Lista de ações não carregou: " + e.message + "."; });
setInterval(() => { if (!document.hidden) checar().catch(() => {}); }, 12e4);
checar().catch(() => {});
document.fonts?.ready.then(() => fios());
rota();
