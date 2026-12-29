// One Life · dados do app Saúde do iPhone, enviados por um Atalho (sem IA)
// POST ?k=<hkey> {d?, kcal, p, c, g, fib, passos, ativa, sono, treino, exercicio} → fila "hinbox"; o app aplica e substitui o dia
// GET  ?k=<hkey>                    → teste rápido da chave
// POST {action:"hkey", rotate?}     → (logada) devolve/gera a chave
// A chave só consegue gravar esses números; não lê nada.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const sp = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const kvGet = async (uid: string, key: string) => (await admin.from("onelife_kv").select("value").eq("user_id", uid).eq("key", key).maybeSingle()).data?.value ?? null;

// número vindo do Atalhos: 1234 · "1234" · "1.234,5" · "12,5 g" · lista (soma)
function num(x: unknown): number | null {
  if (Array.isArray(x)) { const v = x.map(num).filter((n) => n != null) as number[]; return v.length ? v.reduce((a, b) => a + b, 0) : null; }
  if (typeof x === "number") return isFinite(x) && x >= 0 ? x : null;
  // pega o 1º número do texto (ex.: "236.99 kcal", "236,99,", "1,414 steps") e decide qual separador é decimal
  const m = String(x ?? "").match(/\d[\d.,]*/); if (!m) return null;
  let s = m[0].replace(/[.,]+$/, "");
  const ld = s.lastIndexOf("."), lc = s.lastIndexOf(",");
  if (ld >= 0 && lc >= 0) s = ld > lc ? s.replace(/,/g, "") : s.replace(/\./g, "").replace(",", ".");
  else if (lc >= 0) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(/,/g, ".").replace(/\.(?=.*\.)/g, "");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const v = parseFloat(s); return isFinite(v) && v >= 0 ? v : null;
}
const r1 = (v: number) => Math.round(v * 10) / 10;
// duração em texto ("7:23:10", "7 hr 23 min", "7h23", "443 min") → horas; número puro segue a regra de hours()
function durH(x: unknown): number | null {
  if (Array.isArray(x)) { const v = x.map(durH).filter((n) => n != null) as number[]; return v.length ? v.reduce((a, b) => a + b, 0) : null; }
  // lista vinda do Atalho (uma duração por linha, ex.: cada fase do sono) → soma
  const ls = String(x ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
  // no Atalho a duração vem como cronômetro: "24:30" = 24 min 30 s; "1:00:01" = 1 h; "30" = 30 s
  if (ls.length > 1 && ls.every((l) => /^\d+(:\d{1,2}){0,2}$/.test(l)))
    return ls.reduce((a, l) => { const p = l.split(":").map(Number); const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : p[0]; return a + sec; }, 0) / 3600;
  if (ls.length > 1) return durH(ls);
  const t = (ls[0] ?? "").toLowerCase();
  const c = t.match(/(\d+):(\d{1,2})(?::(\d{1,2}))?/); if (c) return c[3] ? +c[1] + +c[2] / 60 + +c[3] / 3600 : (+c[1] * 60 + +c[2]) / 3600;
  const hm = t.match(/(\d+)\s*h\s*(\d{1,2})(?!\d)/); if (hm) return +hm[1] + +hm[2] / 60;
  const h = t.match(/(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hour|hours|hora|horas)\b/), m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:m|min|mins|minute|minutes|minuto|minutos)\b/);
  if (h || m) return (h ? num(h[1])! : 0) + (m ? num(m[1])! / 60 : 0);
  const n = num(x); return n == null ? null : hours(n);
}
// duração: segundos (>1000) · minutos (>24) · horas
const hours = (v: number) => v > 1000 ? v / 3600 : v > 24 ? v / 60 : v;
const mins = (v: number) => v > 600 ? v / 60 : v;

