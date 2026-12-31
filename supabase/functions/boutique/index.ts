// Fonction « boutique » : les IA de Google reconnaissent un vêtement sur sa photo, ou la redessinent comme une photo de catalogue.
// Secrets requis : GEMINI_API_KEY (la facturation du projet Google ne sert qu'à la photo de boutique), ALLOWED_EMAILS (adresses séparées par des virgules).
import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Modèles utilisables sans facturation, du plus rapide au plus lent : on passe au suivant si l'un est saturé ou répond mal.
const TAG_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-helium"];
const CATS = ["haut", "pull", "veste", "bas", "short", "robe", "chaussure", "sac", "accessoire"];
const COLORS = ["noir", "blanc", "gris", "beige", "camel", "marron", "bleu", "marine", "vert", "kaki", "jaune", "orange", "rouge", "bordeaux", "rose", "violet", "multicolore"];
const STYLES = ["casual", "chic", "sport", "soirée"];
const TAG_SCHEMA = {
  type: "object", required: ["items"],
  properties: { items: { type: "array", items: {
    type: "object", required: ["name", "cat", "color", "warm", "style"],
    properties: {
      name: { type: "string" }, cat: { type: "string", enum: CATS }, color: { type: "string", enum: COLORS },
      warm: { type: "integer", minimum: 0, maximum: 3 }, style: { type: "string", enum: STYLES },
    },
  } } },
};
const tagPrompt = (n: number) => `Tu étiquettes des photos de vêtements pour une garde-robe. Voici ${n} photo(s) : rends exactement ${n} élément(s), un par photo, dans l'ordre.
« name » : court, en français, distingue la pièce (type, couleur, marque ou motif lisible), par exemple « Sweat à capuche Superdry ». N'invente pas de marque.
« cat » : haut, pull (pulls et sweats), veste (manteaux, blazers), bas (pantalons longs), short (shorts et jupes), robe (robes et combinaisons), chaussure, sac, accessoire.
« color » : la couleur dominante du vêtement, sans tenir compte du fond.
« warm » : 0 toute saison ou sans objet, 1 été, 2 mi-saison, 3 hiver.`;

const SHOP_MODEL = "gemini-nano-banana-3";
const shopPrompt = (hint: string) => `Turn this snapshot into a clean product catalog photo of the clothing item it shows${hint ? ` (the owner describes it as: "${hint}")` : ""}.

Keep the item itself strictly identical: same colors, fabric, texture, pattern and pattern placement, logos, printed text letter for letter, buttons, zips, seams, cut, length and proportions. Never restyle it, and never add a logo, text, detail or accessory that is not visible.

Change only the presentation: front view, upright and symmetrical, neatly arranged as if on an invisible mannequin, creases gently smoothed, soft even neutral lighting. Remove any person, hanger, furniture and other objects. For shoes, show every shoe of the pair that is visible. If a small part is hidden, complete it in the plainest way.

Show the whole item, centered, filling about 90% of the frame, isolated on a transparent background, without any shadow.`;

type Part = { type: string; text?: string; data?: string };
const jpeg = (data: string) => ({ type: "image", mime_type: "image/jpeg", data });
class Refused extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
async function gemini(request: Record<string, unknown>, timeout: number): Promise<Part[]> {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY") ?? "", "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
    body: JSON.stringify({ store: false, ...request }), // store: false : Google ne garde pas l'échange dans l'historique du projet.
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(res.status, text.slice(0, 1000));
    if (/API_KEY_INVALID|API key/i.test(text)) throw new Refused(502, "api_key");
    if (res.status === 402) throw new Refused(502, "credit");
    if (/limit: 0\b/i.test(text)) throw new Refused(502, "billing"); // Modèle sans offre gratuite.
    throw res.status === 429 ? new Refused(429, "rate") : new Refused(502, "google");
  }
  const out = await res.json();
  return (out.steps ?? []).filter((s: { type: string }) => s.type === "model_output").flatMap((s: { content?: Part[] }) => s.content ?? []);
}

// Un élément par photo ; une réponse au mauvais compte est refusée, car les fiches seraient mélangées.
async function tag(images: string[]) {
  let last: unknown;
  for (const model of TAG_MODELS) {
    try {
      const parts = await gemini({
        model,
        input: [...images.map(jpeg), { type: "text", text: tagPrompt(images.length) }],
        generation_config: { thinking_level: "minimal" },
        response_format: { type: "text", mime_type: "application/json", schema: TAG_SCHEMA },
      }, 45_000); // Trois essais tiennent dans les 150 s de Supabase.
      const { items } = JSON.parse(parts.map((p) => p.type === "text" ? p.text ?? "" : "").join(""));
      if (items?.length !== images.length) throw new Error(`${items?.length} fiches pour ${images.length} photos`);
      return { items };
    } catch (e) {
      if (e instanceof Refused && ["api_key", "credit"].includes(e.code)) throw e; // Même refus avec tous les modèles.
      console.error(model, e instanceof Error ? e.message : e);
      last = e;
    }
  }
  throw last;
}

async function shop(image: string, hint: string) {
  const parts = await gemini({
    model: SHOP_MODEL,
    input: [jpeg(image), { type: "text", text: shopPrompt(hint) }],
    response_format: { type: "image", background: "transparent", mime_type: "image/png", aspect_ratio: "1:1", image_size: "1K" },
  }, 140_000);
  const data = parts.findLast((p) => p.type === "image" && p.data)?.data;
  if (!data) throw new Refused(502, "no_image");
  return { image: data };
}

const isImage = (i: unknown, max: number) => typeof i === "string" && i.length > 0 && i.length <= max;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "method" });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data: { user } } = await supabase.auth.getUser(token);
  if (!user?.email) return reply(401, { error: "auth" });
  // Sans liste d'adresses, tout est refusé : chaque appel compte dans ton quota ou ta facture.
  const allowed = (Deno.env.get("ALLOWED_EMAILS") ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(user.email.toLowerCase())) return reply(403, { error: "not_allowed" });

  let body: { tag?: string[]; image?: string; hint?: string };
  try { body = await req.json(); } catch { return reply(400, { error: "json" }); }
  try {
    if (Array.isArray(body.tag)) {
      if (!body.tag.length || body.tag.length > 8 || !body.tag.every((i) => isImage(i, 900_000))) return reply(400, { error: "input" });
      return reply(200, await tag(body.tag));
    }
    if (!isImage(body.image, 3_000_000)) return reply(400, { error: "input" });
    return reply(200, await shop(body.image!, String(body.hint ?? "").replace(/["\n]/g, " ").slice(0, 120)));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return e instanceof Refused ? reply(e.status, { error: e.code }) : reply(502, { error: "google" });
  }
});
