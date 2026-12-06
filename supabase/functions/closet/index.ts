// One Life · Supabase Edge Function "closet"
// Trata a foto de uma roupa e devolve a versão de catálogo (não salva nada: o app confere e guarda no Storage).
// Também lê relatórios da balança de bioimpedância (ação "bioimp").
// Segredos (Supabase › Edge Functions › Secrets):
//   OPENAI_API_KEY  (motor principal)  ou  GEMINI_API_KEY + IMAGE_PROVIDER=gemini (alternativa)
//   OPENAI_IMAGE_MODEL / GEMINI_IMAGE_MODEL (opcionais)
// Pode publicar com "Verify JWT" ligado (padrão). Só contas logadas do One Life conseguem usar.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const OPENAI = Deno.env.get("OPENAI_API_KEY") ?? "";
const OMODEL_RAW = Deno.env.get("OPENAI_IMAGE_MODEL") || "gpt-image-2.6";
const OMODEL = /^sk-/.test(OMODEL_RAW) ? "gpt-image-1.5" : OMODEL_RAW; // proteção: chave colada no lugar do modelo nunca aparece na tela
const GEMINI = Deno.env.get("GEMINI_API_KEY") ?? "";
const GMODEL = Deno.env.get("GEMINI_IMAGE_MODEL") || "gemini-3-pro-image";
const PROVIDER = (Deno.env.get("IMAGE_PROVIDER") || (OPENAI ? "openai" : "gemini")).toLowerCase();

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const CAT_EN: Record<string, string> = {
  TOP: "top (blouse, shirt, tank top)", BOTTOM: "bottom (trousers, skirt, shorts)", THIRD_PIECE: "outer layer (blazer, jacket, cardigan)",
  DRESS: "dress or jumpsuit", SHOES: "pair of shoes", ACCESSORIES: "accessory (bag, belt, jewelry, scarf)",
};

/* padrão aprovado (TOP_001) em forma de instrução para o modelo de edição */
const PROMPT = (cat: string, fix = "") => `You are a professional e-commerce product photographer and retoucher for a fashion catalog.
Edit THIS photograph of a single ${CAT_EN[cat] ?? "clothing item"} into a catalog packshot of the SAME physical item.

Background and composition:
- Pure white #FFFFFF seamless background, uniform, nothing else in the frame.
- Remove completely: hangers, hooks, clips, mannequins, people, walls, furniture, floor and any other object.
- Item shown from the front, centered, upright, straight and symmetric, respecting its real cut. Whole item visible, nothing cropped.
- Vertical 3:4 frame. Natural proportions: never stretch, squash or slim the item.
- Soft, even studio lighting. Correct tilt, perspective, uneven exposure and unwanted shadows. Sharp and clean.

Fidelity (mandatory):
- Keep the exact original color and hue, fabric texture, sheen and transparency, prints and patterns.
- Keep every seam, cut, pleat, gather, elastic, button, zipper, pocket, lace, embroidery and appliqué exactly as they are.
- Keep neckline, collar, straps, sleeves, hem and length exactly as in the photo.
- Do not invent, add, remove or redesign any detail. Do not turn it into a different garment. Do not add text or decorations.
- Brand labels: keep them as they appear; if the text is not legible, leave the label plain instead of inventing letters.
- Where the hanger hid part of the item, only continue the surrounding fabric naturally; do not create new design elements.

${fix ? `\nCorrection requested by the owner after reviewing the previous attempt (apply it, keeping every rule above): ${fix}\n` : ""}
Return only the edited image.`;

const b64ToBytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));

