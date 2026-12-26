// One Life Sync · tarefas de hoje e amanhã ⇄ lista "One Life" do app Lembretes
// Rode pelo app Atalhos (automação "Ao fechar o Lembretes" + alguns horários) ou toque para rodar agora.
// • tarefas do One Life viram lembretes; concluir de um lado conclui do outro
// • lembrete novo criado na lista "One Life" (até pela Siri) vira tarefa no One Life
const KEY = "__KEY__";
const API = "__API__";
const LIST = "One Life";
const TAG = "One Life · #";

const fm = FileManager.local();
const STATE = fm.joinPath(fm.documentsDirectory(), "onelife-sync.json");
const state = fm.fileExists(STATE) ? JSON.parse(fm.readString(STATE)) : { last: {} };

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const hm = (d) => pad(d.getHours()) + ":" + pad(d.getMinutes());
function parseTime(s) {
  const m = String(s || "").trim().toLowerCase().match(/^(\d{1,2})(?:\s*[:h]\s*(\d{2}))?\s*h?$/);
  if (!m || +m[1] > 23) return null;
  return [+m[1], m[2] ? +m[2] : 0];
}
function dueOf(date, time) {
  const [y, mo, d] = date.split("-").map(Number), t = parseTime(time);
  return { due: new Date(y, mo - 1, d, t ? t[0] : 9, t ? t[1] : 0), withTime: !!t };
}
const tagOf = (r) => { const m = String(r.notes || "").match(/One Life · #(\S+)/); return m ? m[1] : null; };
const newId = () => "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

async function call(method, body) {
  const r = new Request(API + "?k=" + encodeURIComponent(KEY)); r.method = method; r.timeoutInterval = 20;
  if (body) { r.headers = { "Content-Type": "application/json" }; r.body = JSON.stringify(body); }
  const j = await r.loadJSON();
  if (j && j.error) throw new Error(j.error);
  return j;
}
async function listCal() {
  try { return await Calendar.forRemindersByTitle(LIST); } catch (e) { return await Calendar.createForReminders(LIST); }
}

async function run() {
  const data = await call("GET");
  const cal = await listCal();
  const rems = await Reminder.all([cal]);
  const byTag = {}; rems.forEach((r) => { const t = tagOf(r); if (t) (byTag[t] = byTag[t] || []).push(r); });
  const ids = new Set(data.tasks.map((t) => t.id));
  const out = { done: [], add: [] }, last = state.last || {}, next = {};
  let criados = 0, concluidos = 0, removidos = 0;

  // 1) One Life → Lembretes (e conclusões feitas no Lembretes → One Life)
  for (const t of data.tasks) {
    const list = byTag[t.id] || [], r = list[0];
    list.slice(1).forEach((x) => { x.remove(); removidos++; });
    if (!r) {
      if (t.done) { next[t.id] = true; continue; }
      const n = new Reminder(); n.calendar = cal; n.title = t.t; n.notes = TAG + t.id;
      const { due, withTime } = dueOf(t.date, t.time); n.dueDate = due; n.dueDateIncludesTime = withTime;
      if (t.star) n.priority = 1;
      n.save(); criados++; next[t.id] = false; continue;
    }
    let rDone = !!r.isCompleted;
    if (rDone !== !!t.done) {
      if (last[t.id] !== undefined && rDone !== last[t.id]) { out.done.push({ id: t.id, done: rDone }); }
      else { r.isCompleted = !!t.done; rDone = !!t.done; concluidos++; }
    }
    if (r.title !== t.t) r.title = t.t;
    const { due, withTime } = dueOf(t.date, t.time);
    if (!r.dueDate || ymd(r.dueDate) !== t.date || (withTime && hm(r.dueDate) !== hm(due))) { r.dueDate = due; r.dueDateIncludesTime = withTime; }
    r.priority = t.star ? 1 : 0;
    r.save(); next[t.id] = rDone;
  }

  // 2) lembretes ligados a tarefas que saíram de hoje/amanhã (mudaram de dia ou foram apagadas)
  const lim = data.tomorrow;
  for (const r of rems) {
    const id = tagOf(r); if (!id || ids.has(id) || r.isCompleted) continue;
    const d = r.dueDate ? ymd(r.dueDate) : null;
    if (!d || d <= lim) { r.remove(); removidos++; }
  }

  // 3) lembretes novos criados na lista (sem marca) → tarefa nova no One Life
  for (const r of rems) {
    if (tagOf(r) || r.isCompleted || !String(r.title || "").trim()) continue;
    const id = newId(), d = r.dueDate || new Date();
    out.add.push({ id, t: r.title.trim(), date: ymd(d), time: r.dueDate && r.dueDateIncludesTime ? hm(r.dueDate) : "" });
    r.notes = (r.notes ? r.notes + "\n" : "") + TAG + id; r.save(); next[id] = false;
  }

  if (out.done.length || out.add.length) await call("POST", out);
  state.last = next; state.at = new Date().toISOString();
  fm.writeString(STATE, JSON.stringify(state));
  return { criados, concluidos, removidos, enviados: out.done.length, novas: out.add.length };
}

let msg;
try {
  const r = await run();
  msg = "Sincronizado · " + r.criados + " novo(s) no Lembretes, " + r.enviados + " conclusão(ões) e " + r.novas + " tarefa(s) nova(s) para o One Life";
} catch (e) {
  msg = "One Life Sync: " + (e.message || e);
}
if (config.runsInApp) { const a = new Alert(); a.title = "One Life"; a.message = msg; a.addAction("OK"); await a.present(); }
Script.setShortcutOutput(msg);
Script.complete();
