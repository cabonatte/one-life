// One Life · widget para o app Scriptable (iPhone)
// No widget: segure › Editar widget › Script: One Life › Parameter: tarefas, rotina ou gastos
// Funciona nos tamanhos pequeno, médio, grande e na tela bloqueada.
const KEY = "__KEY__";
const API = "__API__";
const APP = "https://cabonatte.github.io/one-life/#hoje";

const param = String(args.widgetParameter || "tarefas").trim().toLowerCase();
let VIEW = param.startsWith("r") ? "rotina" : param.startsWith("g") || param.startsWith("f") ? "gastos" : "tarefas";
let FAM = config.widgetFamily || "large";

const dyn = (l, d) => Color.dynamic(new Color(l), new Color(d));
const C = {
  bg: dyn("#ffffff", "#171615"),
  fg: dyn("#3c3a38", "#e8e3de"),
  muted: dyn("#948f8a", "#9a948e"),
  line: dyn("#e4e0dc", "#34302d"),
  track: dyn("#efebe7", "#2b2725"),
  accent: dyn("#b8706b", "#d48f89"),
  good: dyn("#7f9a86", "#98b39f"),
  water: dyn("#6b93ad", "#86aec6"),
  warn: dyn("#c0904f", "#d6aa6c"),
};

async function load() {
  try {
    const r = new Request(API + "?k=" + encodeURIComponent(KEY) + "&v=" + VIEW);
    r.timeoutInterval = 15;
    const d = await r.loadJSON();
    if (d && !d.error) Keychain.set("onelife-w-" + VIEW, JSON.stringify(d));
    return d;
  } catch (e) {
    if (Keychain.contains("onelife-w-" + VIEW)) { const d = JSON.parse(Keychain.get("onelife-w-" + VIEW)); d.offline = true; return d; }
    return { error: "Sem conexão" };
  }
}

let TITLE = VIEW === "rotina" ? "Rotina" : VIEW === "gastos" ? "Gastos" : "Tarefas";
const ordered = (d) => (d.items || []).filter((x) => !x.done).concat((d.items || []).filter((x) => x.done));

function ring(done, total, size) {
  const c = new DrawContext(); c.size = new Size(size, size); c.opaque = false; c.respectScreenScale = true;
  const lw = size * 0.11, r = (size - lw) / 2, cx = size / 2, cy = size / 2;
  c.setStrokeColor(new Color("#ffffff", 0.25)); c.setLineWidth(lw);
  c.strokeEllipse(new Rect(lw / 2, lw / 2, size - lw, size - lw));
  const p = total ? Math.min(1, done / total) : 0;
  if (p > 0) {
    const path = new Path(), steps = Math.max(2, Math.round(80 * p)), pts = [];
    for (let i = 0; i <= steps; i++) { const a = -Math.PI / 2 + 2 * Math.PI * p * (i / steps); pts.push(new Point(cx + r * Math.cos(a), cy + r * Math.sin(a))); }
    path.addLines(pts); c.addPath(path); c.setStrokeColor(Color.white()); c.setLineWidth(lw); c.strokePath();
  }
  return c.getImage();
}

function bar(stack, pct, w, h, color) {
  const c = new DrawContext(); c.size = new Size(w, h); c.opaque = false; c.respectScreenScale = true;
  const bg = new Path(); bg.addRoundedRect(new Rect(0, 0, w, h), h / 2, h / 2); c.addPath(bg); c.setFillColor(new Color("#948f8a", 0.22)); c.fillPath();
  const fw = Math.max(pct > 0 ? h : 0, w * Math.min(1, pct));
  if (fw > 0) { const f = new Path(); f.addRoundedRect(new Rect(0, 0, fw, h), h / 2, h / 2); c.addPath(f); c.setFillColor(color); c.fillPath(); }
  const img = stack.addImage(c.getImage()); img.imageSize = new Size(w, h);
}