/* tenta o modelo configurado e, se a conta não tiver acesso, os outros modelos de imagem da OpenAI */
const OPENAI_DEFAULTS = [OMODEL, "gpt-image-2.6", "gpt-image-2", "gpt-image-1.5", "gpt-image-1", "gpt-image-1-mini"];
/* pergunta à OpenAI quais modelos de imagem esta chave enxerga */
async function listedImageModels(): Promise<string[] | null> {
  try {
    const r = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${OPENAI}` } });
    if (!r.ok) return null;
    const j = await r.json();
    return (j.data ?? []).map((m: { id: string }) => m.id).filter((id: string) => /image/i.test(id) && !/^dall-e/i.test(id))
      .sort((a: string, b: string) => b.localeCompare(a, undefined, { numeric: true }));
  } catch { return null; }
}
let OPENAI_OK = ""; // modelo que funcionou (fica em memória enquanto a função está ativa)
async function openaiOnce(model: string, b64: string, cat: string, fix: string) {
  const old = !/^gpt-image-[2-9]/.test(model);
  const fd = new FormData();
  fd.append("model", model);
  fd.append("prompt", PROMPT(cat, fix));
  fd.append("image", new Blob([b64ToBytes(b64)], { type: "image/jpeg" }), "photo.jpg");
  fd.append("size", old ? "1024x1536" : "1200x1600");
  fd.append("quality", "high");
  fd.append("output_format", "jpeg");
  if (/^gpt-image-1(\.5)?$/.test(model)) fd.append("input_fidelity", "high");
  const r = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${OPENAI}` }, body: fd });
  const j = await r.json().catch(() => ({}));
  return { r, j };
}
async function treatOpenAI(b64: string, cat: string, fix = "") {
  const tried: string[] = [];
  let last = "";
  const listed = OPENAI_OK ? null : await listedImageModels();
  const candidates = OPENAI_OK ? [OPENAI_OK] : [...new Set([OMODEL, ...(listed ?? []), ...(listed && listed.length ? [] : OPENAI_DEFAULTS)])].slice(0, 6);
  for (const model of candidates) {
    const { r, j } = await openaiOnce(model, b64, cat, fix);
    if (r.ok) {
      const d = j.data?.[0]?.b64_json;
      if (!d) throw new Error("empty");
      OPENAI_OK = model;
      return { b64: d as string, mime: "image/jpeg", model };
    }
    const msg = String(j?.error?.message ?? "").slice(0, 300);
    const modelProblem = r.status === 404 || (r.status === 400 || r.status === 403) && /model|verif/i.test(msg + (j?.error?.param ?? ""));
    tried.push(model); last = `${r.status}: ${msg}`;
    if (r.status === 401) throw new Error("openai_401");
    if (r.status === 429) throw new Error("openai_429");
    if (!modelProblem) throw new Error("raw:" + `OpenAI recusou o pedido (${last})`);
  }
  const seen = listed === null ? "não consegui listar os modelos da conta" : listed.length ? `a sua chave enxerga: ${listed.join(", ")}` : "a sua chave não enxerga nenhum modelo de imagem (confira as permissões da chave e do projeto em platform.openai.com)";
  throw new Error("raw:" + `Nenhum modelo de imagem funcionou (tentei ${tried.join(", ")}). ${seen}. Última resposta da OpenAI: ${last}`);
}

async function treatGemini(b64: string, cat: string, fix = "") {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GMODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: PROMPT(cat, fix) }, { inline_data: { mime_type: "image/jpeg", data: b64 } }] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:4" } },
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(r.status === 404 ? "gemini_model" : `gemini_${r.status}`);
  const parts = j.candidates?.[0]?.content?.parts ?? [];
  const img = parts.find((p: any) => p.inlineData || p.inline_data);
  const d = img?.inlineData ?? img?.inline_data;
  if (!d?.data) throw new Error("empty");
  return { b64: d.data as string, mime: (d.mimeType ?? d.mime_type ?? "image/png") as string };
}


/* ---------- leitura do relatório da balança de bioimpedância (OpenAI com visão) ---------- */
const BIO_FIELDS: Record<string, string> = {
  data: "measurement date as YYYY-MM-DD (reports may print MM/DD/YYYY)",
  peso: "Weight (kg)", pbf: "Body fat percentage PBF (%)", gordura_kg: "Body fat mass (kg)",
  massa_magra: "Fat free mass / LBM (kg)", soft_lean: "Soft lean mass (kg)", musculo_esq: "Skeletal muscle (kg)",
  agua_l: "Body water (L)", agua_pct: "Body water percentage (%)", proteina_kg: "Protein (kg)", osso_kg: "Bone mass (kg)",
  visceral: "Visceral fat level", imc: "BMI", tmb: "BMR / basal metabolic rate (kcal)", idade_metabolica: "Metabolic age",
  subcutanea_pct: "Subcutaneous fat percentage (%)", rcq: "Waist-hip ratio", fitness_score: "Fitness score (0-100)",
};
const BIO_SCHEMA = {
  type: "object", additionalProperties: false,
  required: [...Object.keys(BIO_FIELDS), "tipo_corpo"],
  properties: {
    ...Object.fromEntries(Object.keys(BIO_FIELDS).map((k) => [k, k === "data" ? { type: ["string", "null"] } : { type: ["number", "null"] }])),
    tipo_corpo: { type: ["string", "null"], description: "highlighted body shape, e.g. Skinny Fat" },
  },
};
const VISION_PREF = [/^gpt-5(\.\d+)?-mini$/, /^gpt-4\.1-mini$/, /^gpt-4o-mini$/, /^gpt-5(\.\d+)?$/, /^gpt-4\.1$/, /^gpt-4o$/];
let VISION_OK = "";
async function visionModels(): Promise<string[]> {
  const fixed = Deno.env.get("OPENAI_VISION_MODEL");
  if (fixed) return [fixed];
  if (VISION_OK) return [VISION_OK];
  let ids: string[] = [];
  try {
    const r = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${OPENAI}` } });
    if (r.ok) ids = ((await r.json()).data ?? []).map((m: { id: string }) => m.id);
  } catch { /* usa a lista padrão */ }
  const pick = VISION_PREF.map((re) => ids.filter((id) => re.test(id)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0]).filter(Boolean) as string[];
  return pick.length ? pick.slice(0, 4) : ["gpt-4.1-mini", "gpt-4o-mini"];
}
async function readBioimpedance(images: string[]) {
  const content = [
    { type: "text", text: `This is a body composition (bioimpedance scale) report, possibly in several pages. Extract the MEASURED values exactly as printed (never the normal ranges or chart scale numbers). Use null for anything not present. Fields:\n${Object.entries(BIO_FIELDS).map(([k, d]) => `- ${k}: ${d}`).join("\n")}\n- tipo_corpo: the highlighted body shape, if any.` },
    ...images.slice(0, 3).map((b) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b}`, detail: "high" } })),
  ];
  let last = "";
  for (const model of await visionModels()) {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${OPENAI}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content }], response_format: { type: "json_schema", json_schema: { name: "bioimpedancia", strict: true, schema: BIO_SCHEMA } } }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      const txt = j.choices?.[0]?.message?.content;
      if (!txt) throw new Error("raw:A IA não conseguiu ler o relatório.");
      VISION_OK = model;
      return { data: JSON.parse(txt), model };
    }
    last = `${r.status}: ${String(j?.error?.message ?? "").slice(0, 200)}`;
    if (r.status === 401) throw new Error("openai_401");
    if (r.status === 429) throw new Error("openai_429");
  }
  throw new Error("raw:Não consegui ler o relatório com a OpenAI (" + last + ").");
}