// aceita também os nomes em inglês do app Saúde (ex.: "Protein", "Steps", "Active Calories")
const ALIAS: [RegExp, string][] = [
  [/^(kcal|dietary(energy|calories)?|calories|energy|consumo)$/, "kcal"], [/^(p|protein|proteina)$/, "p"],
  [/^(c|carb|carbs|carbohydrates?|carboidratos?)$/, "c"], [/^(g|fat|totalfat|gordura|gorduratotal)$/, "g"],
  [/^(fib|fiber|fibra)$/, "fib"], [/^(passos|steps?)$/, "passos"],
  [/^(ativa|active(calories|energy)?|exercisecalories|activeenergyburned)$/, "ativa"],
  [/^(exercicio|exercise(time|minutes)?|exercisemin)$/, "exercicio"], [/^(treino|workouts?)$/, "treino"],
  [/^(sono|sleep|sleepanalysis)$/, "sono"], [/^(peso|weight|bodymass|massacorporal)$/, "peso"], [/^(tipo|type)$/, "tipo"], [/^(d|date|data)$/, "d"],
];
function norm(b: any) {
  const o: any = {};
  for (const [k, val] of Object.entries(b ?? {})) {
    const n = k.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");
    const hit = ALIAS.find(([re]) => re.test(n)); if (hit && !(hit[1] in o)) o[hit[1]] = val;
  }
  return o;
}
function parse(b: any) {
  const v: Record<string, number | string> = {};
  // limites de bom senso: valor absurdo é descartado em vez de ir pro app
  const MAX: Record<string, number> = { kcal: 15000, p: 1500, c: 2000, g: 1500, fib: 500, passos: 150000, ativa: 10000 };
  const alt = (x: unknown) => { const m = String(x ?? "").match(/\d+\.\d+/); return m ? parseFloat(m[0]) : null; };
  for (const k of ["kcal", "p", "c", "g", "fib", "passos", "ativa"]) { let n = num(b[k]); if (n != null && n > MAX[k]) n = alt(b[k]); if (n != null && n <= MAX[k]) v[k] = k === "kcal" || k === "passos" || k === "ativa" ? Math.round(n) : r1(n); }
  // peso em kg (se vier em libras, >300, converte); fora de 25–300 kg é descartado
  let pk = num(b.peso); if (pk != null && pk > 300) pk = pk * 0.45359237; if (pk != null && pk >= 25 && pk <= 300) v.peso = Math.round(pk * 100) / 100;
  const so = durH(b.sono); if (so != null) v.sono = r1(Math.min(16, so));
  const tr = num(b.treino); if (tr != null) v.treino = Math.round(Math.min(600, mins(tr)));
  const ex = num(b.exercicio); if (ex != null) v.exercicio = Math.round(Math.min(600, mins(ex)));
  const tp = String(b.tipo ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60); if (tp) v.tipo = tp;
  return v;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const u = new URL(req.url), k = u.searchParams.get("k") ?? "";

  if (k) {
    if (!/^olh_[0-9a-f]{48}$/.test(k)) return json({ error: "Chave inválida. Copie o link de novo em Ajustes." }, 401);
    const { data: wk } = await admin.from("widget_keys").select("user_id").eq("hkey", k).maybeSingle();
    if (!wk) return json({ error: "Chave inválida. Copie o link de novo em Ajustes." }, 401);
    const uid = wk.user_id;
    if (req.method === "GET") return json({ ok: true, hoje: sp() });
    if (req.method !== "POST") return json({ error: "método inválido" }, 405);
    const raw = await req.text().catch(() => "");
    let b: any = {}; try { b = JSON.parse(raw); } catch { /* vazio */ }
    if (!b || typeof b !== "object") b = {};
    b = norm(b);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(b.d ?? "")) && String(b.d) <= sp() ? String(b.d) : sp();
    const v = parse(b);
    if (!Object.keys(v).length) return json({ error: "Nenhum número chegou. Confira os nomes dos campos (kcal, p, c, g, fib, passos, sono, treino)." }, 400);
    const [box, seen] = await Promise.all([kvGet(uid, "hinbox"), kvGet(uid, "hseen")]);
    const s0 = typeof seen === "number" ? seen : 0;
    let seq = box?.seq ?? 0;
    const items = ((box?.items ?? []) as any[]).filter((x) => x.s > s0);
    items.push({ s: ++seq, at: new Date().toISOString(), d, v, raw: raw.slice(0, 800) });
    const { error } = await admin.from("onelife_kv").upsert({ user_id: uid, key: "hinbox", value: { seq, items: items.slice(-60) } }, { onConflict: "user_id,key" });
    if (error) return json({ error: "Não consegui salvar: " + error.message }, 500);
    return json({ ok: true, d, v });
  }

  if (req.method !== "POST") return json({ error: "método inválido" }, 405);
  let b: any = {}; try { b = await req.json(); } catch { /* vazio */ }
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
  const uid = data.user?.id; if (!uid) return json({ error: "Entre na sua conta do One Life." }, 401);
  if (b.action === "hkey") {
    const { data: cur } = await admin.from("widget_keys").select("key, hkey").eq("user_id", uid).maybeSingle();
    if (cur?.hkey && !b.rotate) return json({ key: cur.hkey });
    const hkey = "olh_" + hex(24);
    const { error } = await admin.from("widget_keys").upsert({ user_id: uid, key: cur?.key ?? "ol_" + hex(24), hkey }, { onConflict: "user_id" });
    if (error) return json({ error: "Não consegui gerar a chave: " + error.message }, 500);
    return json({ key: hkey });
  }
  return json({ error: "ação inválida" }, 400);
});
