"use strict";
// Gráficos em SVG, sem biblioteca. Cada um recebe um elemento e os dados.
const br = (x, c = 2) => x == null || !isFinite(x) ? "n/d" : x.toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
const pct = (x, s) => x == null ? "n/d" : (s && x > 0 ? "+" : "") + br(x, 1) + "%";
const rs = x => x == null ? "n/d" : (x < 0 ? "-" : "") + "R$ " + br(Math.abs(x));
const grana = x => {
  if (x == null) return "n/d";
  const a = Math.abs(x), s = x < 0 ? "-" : "";
  return s + "R$ " + (a >= 1e9 ? br(a / 1e9, 1) + " bi" : a >= 1e6 ? br(a / 1e6, 1) + " mi" : a >= 1e3 ? br(a / 1e3, 0) + " mil" : br(a, 0));
};
const dia = s => s.split("-").reverse().join("/");
const MESES = "jan fev mar abr mai jun jul ago set out nov dez".split(" ");
const mesAno = s => MESES[+s.slice(5, 7) - 1] + "/" + s.slice(2, 4);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const dica = document.getElementById("dica");
function mostrar(ev, html) {
  dica.innerHTML = html; dica.hidden = false;
  const r = dica.getBoundingClientRect();
  dica.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, ev.clientX + 14)) + "px";
  dica.style.top = Math.max(8, ev.clientY - r.height - 12) + "px";
}
const esconder = () => { dica.hidden = true; };
addEventListener("scroll", esconder, { passive: true });

function escalaY(min, max, n = 4) {
  if (min === max) { min -= 1; max += 1; }
  const bruto = (max - min) / n, p = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map(m => m * p).find(v => v >= bruto);
  const a = Math.floor(min / passo) * passo, b = Math.ceil(max / passo) * passo, t = [];
  for (let v = a; v <= b + passo / 2; v += passo) t.push(Math.abs(v) < passo / 1e6 ? 0 : v);
  return { a, b, t };
}

