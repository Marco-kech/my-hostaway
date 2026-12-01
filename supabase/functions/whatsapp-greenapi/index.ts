import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(supabaseUrl, supabaseKey);

    // Get Green API credentials from reglage table
    const { data: reglData } = await sb
      .from("reglage")
      .select("valeur")
      .eq("cle", "whatsapp")
      .single();

    if (!reglData?.valeur) {
      return new Response(JSON.stringify({ error: "WhatsApp non configuré" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const config = typeof reglData.valeur === "string" 
      ? JSON.parse(reglData.valeur) 
      : reglData.valeur;
    
    const { idInstance, apiTokenInstance, apiUrl } = config;
    if (!idInstance || !apiTokenInstance) {
      return new Response(JSON.stringify({ error: "Identifiants Green API manquants" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const baseUrl = apiUrl || `https://${idInstance.toString().slice(0,4)}.api.greenapi.com`;
    const body = await req.json();
    const { action, chatId, message, phone, fileName, fileUrl, caption } = body;

    let endpoint: string;
    let payload: Record<string, unknown>;

    switch (action) {
      case "sendMessage":
        endpoint = `${baseUrl}/waInstance${idInstance}/sendMessage/${apiTokenInstance}`;
        payload = { chatId: chatId || `${phone}@c.us`, message };
        break;

      case "sendFileByUrl":
        endpoint = `${baseUrl}/waInstance${idInstance}/sendFileByUrl/${apiTokenInstance}`;
        payload = { chatId: chatId || `${phone}@c.us`, urlFile: fileUrl, fileName: fileName || "file", caption: caption || "" };
        break;

      case "getStateInstance":
        endpoint = `${baseUrl}/waInstance${idInstance}/getStateInstance/${apiTokenInstance}`;
        payload = {};
        break;

      case "checkWhatsapp":
        endpoint = `${baseUrl}/waInstance${idInstance}/checkWhatsapp/${apiTokenInstance}`;
        payload = { phoneNumber: Number(phone) };
        break;

      case "getChatHistory":
        endpoint = `${baseUrl}/waInstance${idInstance}/getChatHistory/${apiTokenInstance}`;
        payload = { chatId: chatId || `${phone}@c.us`, count: body.count || 50 };
        break;

      case "lastIncomingMessages":
        endpoint = `${baseUrl}/waInstance${idInstance}/lastIncomingMessages/${apiTokenInstance}`;
        payload = { minutes: body.minutes || 1440 };
        break;

      default:
        return new Response(JSON.stringify({ error: `Action inconnue: ${action}` }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
    }

    // Call Green API
    const method = action === "getStateInstance" ? "GET" : "POST";
    const fetchOpts: RequestInit = method === "GET" 
      ? { method } 
      : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) };

    const apiRes = await fetch(endpoint, fetchOpts);
    const apiData = await apiRes.json();

    // Log the message in the database if it's a send action
    if ((action === "sendMessage" || action === "sendFileByUrl") && apiRes.ok) {
      const tenantId = body.tenantId;
      if (tenantId) {
        await sb.from("message").insert({
          tenant_id: tenantId,
          nom: body.nomVoyageur || "Voyageur",
          canal: "whatsapp",
          sens: "sortant",
          sujet: body.sujet || "",
          corps: message || caption || "",
          reservation_id: body.reservationId || null,
          cree_le: new Date().toISOString(),
        }).then(() => {});
      }
    }

    return new Response(JSON.stringify(apiData), {
      status: apiRes.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });

  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
});