function row(stack, it, fs) {
  const r = stack.addStack(); r.layoutHorizontally(); r.centerAlignContent(); r.spacing = 7;
  const sym = SFSymbol.named(it.done ? "checkmark.circle.fill" : "circle"); sym.applyFont(Font.systemFont(fs + 2));
  const im = r.addImage(sym.image); im.imageSize = new Size(fs + 3, fs + 3); im.tintColor = it.done ? C.good : C.muted;
  if (it.time) { const t = r.addText(it.time); t.font = Font.mediumMonospacedSystemFont(fs - 2); t.textColor = C.muted; }
  if (it.star) { const s = r.addText("★"); s.font = Font.systemFont(fs - 1); s.textColor = C.accent; }
  const tx = r.addText(it.t || ""); tx.font = Font.systemFont(fs); tx.lineLimit = 1; tx.textColor = it.done ? C.muted : C.fg;
  r.addSpacer();
}

function header(w, d, small) {
  const h = w.addStack(); h.layoutHorizontally(); h.centerAlignContent();
  const t = h.addText(small ? TITLE.toUpperCase() : TITLE.toUpperCase() + "  ·  " + (d.label || ""));
  t.font = Font.semiboldSystemFont(small ? 10 : 11); t.textColor = C.accent;
  h.addSpacer();
  const n = h.addText((d.done || 0) + "/" + (d.total || 0)); n.font = Font.mediumMonospacedSystemFont(small ? 11 : 12); n.textColor = C.muted;
}

function empty(w, d) {
  const msg = d.error ? d.error : d.stale ? "Abra o One Life para atualizar" : VIEW === "rotina" ? "Sem rotina hoje" : "Nenhuma tarefa hoje ✨";
  const t = w.addText(msg); t.font = Font.systemFont(13); t.textColor = C.muted;
}