// Preço, média de 200 dias e linhas de referência
function graficoPreco(el, serie, dias, refs) {
  const mm = []; let soma = 0;
  serie.forEach((x, i) => { soma += x[1]; if (i >= 200) soma -= serie[i - 200][1]; mm.push(i >= 199 ? soma / 200 : null); });
  const de = Math.max(0, serie.length - dias), s = serie.slice(de), m = mm.slice(de);
  const L = Math.max(320, el.clientWidth), A = L < 600 ? 260 : 330, e = 46, d = 12, t = 14, b = 26;
  const vs = s.map(x => x[1]).concat(m.filter(x => x != null)), mn = Math.min(...vs), mx = Math.max(...vs);
  // Uma referência muito distante achataria o preço: ela fica só no texto.
  const ref = refs.filter(r => r.v && r.v > mn - (mx - mn) * .5 && r.v < mx + (mx - mn) * .5);
  const y = escalaY(Math.min(mn, ...ref.map(r => r.v)), Math.max(mx, ...ref.map(r => r.v)));
  const X = i => e + (L - e - d) * i / Math.max(1, s.length - 1), Y = v => t + (A - t - b) * (1 - (v - y.a) / (y.b - y.a));
  const cam = a => { let p = "", n = false; a.forEach((v, i) => { if (v == null) { n = false; return; } p += (n ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); n = true; }); return p; };
  let g = y.t.map(v => `<line x1="${e}" x2="${L - d}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grade)"/><text x="${e - 8}" y="${Y(v) + 4}" text-anchor="end">${br(v, y.b < 10 || (y.t[1] - y.t[0]) % 1 ? 1 : 0)}</text>`).join("");
  const n = L < 600 ? 3 : 6;
  for (let k = 0; k < n; k++) { const i = Math.round((s.length - 1) * k / (n - 1)); g += `<line x1="${X(i)}" x2="${X(i)}" y1="${t}" y2="${A - b}" stroke="var(--grade)"/><text x="${X(i)}" y="${A - 6}" text-anchor="${k === 0 ? "start" : k === n - 1 ? "end" : "middle"}">${mesAno(s[i][0])}</text>`; }
  g += `<path d="${cam(s.map(x => x[1]))}L${X(s.length - 1)} ${A - b}L${X(0)} ${A - b}Z" fill="url(#fundo-azul)"/>`;
  const ys = []; let nomes = "";
  ref.sort((p, q) => q.v - p.v).forEach(r => {
    let yt = Y(r.v) - 6; if (ys.length && yt - ys[ys.length - 1] < 15) yt = ys[ys.length - 1] + 15; ys.push(yt);
    g += `<line x1="${e}" x2="${L - d}" y1="${Y(r.v)}" y2="${Y(r.v)}" stroke="var(--tinta2)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
    nomes += `<text class="v" x="${e + 6}" y="${yt}" style="paint-order:stroke;stroke:var(--papel);stroke-width:5px;stroke-linejoin:round">${r.n}: R$ ${br(r.v)}</text>`;
  });
  g += `<path d="${cam(m)}" fill="none" stroke="var(--s2)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/><path d="${cam(s.map(x => x[1]))}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/>` + nomes;
  g += `<circle cx="${X(s.length - 1)}" cy="${Y(s.at(-1)[1])}" r="5" fill="var(--s1)" stroke="var(--papel)" stroke-width="2"/><g class="mira" visibility="hidden"><line y1="${t}" y2="${A - b}" stroke="var(--tinta2)"/><circle r="5" fill="var(--s1)" stroke="var(--papel)" stroke-width="2"/></g>`;
  el.innerHTML = `<svg class="g" viewBox="0 0 ${L} ${A}" role="img" aria-label="Preço de fechamento de ${dia(s[0][0])} a ${dia(s.at(-1)[0])}, de ${rs(s[0][1])} para ${rs(s.at(-1)[1])}">${g}</svg>`;
  const svg = el.firstChild, mira = svg.querySelector(".mira");
  svg.onpointermove = ev => {
    const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(s.length - 1, Math.round(((ev.clientX - r.left) * L / r.width - e) / (L - e - d) * (s.length - 1))));
    mira.setAttribute("visibility", "visible");
    mira.children[0].setAttribute("x1", X(i)); mira.children[0].setAttribute("x2", X(i));
    mira.children[1].setAttribute("cx", X(i)); mira.children[1].setAttribute("cy", Y(s[i][1]));
    mostrar(ev, `${dia(s[i][0])}<br>Preço: <b>${rs(s[i][1])}</b>${m[i] ? `<br>Média 200 dias: ${rs(m[i])}` : ""}`);
  };
  svg.onpointerleave = () => { mira.setAttribute("visibility", "hidden"); esconder(); };
}

// Colunas a partir do zero, com negativos para baixo. itens: [{r, v, dica}]
function colunas(el, itens, cor, fmt) {
  const L = Math.max(280, el.clientWidth), A = 210, e = 56, d = 6, t = 20, b = 24;
  const vs = itens.map(i => i.v ?? 0), y = escalaY(Math.min(0, ...vs), Math.max(0, ...vs), 3);
  const Y = v => t + (A - t - b) * (1 - (v - y.a) / (y.b - y.a)), banda = (L - e - d) / itens.length, w = Math.min(24, banda * .68);
  const curto = fmt || (v => grana(v).replace("R$ ", ""));
  let g = y.t.map(v => `<line x1="${e}" x2="${L - d}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${v === 0 ? "--apagado" : "--grade"})"/><text x="${e - 6}" y="${Y(v) + 4}" text-anchor="end">${v ? curto(v) : 0}</text>`).join("");
  const pula = Math.ceil(itens.length * 46 / (L - e - d));
  itens.forEach((it, i) => {
    const cx = e + banda * (i + .5), x = cx - w / 2, z = Y(0), v = it.v;
    if (v) {
      const h = Math.abs(Y(v) - z), r = Math.min(4, h, w / 2), c = v < 0 ? "var(--neg)" : cor;
      g += v > 0 ? `<path d="M${x} ${z}V${z - h + r}q0 ${-r} ${r} ${-r}H${x + w - r}q${r} 0 ${r} ${r}V${z}Z" fill="${c}"/>`
        : `<path d="M${x} ${z}V${z + h - r}q0 ${r} ${r} ${r}H${x + w - r}q${r} 0 ${r} ${-r}V${z}Z" fill="${c}"/>`;
    }
    if (i === itens.length - 1 && v != null) g += `<text class="v" x="${Math.min(cx, L - 34)}" y="${v < 0 ? Y(v) + 15 : Y(v) - 6}" text-anchor="middle">${curto(v)}</text>`;
    if ((itens.length - 1 - i) % pula === 0) g += `<text x="${cx}" y="${A - 5}" text-anchor="middle">${it.r}</text>`;
    g += `<rect data-i="${i}" x="${e + banda * i}" y="0" width="${banda}" height="${A - b}" fill="transparent"/>`;
  });
  el.innerHTML = `<svg class="g" viewBox="0 0 ${L} ${A}" role="img" aria-label="${esc(itens.map(i => i.r + " " + (fmt || grana)(i.v ?? 0)).join("; "))}">${g}</svg>`;
  el.firstChild.onpointermove = ev => { const i = ev.target.dataset?.i; if (i == null) return esconder(); mostrar(ev, itens[i].dica || `${itens[i].r}<br><b>${fmt ? "R$ " + fmt(itens[i].v) : grana(itens[i].v)}</b>`); };
  el.firstChild.onpointerleave = esconder;
}

// Barras horizontais em HTML: a empresa e a mediana do grupo
function comparacao(linhas) {
  return linhas.map(l => {
    const f = v => l.pct ? pct(v) : br(v, 1) + "x", M = Math.max(Math.abs(l.eu), Math.abs(l.mediana), .01);
    const barra = (v, cor) => `<div style="display:grid;grid-template-columns:1fr 74px;gap:8px;align-items:center;margin-top:3px"><span style="height:10px"><i style="display:block;height:10px;width:${Math.max(1.5, 100 * Math.abs(v) / M)}%;background:${v < 0 && l.pct ? "var(--neg)" : cor};border-radius:0 4px 4px 0"></i></span><span class="num" style="text-align:right;font-weight:${cor === "var(--s1)" ? 700 : 400}">${f(v)}</span></div>`;
    return `<div style="margin-bottom:13px"><div style="display:flex;justify-content:space-between;gap:8px"><span>${l.nome}</span><span class="sub">${l.posicao}º de ${l.de}</span></div>${barra(l.eu, "var(--s1)")}${barra(l.mediana, "var(--apagado)")}</div>`;
  }).join("");
}

// Rosca de proporções. partes: [[valor, cor]]
function rosca(partes, rotulo) {
  const T = partes.reduce((s, p) => s + p[0], 0) || 1, C = 2 * Math.PI * 50; let k = 0;
  return `<svg class="rosca" viewBox="0 0 120 120" role="img" aria-label="${esc(rotulo)}">${partes.filter(p => p[0]).map(([v, c]) => { const n = C * v / T, h = `<circle cx="60" cy="60" r="50" fill="none" stroke="${c}" stroke-width="15" stroke-dasharray="${Math.max(1, n - 2)} ${C}" stroke-dashoffset="${-k}" transform="rotate(-90 60 60)"/>`; k += n; return h; }).join("")}</svg>`;
}

function faisca(v, L = 96, A = 28) {
  const mn = Math.min(...v), mx = Math.max(...v), p = v.map((x, i) => `${(3 + (L - 6) * i / (v.length - 1)).toFixed(1)},${(3 + (A - 6) * (1 - (x - mn) / (mx - mn || 1))).toFixed(1)}`);
  return `<svg width="${L}" height="${A}" aria-hidden="true"><polyline points="${p.join(" ")}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/></svg>`;
}

// Distância até o topo de 3 anos, mês a mês. serie: [[AAAA-MM, preço, queda %]]
function graficoQuedas(el, serie, agora) {
  const L = Math.max(320, el.clientWidth), A = L < 600 ? 230 : 270, e = 46, d = 12, t = 14, b = 26, n = serie.length;
  const y = escalaY(Math.min(-20, ...serie.map(x => x[2])), 0, 5);
  const X = i => e + (L - e - d) * i / Math.max(1, n - 1), Y = v => t + (A - t - b) * (1 - (v - y.a) / (0 - y.a));
  let g = y.t.filter(v => v <= 0).map(v => `<line x1="${e}" x2="${L - d}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${v === 0 ? "--apagado" : "--grade"})"/><text x="${e - 8}" y="${Y(v) + 4}" text-anchor="end">${br(v, 0)}%</text>`).join("");
  const k = L < 600 ? 4 : 8;
  for (let q = 0; q < k; q++) { const i = Math.round((n - 1) * q / (k - 1)); g += `<text x="${X(i)}" y="${A - 6}" text-anchor="${q === 0 ? "start" : q === k - 1 ? "end" : "middle"}">${serie[i][0].slice(0, 4)}</text>`; }
  const c = serie.map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(x[2]).toFixed(1)).join("");
  g += `<path d="${c}L${X(n - 1)} ${Y(0)}L${X(0)} ${Y(0)}Z" fill="var(--s1)" opacity=".16"/><path d="${c}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round"/>`;
  g += `<line x1="${e}" x2="${L - d}" y1="${Y(agora)}" y2="${Y(agora)}" stroke="var(--tinta2)" stroke-width="1.5" stroke-dasharray="6 4"/><text class="v" x="${L - d - 6}" y="${Y(agora) + (agora > y.a * .85 ? 16 : -7)}" text-anchor="end" style="paint-order:stroke;stroke:var(--papel);stroke-width:5px;stroke-linejoin:round">Hoje: ${pct(agora)}</text>`;
  g += `<circle cx="${X(n - 1)}" cy="${Y(agora)}" r="5" fill="var(--s1)" stroke="var(--papel)" stroke-width="2"/><g class="mira" visibility="hidden"><line y1="${t}" y2="${A - b}" stroke="var(--tinta2)"/></g>`;
  el.innerHTML = `<svg class="g" viewBox="0 0 ${L} ${A}" role="img" aria-label="Distância até o topo de 3 anos desde ${serie[0][0].slice(0, 4)}. Hoje ${pct(agora)}">${g}</svg>`;
  const svg = el.firstChild, mira = svg.querySelector(".mira");
  svg.onpointermove = ev => {
    const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - r.left) * L / r.width - e) / (L - e - d) * (n - 1))));
    mira.setAttribute("visibility", "visible"); mira.firstChild.setAttribute("x1", X(i)); mira.firstChild.setAttribute("x2", X(i));
    mostrar(ev, `${mesAno(serie[i][0])}<br>${serie[i][2] < 0 ? `<b>${pct(serie[i][2])}</b> do topo de 3 anos` : "<b>No topo</b> de 3 anos"}<br>Preço: ${rs(serie[i][1])}`);
  };
  svg.onpointerleave = () => { mira.setAttribute("visibility", "hidden"); esconder(); };
}

