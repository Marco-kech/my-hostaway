import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Réception des WhatsApp entrants (GREEN-API) -> table message de My Hostaway.
// Déployée sans vérification JWT : GREEN-API envoie le jeton réglé dans « webhookUrlToken »
// dans l'en-tête Authorization ; il est comparé au réglage « whatsapp_webhook_jeton ».
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: true });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: r } = await sb.from("reglage").select("valeur").eq("cle", "whatsapp_webhook_jeton").limit(1).maybeSingle();
  const attendu = r && typeof r.valeur === "string" ? r.valeur : "";
  const recu = (req.headers.get("authorization") || "").replace(/^(Bearer|Basic)\s+/i, "").trim();
  if (!attendu || recu !== attendu) return json({ ok: false, error: "non autorisé" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ ok: true, skipped: "corps illisible" }); }

  try {
    if (body?.typeWebhook !== "incomingMessageReceived") return json({ ok: true, skipped: body?.typeWebhook || "?" });
    const chatId = String(body?.senderData?.chatId || "");
    // Les groupes WhatsApp ne sont pas des conversations voyageur : on les ignore.
    if (chatId.endsWith("@g.us")) return json({ ok: true, skipped: "groupe" });

    const { data, error } = await sb.rpc("whatsapp_webhook", { p_body: body });
    if (error) return json({ ok: false, error: error.message });

    // Complément : numéro et nom de l'expéditeur, pour afficher le fil et pouvoir répondre.
    const tel = chatId.replace(/@c\.us$/, "").replace(/[^0-9]/g, "");
    const nom = String(body?.senderData?.senderName || body?.senderData?.chatName || "").slice(0, 120);
    if (body?.idMessage && tel) {
      await sb.from("message").update({ expediteur_tel: tel, expediteur_nom: nom || null }).eq("source_id", "wa_" + body.idMessage);
    }
    return json(data ?? { ok: true });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) });
  }
});