const MSG: Record<string, string> = {
  empty: "A IA não devolveu imagem. Tente de novo.",
  openai_model: `O modelo "${OMODEL}" não está disponível na sua conta OpenAI. Ajuste o segredo OPENAI_IMAGE_MODEL (ex.: gpt-image-1.5).`,
  openai_401: "Chave da OpenAI inválida (segredo OPENAI_API_KEY).",
  openai_403: "Sua conta OpenAI ainda não tem acesso ao modelo de imagem (às vezes pede verificação da organização em platform.openai.com).",
  openai_429: "Limite ou saldo da OpenAI esgotado. Confira o faturamento em platform.openai.com.",
  openai_400: "A OpenAI recusou a foto (formato, tamanho ou política). Tente outra foto.",
  gemini_model: `O modelo "${GMODEL}" não foi encontrado. Ajuste o segredo GEMINI_IMAGE_MODEL.`,
  gemini_403: "Chave do Gemini inválida ou sem permissão.",
  gemini_429: "Limite de uso do Gemini atingido. Tente em alguns minutos.",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "use POST" }, 405);
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
  if (!data.user) return json({ error: "Entre na sua conta do One Life." }, 401);

  let b: any = {};
  try { b = await req.json(); } catch { return json({ error: "corpo inválido" }, 400); }
  if (b.action === "bioimp") {
    if (!OPENAI) return json({ error: "Falta OPENAI_API_KEY nos segredos do Supabase." }, 500);
    const imgs = Array.isArray(b.images) ? b.images.map(String).filter(Boolean) : [];
    if (!imgs.length) return json({ error: "relatório vazio" }, 400);
    try { return json(await readBioimpedance(imgs)); }
    catch (e) { const k = e instanceof Error ? e.message : ""; return json({ error: k.startsWith("raw:") ? k.slice(4) : MSG[k] ?? "Falha ao ler o relatório." }, 502); }
  }
  if (b.action !== "treat" || !b.work) return json({ error: "pedido inválido" }, 400);
  if (PROVIDER === "openai" ? !OPENAI : !GEMINI) return json({ error: PROVIDER === "openai" ? "Falta OPENAI_API_KEY nos segredos do Supabase." : "Falta GEMINI_API_KEY nos segredos do Supabase." }, 500);

  try {
    const cat = String(b.category || ""), fix = String(b.fix || "").replace(/\s+/g, " ").slice(0, 400);
    const out = PROVIDER === "openai" ? await treatOpenAI(String(b.work), cat, fix) : await treatGemini(String(b.work), cat, fix);
    return json({ catalog: out.b64, mime: out.mime, model: (out as { model?: string }).model ?? GMODEL });
  } catch (e) {
    const k = e instanceof Error ? e.message : "";
    return json({ error: k.startsWith("raw:") ? k.slice(4) : MSG[k] ?? `Falha no tratamento (${k || "inesperada"}).` }, 502);
  }
});