// ---------- gastos (Billbot) ----------
const brl = (v) => "R$ " + Math.round(v || 0).toLocaleString("pt-BR");
const pcol = (p) => (p > 100 ? C.accent : p >= 85 ? C.warn : C.good);
function gastos(w, d) {
  const bp = d.bTotal ? Math.round((d.bUsed / d.bTotal) * 100) : 0, over = (d.cats || []).filter((c) => c.p > 100);
  const mon = (d.label || "").slice(0, 3).toLowerCase();
  if (FAM === "accessoryInline") { w.addText(d.error && !d.used ? "One Life" : brl(d.used) + (d.bTotal ? " · " + bp + "% do budget" : "")); return w; }
  if (FAM === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true; w.backgroundImage = ring(d.bUsed || 0, d.bTotal || 0, 64);
    const v = w.addStack(); v.layoutVertically(); v.centerAlignContent();
    const n = v.addText(bp + "%"); n.font = Font.semiboldRoundedSystemFont(14); n.centerAlignText();
    const l = v.addText("budget"); l.font = Font.systemFont(8); l.centerAlignText(); return w;
  }
  if (FAM === "accessoryRectangular") {
    const h = w.addText("Gastos " + mon + " · " + brl(d.used)); h.font = Font.semiboldSystemFont(13); h.lineLimit = 1;
    if (d.bTotal) { const b = w.addText("Budget " + bp + "%" + (over.length ? " · " + over.length + " estourou" : "")); b.font = Font.systemFont(12); }
    const top = over[0] || (d.cats || [])[0]; if (top) { const t = w.addText(top.n + " " + top.p + "%"); t.font = Font.systemFont(12); t.lineLimit = 1; }
    return w;
  }
  w.backgroundColor = C.bg;
  const small = FAM === "small", large = FAM === "large" || FAM === "extraLarge";
  w.setPadding(small ? 14 : 16, small ? 14 : 16, small ? 12 : 14, small ? 14 : 16);
  const hd = w.addStack(); hd.layoutHorizontally(); hd.centerAlignContent();
  const ht = hd.addText(small ? "GASTOS · " + mon.toUpperCase() : "GASTOS DE " + (d.label || "").toUpperCase()); ht.font = Font.semiboldSystemFont(small ? 10 : 11); ht.textColor = C.accent;
  hd.addSpacer();
  if (d.stale && !d.used) { w.addSpacer(8); const e = w.addText(d.error || "Sem dados do Billbot ainda"); e.font = Font.systemFont(12); e.textColor = C.muted; w.addSpacer(); return w; }
  const summary = (st, bw) => {
    st.layoutVertically();
    const big = st.addText(brl(d.used)); big.font = Font.semiboldRoundedSystemFont(small ? 24 : large ? 30 : 26); big.textColor = C.fg; big.minimumScaleFactor = 0.6; big.lineLimit = 1;
    const sub = st.addText("gastos no mês"); sub.font = Font.systemFont(10); sub.textColor = C.muted;
    if (d.bTotal) {
      st.addSpacer(small ? 8 : 10);
      const bl = st.addText(brl(d.bUsed) + " de " + brl(d.bTotal) + " · " + bp + "%"); bl.font = Font.systemFont(10); bl.textColor = C.muted; bl.lineLimit = 1; bl.minimumScaleFactor = 0.7;
      st.addSpacer(4); bar(st, bp / 100, bw, 7, pcol(bp));
    }
    st.addSpacer(small ? 8 : 6);
    const al = st.addText(over.length ? "⚠ " + over[0].n + " " + over[0].p + "%" + (over.length > 1 ? " +" + (over.length - 1) : "") : "✓ tudo dentro do budget");
    al.font = Font.mediumSystemFont(10); al.textColor = over.length ? C.accent : C.good; al.lineLimit = 1;
  };
  const catRow = (st, c, bw) => {
    const r = st.addStack(); r.layoutVertically(); r.spacing = 3;
    const l = r.addStack(); l.layoutHorizontally();
    const n = l.addText(c.n); n.font = Font.mediumSystemFont(11); n.textColor = C.fg; n.lineLimit = 1;
    l.addSpacer();
    const p = l.addText((large ? brl(c.used) + " / " + brl(c.budget) + " · " : "") + c.p + "%"); p.font = Font.mediumMonospacedSystemFont(10); p.textColor = c.p > 100 ? C.accent : C.muted;
    bar(r, c.p / 100, bw, 5, pcol(c.p));
  };
  w.addSpacer(small ? 4 : 6);
  if (small) { summary(w.addStack(), 130); w.addSpacer(); return w; }
  if (large) {
    summary(w.addStack(), 300); w.addSpacer(12);
    const box = w.addStack(); box.layoutVertically(); box.spacing = 9;
    (d.cats || []).slice(0, 7).forEach((c) => catRow(box, c, 300));
    if ((d.nob || []).length) { w.addSpacer(8); const nb = w.addText("Sem budget: " + d.nob.map((c) => c.n + " " + brl(c.used)).join(" · ")); nb.font = Font.systemFont(9); nb.textColor = C.muted; nb.lineLimit = 1; }
    w.addSpacer(); return w;
  }
  const row2 = w.addStack(); row2.layoutHorizontally(); row2.spacing = 16;
  const left = row2.addStack(); left.size = new Size(132, 0); summary(left, 132);
  const right = row2.addStack(); right.layoutVertically(); right.spacing = 7;
  (d.cats || []).slice(0, 3).forEach((c) => catRow(right, c, 150));
  w.addSpacer(); return w;
}

