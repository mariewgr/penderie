// Fonction « boutique » : une IA de Google redessine la photo d'un vêtement comme une photo de catalogue.
// Secrets requis : GEMINI_API_KEY (projet Google avec facturation), ALLOWED_EMAILS (adresses séparées par des virgules).
import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MODEL = "gemini-nano-banana-3";
const prompt = (hint: string) => `Turn this snapshot into a clean product catalog photo of the clothing item it shows${hint ? ` (the owner describes it as: "${hint}")` : ""}.

Keep the item itself strictly identical: same colors, fabric, texture, pattern and pattern placement, logos, printed text letter for letter, buttons, zips, seams, cut, length and proportions. Never restyle it, and never add a logo, text, detail or accessory that is not visible.

Change only the presentation: front view, upright and symmetrical, neatly arranged as if on an invisible mannequin, creases gently smoothed, soft even neutral lighting. Remove any person, hanger, furniture and other objects. For shoes, show every shoe of the pair that is visible. If a small part is hidden, complete it in the plainest way.

Show the whole item, centered, filling about 90% of the frame, isolated on a transparent background, without any shadow.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { error: "method" });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!);
  const { data: { user } } = await supabase.auth.getUser(token);
  if (!user?.email) return reply(401, { error: "auth" });
  // Sans liste d'adresses, tout est refusé : chaque image est facturée.
  const allowed = (Deno.env.get("ALLOWED_EMAILS") ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(user.email.toLowerCase())) return reply(403, { error: "not_allowed" });

  let body: { image?: string; hint?: string };
  try { body = await req.json(); } catch { return reply(400, { error: "json" }); }
  if (typeof body.image !== "string" || !body.image || body.image.length > 3_000_000) return reply(400, { error: "input" });
  const hint = String(body.hint ?? "").replace(/["\n]/g, " ").slice(0, 120);

  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY") ?? "", "Content-Type": "application/json", "Api-Revision": "2026-05-20" },
      body: JSON.stringify({
        model: MODEL,
        store: false, // Google ne garde pas l'échange dans l'historique du projet.
        input: [{ type: "image", mime_type: "image/jpeg", data: body.image }, { type: "text", text: prompt(hint) }],
        response_format: { type: "image", background: "transparent", mime_type: "image/png", aspect_ratio: "1:1", image_size: "1K" },
      }),
      signal: AbortSignal.timeout(140_000),
    });
    if (!res.ok) {
      const text = await res.text();
      console.error(res.status, text.slice(0, 1000));
      if (/API_KEY_INVALID|API key/i.test(text)) return reply(502, { error: "api_key" });
      if (/billing|free.?tier/i.test(text)) return reply(502, { error: "billing" });
      return res.status === 429 ? reply(429, { error: "rate" }) : reply(502, { error: "google" });
    }
    const out = await res.json();
    type Part = { type: string; data?: string };
    const parts: Part[] = (out.steps ?? []).filter((s: { type: string }) => s.type === "model_output").flatMap((s: { content?: Part[] }) => s.content ?? []);
    const image = parts.findLast((p) => p.type === "image" && p.data)?.data;
    if (!image) { console.error("pas d'image", out.status); return reply(502, { error: "no_image" }); }
    return reply(200, { image });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return reply(502, { error: "google" });
  }
});