// Pontos: P/L na horizontal, ROE na vertical. pontos: [{t, x, y, on, dica}]
function dispersao(el, pts) {
  const L = Math.max(320, el.clientWidth), A = L < 600 ? 300 : 380, e = 44, d = 12, t = 12, b = 40;
  const X = v => e + (L - e - d) * v / 40, Y = v => t + (A - t - b) * (1 - v / 60);
  let g = [0, 10, 20, 30, 40, 50, 60].map(v => `<line x1="${e}" x2="${L - d}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(${v ? "--grade" : "--apagado"})"/><text x="${e - 8}" y="${Y(v) + 4}" text-anchor="end">${v}%</text>`).join("");
  g += [0, 10, 20, 30, 40].map(v => `<text x="${X(v)}" y="${A - 20}" text-anchor="${v === 40 ? "end" : "middle"}">${v}</text>`).join("");
  g += `<text x="${(L + e) / 2}" y="${A - 3}" text-anchor="middle">P/L: anos de lucro para pagar a ação</text><text x="${e + 6}" y="${t + 16}">ROE: retorno dos sócios</text>`;
  const o = [...pts].sort((p, q) => p.on - q.on);
  g += o.map(p => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${p.on ? 6 : 4.5}" fill="var(${p.on ? "--s1" : "--s2"})" fill-opacity="${p.on ? 1 : .75}" stroke="var(--papel)" stroke-width="1.5"/>`).join("");
  el.innerHTML = `<svg class="g" viewBox="0 0 ${L} ${A}" role="img" aria-label="P/L e ROE de ${pts.length} empresas; os números estão no screener">${g}<circle class="alvo" r="9" fill="none" stroke="var(--tinta)" stroke-width="2" visibility="hidden"/></svg>`;
  const svg = el.firstChild, alvo = svg.querySelector(".alvo"); let perto = null;
  const acha = ev => { const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * L / r.width, y = (ev.clientY - r.top) * L / r.width; let m = 22 ** 2; perto = null; o.forEach(p => { const q = (X(p.x) - x) ** 2 + (Y(p.y) - y) ** 2; if (q <= m) { m = q; perto = p; } }); };
  svg.onpointermove = ev => { acha(ev); svg.style.cursor = perto ? "pointer" : ""; alvo.setAttribute("visibility", perto ? "visible" : "hidden"); if (!perto) return esconder(); alvo.setAttribute("cx", X(perto.x)); alvo.setAttribute("cy", Y(perto.y)); mostrar(ev, perto.dica); };
  svg.onpointerleave = () => { alvo.setAttribute("visibility", "hidden"); esconder(); };
  svg.onclick = ev => { acha(ev); if (perto) { esconder(); ir(perto.t); } };
}
