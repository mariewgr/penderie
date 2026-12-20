// Fonction « claude » : garde la clé Anthropic côté serveur.
// Secrets requis : ANTHROPIC_API_KEY, ALLOWED_EMAILS (adresses séparées par des virgules).
import Anthropic from "npm:@anthropic-ai/sdk@1.23.0";
import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const CATS = ["haut", "pull", "veste", "bas", "short", "robe", "chaussure", "sac", "accessoire"];
const COLORS = ["noir", "blanc", "gris", "beige", "camel", "marron", "bleu", "marine", "vert", "kaki", "jaune", "orange", "rouge", "bordeaux", "rose", "violet", "multicolore"];
const STYLES = ["casual", "chic", "sport", "soirée"];
const str = { type: "string" }, int = { type: "integer" };
const arr = (items: unknown) => ({ type: "array", items });
const obj = (properties: Record<string, unknown>) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});

const LEGEND = `Catégories : haut, pull (pulls et sweats), veste (manteaux, blazers), bas (pantalons longs), short (shorts et jupes), robe (robes et combinaisons, se portent sans haut ni bas), chaussure, sac, accessoire.
Chaleur : 0 sans objet, 1 été, 2 mi-saison, 3 hiver.
Format de la garde-robe : numéro|nom|catégorie|couleur|chaleur|style.`;

const TASKS = {
  tag: {
    effort: "low",
    schema: obj({ items: arr(obj({
      name: str, cat: { type: "string", enum: CATS }, color: { type: "string", enum: COLORS },
      warm: { type: "integer", enum: [0, 1, 2, 3] }, style: { type: "string", enum: STYLES },
    })) }),
    system: `Tu étiquettes des photos de vêtements pour une garde-robe. ${LEGEND}
Rends un élément par photo, dans l'ordre. Le nom est court, en français, et distingue la pièce (type, couleur, marque ou motif lisible), par exemple « Sweat à capuche Superdry ».`,
  },
  outfit: {
    effort: "low",
    schema: obj({ items: arr(int), why: str }),
    system: `Tu es styliste. Compose UNE tenue complète et portable à partir de la garde-robe fournie, adaptée à l'occasion et à la température. ${LEGEND}
Rends les numéros des pièces choisies : soit haut + bas ou short, soit robe, toujours des chaussures, une couche chaude si la température le demande, et au plus deux accessoires ou sacs. Dans « why », explique le choix en une phrase simple en français, en tutoyant.`,
  },
  pack: {
    effort: "medium",
    schema: obj({
      days: arr(obj({ date: str, label: str, items: arr(int) })),
      extras: arr(obj({ name: str, qty: int })),
      missing: arr(str),
      note: str,
    }),
    system: `Tu prépares la valise d'un voyage à partir de la garde-robe fournie. ${LEGEND}
Fais une tenue par jour de voyage, pour chaque date donnée : soit haut + bas ou short, soit robe, toujours des chaussures, plus les couches nécessaires.
Voyage léger : réutilise bas, vestes et chaussures (2 paires, 3 au plus), change de haut chaque jour quand c'est possible, et fais plus compact encore pour un bagage cabine. Adapte-toi à la météo et aux activités.
« label » décrit la tenue du jour en quelques mots. « extras » liste ce qui n'est pas dans la garde-robe (sous-vêtements, nuit, toilette, papiers, matériel lié aux activités) avec des quantités réalistes. « missing » signale les vêtements utiles au voyage absents de la garde-robe, ou reste vide. « note » donne un conseil concret en une ou deux phrases, en français, en tutoyant.`,
  },
} as const;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "method" });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data: { user } } = await supabase.auth.getUser(token);
  if (!user?.email) return reply(401, { error: "auth" });
  // Sans liste d'adresses, tout est refusé : la clé Anthropic est facturée à l'usage.
  const allowed = (Deno.env.get("ALLOWED_EMAILS") ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(user.email.toLowerCase())) return reply(403, { error: "not_allowed" });

  let body: { task?: string; text?: string; images?: string[] };
  try { body = await req.json(); } catch { return reply(400, { error: "json" }); }
  const task = Object.hasOwn(TASKS, body.task ?? "") ? TASKS[body.task as keyof typeof TASKS] : null;
  const text = String(body.text ?? "");
  const images = Array.isArray(body.images) ? body.images : [];
  if (!task || !text || text.length > 60_000 || images.length > 8 || images.some((i) => typeof i !== "string" || i.length > 900_000)) {
    return reply(400, { error: "input" });
  }

  try {
    const client = new Anthropic({ timeout: 120_000, maxRetries: 1 });
    const res = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: task.effort, format: { type: "json_schema", schema: task.schema } },
      system: task.system,
      messages: [{
        role: "user",
        content: [
          ...images.map((data) => ({
            type: "image" as const,
            source: { type: "base64" as const, media_type: "image/jpeg" as const, data },
          })),
          { type: "text" as const, text },
        ],
      }],
    });
    if (res.stop_reason !== "end_turn") return reply(502, { error: res.stop_reason });
    const out = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return reply(200, JSON.parse(out));
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return reply(429, { error: "rate" });
    if (e instanceof Anthropic.AuthenticationError) return reply(500, { error: "api_key" });
    console.error(e instanceof Error ? e.message : e);
    return reply(502, { error: "claude" });
  }
});
