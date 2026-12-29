// One Life · Billbot (app de finanças do Telegram)
// Lê GET /v1/me/finances (token só leitura) e grava no onelife_kv a chave "billbot":
// gasto e budget por categoria do mês anterior, atual e dos 2 próximos (já comprometido) + total comprometido nos próximos meses.
// Ações: sync (usuária logada), cron (CRON_SECRET). Segredos: BILLBOT_API, BILLBOT_TOKEN, BILLBOT_UID, CRON_SECRET. Sem IA.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TOKEN = Deno.env.get("BILLBOT_TOKEN") ?? "";
const OWNER = Deno.env.get("BILLBOT_UID") ?? "";
const CRON = Deno.env.get("CRON_SECRET") ?? "";
const API = Deno.env.get("BILLBOT_API") ?? ""; // endereço do /v1/me/finances (segredo, fora do código)
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const num = (v: unknown) => { const n = parseFloat(String(v ?? "0")); return isFinite(n) ? Math.round(n * 100) / 100 : 0; };

function ymNow(off = 0) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  let y = +p.find((x) => x.type === "year")!.value, m = +p.find((x) => x.type === "month")!.value + off;
  while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; }
  return `${y}-${String(m).padStart(2, "0")}`;
}
async function fetchMonth(ym: string) {
  const r = await fetch(`${API}?month=${ym}`, { headers: { Authorization: "Bearer " + TOKEN } });
  if (r.status === 401 || r.status === 403) throw new Error("O token do Billbot não vale mais. Gere um novo em All groups → API access.");
  if (!r.ok) throw new Error("Billbot respondeu " + r.status);
  return await r.json();
}
async function kvPut(uid: string, value: unknown) {
  const { error } = await admin.from("onelife_kv").upsert({ user_id: uid, key: "billbot", value }, { onConflict: "user_id,key" });
  if (error) throw new Error("kv: " + error.message);
}
async function syncOwner() {
  const cur = ymNow(0), prev = ymNow(-1), n1 = ymNow(1), n2 = ymNow(2);
  try {
    const [a, b] = await Promise.all([fetchMonth(cur), fetchMonth(prev)]);
    // meses seguintes: se a API falhar para eles, segue só com anterior e atual
    const [f1, f2] = await Promise.all([fetchMonth(n1).catch(() => null), fetchMonth(n2).catch(() => null)]);
    const budgetOf: Record<string, number> = {};
    for (const c of a.categories ?? []) if (c.budget_cents != null) budgetOf[c.category] = c.budget_cents / 100;
    // valor do mês = committed_by_month[mês] de cada categoria: já é a PARTE da usuária (overall/used são o total do grupo).
    // Reembolso (Refund) abate do total em vez de virar categoria de gasto.
    const REFUND = /^refunds?$|^reembolsos?$/i;
    const month = (j: any, ym: string) => {
      const used: Record<string, number> = {}; let refund = 0;
      for (const c of j.categories ?? []) { const v = ((c.committed_by_month ?? {})[ym] ?? 0) / 100; if (REFUND.test(c.category)) refund += v; else if (v) used[c.category] = num(v); }
      // meses passados não vêm em committed_by_month: usa o "used" dos budgets
      if (!Object.keys(used).length && !refund) for (const x of j.budgets ?? []) if (!REFUND.test(x.category)) used[x.category] = num(x.used);
      const names = new Set([...Object.keys(used), ...Object.keys(budgetOf)]);
      const cats = [...names].map((n) => ({ n, used: used[n] ?? 0, budget: budgetOf[n] ?? (j.budgets ?? []).find((x: any) => x.category === n)?.limit ?? null }))
        .map((c) => ({ ...c, budget: c.budget == null ? null : num(c.budget) }))
        .filter((c) => c.used > 0 || c.budget);
      return { cats: cats.filter((c) => !REFUND.test(c.n)), used: num(cats.reduce((s, c) => s + (REFUND.test(c.n) ? 0 : c.used), 0) - refund), refund: num(refund), budget: num(cats.reduce((s, c) => s + (c.budget ?? 0), 0)) };
    };
    const ahead: Record<string, number> = {};
    for (const c of a.categories ?? []) for (const [m, v] of Object.entries(c.committed_by_month ?? {})) if (m > cur) ahead[m] = (ahead[m] ?? 0) + (v as number) / 100;
    const out = { ok: true, error: null, last: new Date().toISOString(), cur, months: { [cur]: month(a, cur), [prev]: month(b, prev), ...(f1 ? { [n1]: month(f1, n1) } : {}), ...(f2 ? { [n2]: month(f2, n2) } : {}) },
      ahead: Object.fromEntries(Object.entries(ahead).sort().slice(0, 6).map(([m, v]) => [m, num(v)])) };
    await kvPut(OWNER, out);
    return { ok: true, cur, cats: out.months[cur].cats.length };
  } catch (e) {
    const msg = String((e as Error).message).slice(0, 200);
    const { data } = await admin.from("onelife_kv").select("value").eq("user_id", OWNER).eq("key", "billbot").maybeSingle();
    await kvPut(OWNER, { ...(data?.value ?? {}), ok: false, error: msg, tried: new Date().toISOString() });
    return { ok: false, error: msg };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "use POST" }, 405);
  let b: any = {}; try { b = await req.json(); } catch { /* vazio */ }
  if (!TOKEN || !OWNER || !API) return json({ error: "Faltam BILLBOT_TOKEN / BILLBOT_UID / BILLBOT_API nos segredos do Supabase." }, 500);
  if (b.action === "cron") {
    if (!CRON || req.headers.get("x-cron-secret") !== CRON) return json({ error: "forbidden" }, 403);
    return json(await syncOwner());
  }
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
  const uid = data.user?.id; if (!uid) return json({ error: "Entre na sua conta do One Life." }, 401);
  if (uid !== OWNER) return json({ error: "Billbot não está ligado a esta conta." }, 403);
  if (b.action === "sync") return json(await syncOwner());
  return json({ error: "ação inválida" }, 400);
});
