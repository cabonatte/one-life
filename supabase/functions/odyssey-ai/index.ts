// One Life · Supabase Edge Function "odyssey-ai"
// Gera sugestões de MVPs/protótipos para um caminho do Odyssey Planning usando o Claude.
// A chave da Anthropic fica no segredo ANTHROPIC_API_KEY do Supabase (nunca no app).
// Só usuários logados chamam esta função (o Supabase confere o login antes de executar).
import Anthropic from "npm:@anthropic-ai/sdk@1.17.0";

const client = new Anthropic(); // lê ANTHROPIC_API_KEY

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Ação curta começando com verbo, até 12 palavras" },
          why: { type: "string", description: "Uma frase: o que este teste ajuda a descobrir" },
        },
        required: ["title", "why"],
        additionalProperties: false,
      },
    },
  },
  required: ["suggestions"],
  additionalProperties: false,
};

const SYSTEM = `Você é um coach de design de vida que usa o método Odyssey Planning (Designing Your Life, Burnett & Evans).
Sugira protótipos pequenos e concretos: conversas com pessoas que já vivem aquele caminho, experiências curtas e testes de 1 a 4 semanas.
Cada sugestão deve caber na rotina de uma pessoa que trabalha em tempo integral, ser específica (quem, o quê, quanto tempo) e não repetir MVPs já feitos ou abertos.
Escreva em português do Brasil.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "use POST" }, 405);

  let prompt = "";
  try {
    const body = await req.json();
    prompt = String(body?.prompt ?? "").slice(0, 12000);
  } catch {
    return json({ error: "corpo inválido" }, 400);
  }
  if (!prompt) return json({ error: "prompt vazio" }, 400);

  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: prompt + "\n\nDevolva de 3 a 5 sugestões." }],
    });

    if (response.stop_reason === "refusal") return json({ error: "o modelo recusou o pedido" }, 422);
    const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    const data = JSON.parse(text);
    return json({ suggestions: Array.isArray(data.suggestions) ? data.suggestions : [] });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return json({ error: "ANTHROPIC_API_KEY inválida ou ausente" }, 500);
    if (err instanceof Anthropic.RateLimitError) return json({ error: "limite de uso atingido, tente em instantes" }, 429);
    if (err instanceof Anthropic.APIError) return json({ error: `erro da API (${err.status})` }, 502);
    if (err instanceof SyntaxError) return json({ error: "resposta fora do formato" }, 502);
    return json({ error: "falha inesperada" }, 500);
  }
});