async function build() {
  const d = await load();
  const w = new ListWidget(); w.url = APP; w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  if (VIEW === "gastos") { w.url = "https://cabonatte.github.io/one-life/#painel"; return gastos(w, d); }

  if (FAM === "accessoryInline") {
    w.addText(d.error ? "One Life" : (VIEW === "rotina" ? "◎ Rotina " : "✓ Tarefas ") + (d.done || 0) + "/" + (d.total || 0));
    return w;
  }
  if (FAM === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    w.backgroundImage = ring(d.done || 0, d.total || 0, 64);
    const v = w.addStack(); v.layoutVertically(); v.centerAlignContent();
    const n = v.addText((d.done || 0) + "/" + (d.total || 0)); n.font = Font.semiboldRoundedSystemFont(14); n.centerAlignText();
    const l = v.addText(VIEW === "rotina" ? "rotina" : "tarefas"); l.font = Font.systemFont(8); l.centerAlignText();
    return w;
  }
  if (FAM === "accessoryRectangular") {
    const h = w.addText(TITLE + " " + (d.done || 0) + "/" + (d.total || 0)); h.font = Font.semiboldSystemFont(13);
    const open = (d.items || []).filter((x) => !x.done).slice(0, 2);
    if (!open.length) { const t = w.addText(d.total ? "Tudo feito ✓" : "Nada para hoje"); t.font = Font.systemFont(12); }
    open.forEach((it) => { const t = w.addText("○ " + (it.time ? it.time + " " : "") + it.t); t.font = Font.systemFont(12); t.lineLimit = 1; });
    return w;
  }

  // tela de início
  w.backgroundColor = C.bg;
  const small = FAM === "small", large = FAM === "large" || FAM === "extraLarge";
  w.setPadding(small ? 14 : 16, small ? 14 : 16, small ? 12 : 14, small ? 14 : 16);
  header(w, d, small);
  w.addSpacer(small ? 6 : 8);
  const its = ordered(d);
  if (!its.length) empty(w, d);
  const max = small ? 4 : large ? 11 : 4, fs = small ? 12 : 13;
  const box = w.addStack(); box.layoutVertically(); box.spacing = small ? 5 : large ? 7 : 5;
  its.slice(0, max).forEach((it) => row(box, it, fs));
  if (its.length > max) { const m = w.addText("+" + (its.length - max) + " no One Life"); m.font = Font.systemFont(10); m.textColor = C.muted; }
  w.addSpacer();
  if (VIEW === "rotina" && d.water && !small) {
    const s = w.addStack(); s.layoutHorizontally(); s.centerAlignContent(); s.spacing = 8;
    const ml = d.water[0] || 0, g = d.water[1] || 2500;
    const t = s.addText("💧 " + (ml / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " / " + (g / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " L");
    t.font = Font.systemFont(11); t.textColor = C.muted;
    bar(s, ml / g, large ? 150 : 120, 6, C.water);
  }
  if (d.offline || d.stale) { const o = w.addText(d.offline ? "sem conexão · último dado salvo" : "abra o One Life para atualizar"); o.font = Font.systemFont(9); o.textColor = C.muted; }
  return w;
}

let SKIP = false;
if (!config.runsInWidget) {
  // pré-visualização dentro do Scriptable: escolha o que ver (no widget, quem escolhe é o Parameter)
  const a = new Alert(); a.title = "One Life"; a.message = "O que você quer pré-visualizar? No widget da tela de início, escolha pelo Parameter: tarefas, rotina ou gastos.";
  ["Tarefas", "Rotina", "Gastos"].forEach((x) => a.addAction(x)); a.addCancelAction("Cancelar");
  const i = await a.presentSheet();
  if (i < 0) SKIP = true;
  else {
    VIEW = ["tarefas", "rotina", "gastos"][i]; TITLE = ["Tarefas", "Rotina", "Gastos"][i];
    const b = new Alert(); b.title = "Tamanho"; ["Pequeno", "Médio", "Grande"].forEach((x) => b.addAction(x));
    const j = await b.presentSheet(); FAM = ["small", "medium", "large"][Math.max(0, j)];
  }
}
const widget = SKIP ? null : await build();
if (SKIP) { /* cancelado */ }
else if (config.runsInWidget) Script.setWidget(widget);
else if (FAM === "small") await widget.presentSmall();
else if (FAM === "medium") await widget.presentMedium();
else await widget.presentLarge();
Script.complete();
