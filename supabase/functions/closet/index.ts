// One Life · Supabase Edge Function "closet"
// Tratamento de fotos de roupas (OpenAI ou Gemini) + arquivos no Google Drive da usuária.
// Segredos (Supabase › Edge Functions › Secrets):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET          (obrigatórios, para o Drive)
//   OPENAI_API_KEY  (motor principal)  ou  GEMINI_API_KEY (alternativa)
//   OPENAI_IMAGE_MODEL / GEMINI_IMAGE_MODEL / IMAGE_PROVIDER ("openai" | "gemini")  (opcionais)
// Publicar com "Verify JWT" DESLIGADO: o retorno do Google (/callback) chega sem login;
// todas as outras ações conferem o login do Supabase aqui dentro.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const GID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const GSECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const GEMINI = Deno.env.get("GEMINI_API_KEY") ?? "";
const MODEL = Deno.env.get("GEMINI_IMAGE_MODEL") || "gemini-3-pro-image";
const OPENAI = Deno.env.get("OPENAI_API_KEY") ?? "";
const OMODEL = Deno.env.get("OPENAI_IMAGE_MODEL") || "gpt-image-2.6";
const PROVIDER = (Deno.env.get("IMAGE_PROVIDER") || (OPENAI ? "openai" : "gemini")).toLowerCase();
const AI_READY = PROVIDER === "openai" ? !!OPENAI : !!GEMINI;
const REDIRECT = `${SB_URL}/functions/v1/closet/callback`;
const SCOPE = "https://www.googleapis.com/auth/drive.file";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/* pastas oficiais */
const ROOT = "MEU CLOSET", ORIG = "01 - ORIGINALS", CAT = "02 - CATALOG", BACKUP = "03 - BACKUP";
const CAT_DIRS: Record<string, string> = {
  TOP: "TOPS", BOTTOM: "BOTTOMS", THIRD_PIECE: "THIRD_PIECES", DRESS: "DRESSES", SHOES: "SHOES", ACCESSORIES: "ACCESSORIES",
};
const CAT_PT: Record<string, string> = {
  TOP: "top (blouse, shirt, tank top)", BOTTOM: "bottom (trousers, skirt, shorts)", THIRD_PIECE: "outer layer (blazer, jacket, cardigan)",
  DRESS: "dress or jumpsuit", SHOES: "pair of shoes", ACCESSORIES: "accessory (bag, belt, jewelry, scarf)",
};

/* padrão aprovado (TOP_001) em forma de instrução para o modelo de edição */
const PROMPT = (cat: string) => `You are a professional e-commerce product photographer and retoucher for a fashion catalog.
Edit THIS photograph of a single ${CAT_PT[cat] ?? "clothing item"} into a catalog packshot of the SAME physical item.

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

Return only the edited image.`;

/* ---------- login ---------- */
async function userOf(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const { data } = await admin.auth.getUser(jwt);
  return data.user ?? null;
}
async function row(uid: string) {
  const { data } = await admin.from("closet_google").select("*").eq("user_id", uid).maybeSingle();
  return data as { user_id: string; refresh_token: string | null; state: string | null; return_to: string | null; folders: Record<string, string> | null } | null;
}

/* ---------- Google Drive ---------- */
async function accessToken(refresh: string) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GID, client_secret: GSECRET, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("drive_auth");
  return j.access_token as string;
}
async function gapi(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${tok}`, ...(init.headers ?? {}) } });
  if (!r.ok) throw new Error(`drive_${r.status}`);
  return r;
}
async function folder(tok: string, name: string, parent: string) {
  const q = `name='${name.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${parent}' in parents`;
  const r = await gapi(tok, `https://www.googleapis.com/drive/v3/files?fields=files(id)&q=${encodeURIComponent(q)}`);
  const f = (await r.json()).files?.[0];
  if (f) return f.id as string;
  const c = await gapi(tok, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", parents: [parent] }),
  });
  return (await c.json()).id as string;
}
/* cria (ou encontra) MEU CLOSET e subpastas; guarda os IDs */
async function folders(tok: string, uid: string, cached: Record<string, string> | null) {
  if (cached && cached.root && cached.CAT_SHOES) return cached;
  const f: Record<string, string> = {};
  f.root = await folder(tok, ROOT, "root");
  f.orig = await folder(tok, ORIG, f.root);
  f.cat = await folder(tok, CAT, f.root);
  f.backup = await folder(tok, BACKUP, f.root);
  for (const [k, n] of Object.entries(CAT_DIRS)) f["CAT_" + k] = await folder(tok, n, f.cat);
  await admin.from("closet_google").update({ folders: f }).eq("user_id", uid);
  return f;
}
const b64ToBytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
function bytesToB64(u: Uint8Array) { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
async function upload(tok: string, name: string, parent: string, mime: string, bytes: Uint8Array) {
  const boundary = "onelife" + crypto.randomUUID();
  const enc = new TextEncoder();
  const head = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent] })}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`);
  const tail = enc.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
  const r = await gapi(tok, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name", {
    method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body,
  });
  return await r.json() as { id: string; name: string };
}
async function download(tok: string, id: string) {
  const r = await gapi(tok, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
  return { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get("content-type") ?? "image/jpeg" };
}

/* ---------- OpenAI (edição de imagem) ---------- */
async function treatOpenAI(b64: string, mime: string, cat: string) {
  const old = OMODEL.startsWith("gpt-image-1");
  const fd = new FormData();
  fd.append("model", OMODEL);
  fd.append("prompt", PROMPT(cat));
  fd.append("image", new Blob([b64ToBytes(b64)], { type: mime }), mime.includes("png") ? "photo.png" : "photo.jpg");
  fd.append("size", old ? "1024x1536" : "1200x1600");
  fd.append("quality", "high");
  fd.append("output_format", "jpeg");
  if (old) fd.append("input_fidelity", "high");
  const r = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${OPENAI}` }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 404 || /model/i.test(j?.error?.param ?? "") ? "openai_model" : `openai_${r.status}`);
  const d = j.data?.[0]?.b64_json;
  if (!d) throw new Error("gemini_empty");
  return { b64: d as string, mime: "image/jpeg" };
}
const treat = (b64: string, mime: string, cat: string) => PROVIDER === "openai" ? treatOpenAI(b64, mime, cat) : treatGemini(b64, mime, cat);

/* ---------- Gemini ---------- */
async function treatGemini(b64: string, mime: string, cat: string) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: PROMPT(cat) }, { inline_data: { mime_type: mime, data: b64 } }] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:4" } },
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(r.status === 404 ? "gemini_model" : `gemini_${r.status}`);
  const parts = j.candidates?.[0]?.content?.parts ?? [];
  const img = parts.find((p: any) => p.inlineData || p.inline_data);
  const d = img?.inlineData ?? img?.inline_data;
  if (!d?.data) throw new Error("gemini_empty");
  return { b64: d.data as string, mime: (d.mimeType ?? d.mime_type ?? "image/png") as string };
}

const MSG: Record<string, string> = {
  drive_auth: "A conexão com o Google Drive expirou. Conecte de novo.",
  gemini_model: `O modelo de imagem "${MODEL}" não foi encontrado. Ajuste o segredo GEMINI_IMAGE_MODEL.`,
  gemini_empty: "A IA não devolveu imagem. Tente de novo.",
  gemini_429: "Limite de uso da IA atingido. Tente em alguns minutos.",
  gemini_400: "A IA recusou a foto (formato ou tamanho). Tente outra foto.",
  gemini_403: "Chave do Gemini inválida ou sem permissão.",
  openai_model: `O modelo "${OMODEL}" não está disponível na sua conta OpenAI. Ajuste o segredo OPENAI_IMAGE_MODEL.`,
  openai_401: "Chave da OpenAI inválida (segredo OPENAI_API_KEY).",
  openai_403: "Sua conta OpenAI ainda não tem acesso ao modelo de imagem (às vezes pede verificação da organização em platform.openai.com).",
  openai_429: "Limite ou saldo da OpenAI esgotado. Confira o faturamento em platform.openai.com.",
  openai_400: "A OpenAI recusou a foto (formato, tamanho ou política). Tente outra foto.",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);

  /* retorno do consentimento do Google */
  if (req.method === "GET" && url.pathname.endsWith("/callback")) {
    const state = url.searchParams.get("state") ?? "", code = url.searchParams.get("code") ?? "";
    const { data } = await admin.from("closet_google").select("user_id,return_to").eq("state", state).maybeSingle();
    const back = (data?.return_to || "").split("#")[0];
    const go = (s: string) => Response.redirect(`${back || "https://example.invalid/"}#closet?drive=${s}`, 302);
    if (!data || !code) return go("erro");
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: GID, client_secret: GSECRET, redirect_uri: REDIRECT, grant_type: "authorization_code" }),
    });
    const t = await r.json();
    if (!r.ok || !t.refresh_token) return go("erro");
    await admin.from("closet_google").update({ refresh_token: t.refresh_token, state: null, folders: null }).eq("user_id", data.user_id);
    try { await folders(t.access_token, data.user_id, null); } catch { /* as pastas são criadas no primeiro uso */ }
    return go("ok");
  }

  if (req.method !== "POST") return json({ error: "use POST" }, 405);
  const user = await userOf(req);
  if (!user) return json({ error: "Entre na sua conta do One Life." }, 401);
  let b: any = {};
  try { b = await req.json(); } catch { return json({ error: "corpo inválido" }, 400); }
  const R = await row(user.id);

  try {
    if (b.action === "status") return json({ drive: !!R?.refresh_token, ai: AI_READY, gemini: AI_READY, provider: PROVIDER, model: PROVIDER === "openai" ? OMODEL : MODEL, google: !!(GID && GSECRET) });

    if (b.action === "connect") {
      if (!GID || !GSECRET) return json({ error: "Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET nos segredos do Supabase." }, 500);
      const state = crypto.randomUUID();
      await admin.from("closet_google").upsert({ user_id: user.id, state, return_to: String(b.returnTo || "").slice(0, 300) });
      const q = new URLSearchParams({ client_id: GID, redirect_uri: REDIRECT, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state });
      return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
    }

    if (!R?.refresh_token) return json({ error: "Conecte o Google Drive primeiro.", needDrive: true }, 400);
    const tok = await accessToken(R.refresh_token);
    const F = await folders(tok, user.id, R.folders);
    const cat = String(b.category || "");
    const base = String(b.base || "").replace(/[^A-Z0-9_]/g, "").slice(0, 80); // ex.: TOP_001_REGATA_CHIFFON_CORAL

    /* 1) guarda a original (uma vez) e trata com IA. A tratada volta para aprovação, sem salvar ainda. */
    if (b.action === "process") {
      if (!CAT_DIRS[cat] || !base) return json({ error: "categoria ou nome inválidos" }, 400);
      if (!b.skipAI && !AI_READY) return json({ error: PROVIDER === "openai" ? "Falta OPENAI_API_KEY nos segredos do Supabase." : "Falta GEMINI_API_KEY nos segredos do Supabase." }, 500);
      let orig = b.origFileId ? { id: String(b.origFileId), name: String(b.origName || "") } : null;
      if (!orig) {
        if (!b.original) return json({ error: "foto ausente" }, 400);
        const om = String(b.originalMime || "image/jpeg"), ext = om.includes("png") ? "png" : om.includes("heic") ? "heic" : "jpg";
        orig = await upload(tok, `${base}_ORIGINAL.${ext}`, F.orig, om, b64ToBytes(b.original));
      }
      if (b.skipAI) return json({ orig }); // a versão tratada veio pronta (ex.: feita no ChatGPT)
      let src = b.work as string | undefined, srcMime = "image/jpeg";
      if (!src) { const d = await download(tok, orig.id); src = bytesToB64(d.bytes); srcMime = d.mime; }
      const out = await treat(src, srcMime, cat);
      return json({ orig, catalog: out.b64, mime: out.mime });
    }

    /* 2) aprovada: salva a versão de catálogo; a anterior (se houver) vai para 03 - BACKUP */
    if (b.action === "save") {
      if (!CAT_DIRS[cat] || !base || !b.image) return json({ error: "dados incompletos" }, 400);
      if (b.replaceFileId) {
        await gapi(tok, `https://www.googleapis.com/drive/v3/files/${b.replaceFileId}?addParents=${F.backup}&removeParents=${F["CAT_" + cat]}&fields=id`, { method: "PATCH" }).catch(() => null);
      }
      const f = await upload(tok, `${base}_CATALOG.jpg`, F["CAT_" + cat], "image/jpeg", b64ToBytes(b.image));
      return json({ catalog: f });
    }

    /* imagem em alta para ver ou baixar no app */
    if (b.action === "file") {
      const d = await download(tok, String(b.fileId));
      return json({ b64: bytesToB64(d.bytes), mime: d.mime });
    }

    return json({ error: "ação desconhecida" }, 400);
  } catch (e) {
    const k = e instanceof Error ? e.message : "";
    return json({ error: MSG[k] ?? `Falha (${k || "inesperada"}).` }, k === "drive_auth" ? 401 : 502);
  }
});
