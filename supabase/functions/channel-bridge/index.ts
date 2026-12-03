// Channel Bridge — Beds24 API v2
// Remplace Host Tools par Beds24 comme channel manager
// Documentation API : https://api.beds24.com/v2/docs
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BEDS24_BASE = "https://api.beds24.com/v2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

/* ───────── Auth : token refresh automatique ───────── */
interface Beds24Config {
  refreshToken: string;
  accessToken?: string;
  tokenExpiry?: string; // ISO
}

async function getBeds24Token(tenantId: string, sb: any): Promise<string> {
  const { data: row } = await sb
    .from("reglage")
    .select("valeur")
    .eq("tenant_id", tenantId)
    .eq("cle", "beds24")
    .single();
  if (!row?.valeur) throw new Error("Beds24 non configuré — ajoutez le refresh token dans Réglages.");
  const cfg: Beds24Config = typeof row.valeur === "string" ? JSON.parse(row.valeur) : row.valeur;
  if (!cfg.refreshToken) throw new Error("Beds24 refresh token manquant.");

  // Si access token encore valide (marge 5 min)
  if (cfg.accessToken && cfg.tokenExpiry) {
    const expiry = new Date(cfg.tokenExpiry).getTime();
    if (Date.now() < expiry - 5 * 60_000) return cfg.accessToken;
  }

  // Rafraîchir le token
  const res = await fetch(`${BEDS24_BASE}/authentication/token`, {
    method: "GET",
    headers: { "refreshToken": cfg.refreshToken },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Beds24 auth failed (${res.status}): ${txt}`);
  }
  const auth = await res.json();
  // auth = { token: "...", expiresIn: 86400 }
  const newToken = auth.token;
  const expiresIn = auth.expiresIn || 86400;
  const tokenExpiry = new Date(Date.now() + expiresIn * 1000).toISOString();

  // Sauvegarder le nouveau token
  const newCfg = { ...cfg, accessToken: newToken, tokenExpiry };
  await sb
    .from("reglage")
    .update({ valeur: newCfg })
    .eq("tenant_id", tenantId)
    .eq("cle", "beds24");

  return newToken;
}

async function beds24(token: string, method: string, path: string, body?: any) {
  const opts: RequestInit = {
    method,
    headers: { "token": token, "Content-Type": "application/json" },
  };
  if (body && method !== "GET") opts.body = JSON.stringify(body);
  // Pour GET avec query params, on les met dans l'URL
  const res = await fetch(`${BEDS24_BASE}${path}`, opts);
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Beds24 ${method} ${path} → ${res.status}: ${txt}`);
  }
  return res.json();
}

/* ───────── Actions ───────── */

// getListings → GET /properties
async function getListings(token: string) {
  const data = await beds24(token, "GET", "/properties");
  // Beds24 renvoie { success, count, data: [...] } ou directement un tableau
  const props = Array.isArray(data) ? data : (data.data || []);
  // Mapper vers le format attendu par le front
  const listings = props.map((p: any) => ({
    _id: String(p.propId || p.id),
    name: p.name || "",
    nickname: p.name || "",
    channel: "beds24",
    address: [p.address, p.city, p.country].filter(Boolean).join(", "),
    city: p.city || "",
    country: p.country || "",
    bedrooms: p.numBedrooms || 0,
    maxGuests: p.maxGuests || p.maxPeople || 0,
    bathrooms: p.numBathrooms || 0,
    basePrice: p.price || 0,
    description: p.description || "",
    photos: [],
    // Garder les données brutes Beds24
    _beds24: p,
  }));
  return { ok: true, data: { listings }, provider: "beds24" };
}

// getListing → GET /properties?id={propId}
async function getListing(token: string, params: any) {
  const propId = params.listingId || params.propId;
  if (!propId) throw new Error("listingId requis");
  const data = await beds24(token, "GET", `/properties?id=${propId}`);
  const props = Array.isArray(data) ? data : (data.data || []);
  const p = props[0];
  if (!p) throw new Error(`Propriété ${propId} non trouvée`);

  // Rooms pour connaître les canaux connectés
  let rooms: any[] = [];
  try {
    const roomData = await beds24(token, "GET", `/properties/${propId}/rooms`);
    rooms = Array.isArray(roomData) ? roomData : (roomData.data || []);
  } catch (_) { /* rooms optionnels */ }

  // Mapper les canaux connectés
  const channels: Record<string, any> = {};
  if (p.channelAirbnb || rooms.some((r: any) => r.channelAirbnb)) channels.Airbnb = { connected: true };
  if (p.channelBooking || rooms.some((r: any) => r.channelBooking)) channels.Booking = { connected: true };
  if (p.channelVrbo || rooms.some((r: any) => r.channelVrbo)) channels.HomeAway = { connected: true };

  return {
    ok: true,
    data: {
      _id: String(p.propId || p.id),
      name: p.name,
      channels,
      rooms,
      _beds24: p,
    },
    provider: "beds24",
  };
}

// getReservations → GET /bookings
async function getReservations(token: string, params: any, tenantId: string, sb: any) {
  // Par défaut : réservations futures + en cours
  const arrivalFrom = params?.arrivalFrom || new Date().toISOString().slice(0, 10);
  let path = `/bookings?arrivalFrom=${arrivalFrom}`;
  if (params?.listingId) path += `&propId=${params.listingId}`;

  const data = await beds24(token, "GET", path);
  const bookings = Array.isArray(data) ? data : (data.data || []);

  // Mapper vers le format My Hostaway
  const mapped = bookings.map((b: any) => ({
    _id: String(b.bookId || b.id),
    guestName: [b.firstName, b.lastName].filter(Boolean).join(" ") || b.guestName || "Voyageur",
    guestEmail: b.email || "",
    guestPhone: b.phone || b.mobile || "",
    checkIn: b.arrival || b.firstNight,
    checkOut: b.departure || b.lastNight,
    status: mapBeds24Status(b.status),
    channel: b.referer || b.bookingSource || "direct",
    totalPrice: b.price || 0,
    currency: b.currency || "MAD",
    numGuests: b.numAdult || 1,
    listingId: String(b.propId || ""),
    roomId: String(b.roomId || ""),
    notes: b.infoItems || "",
    _beds24: b,
  }));

  // Synchro locale si pas de listingId spécifique (synchro globale)
  let synced = 0;
  if (!params?.listingId) {
    for (const resa of mapped) {
      try {
        const { data: existing } = await sb
          .from("reservation")
          .select("id")
          .eq("tenant_id", tenantId)
          .eq("ref_externe", resa._id)
          .limit(1);
        if (existing && existing.length) {
          // Update
          await sb
            .from("reservation")
            .update({
              nom_voyageur: resa.guestName,
              email_voyageur: resa.guestEmail || null,
              tel_voyageur: resa.guestPhone || null,
              date_arrivee: resa.checkIn,
              date_depart: resa.checkOut,
              statut: resa.status,
              canal: resa.channel,
              montant: resa.totalPrice,
              nb_voyageurs: resa.numGuests,
            })
            .eq("id", existing[0].id);
          synced++;
        } else {
          // Trouver le bien lié
          const { data: lienBien } = await sb
            .from("canal_bien")
            .select("bien_id")
            .eq("tenant_id", tenantId)
            .eq("externe_id", resa.listingId)
            .limit(1);
          const bienId = lienBien?.[0]?.bien_id || null;
          await sb.from("reservation").insert({
            tenant_id: tenantId,
            bien_id: bienId,
            ref_externe: resa._id,
            nom_voyageur: resa.guestName,
            email_voyageur: resa.guestEmail || null,
            tel_voyageur: resa.guestPhone || null,
            date_arrivee: resa.checkIn,
            date_depart: resa.checkOut,
            statut: resa.status,
            canal: resa.channel,
            montant: resa.totalPrice,
            nb_voyageurs: resa.numGuests,
          });
          synced++;
        }
      } catch (_) { /* skip on error, continue */ }
    }
  }

  return {
    ok: true,
    data: { reservations: mapped, _synced: synced },
    provider: "beds24",
  };
}

function mapBeds24Status(s: string | number): string {
  // Beds24 statuts : 0=new, 1=confirmed, 2=cancelled, 3=black, 4=inquiry
  const m: Record<string, string> = {
    "0": "en_attente",
    "1": "confirmée",
    "2": "annulée",
    "3": "bloquée",
    "4": "demande",
    new: "en_attente",
    confirmed: "confirmée",
    cancelled: "annulée",
    black: "bloquée",
    inquiry: "demande",
  };
  return m[String(s)] || "confirmée";
}

// getCalendar → GET /inventory/rooms/calendar
async function getCalendar(token: string, params: any) {
  const propId = params.listingId || params.propId;
  if (!propId) throw new Error("listingId requis");

  // D'abord récupérer les rooms de cette propriété
  let rooms: any[] = [];
  try {
    const roomData = await beds24(token, "GET", `/properties/${propId}/rooms`);
    rooms = Array.isArray(roomData) ? roomData : (roomData.data || []);
  } catch (_) { }

  if (!rooms.length) {
    return { ok: true, data: { dates: [], rooms: [] }, provider: "beds24" };
  }

  // Calendrier pour les 90 prochains jours
  const startDate = params.startDate || new Date().toISOString().slice(0, 10);
  const endD = new Date(Date.now() + 90 * 864e5);
  const endDate = params.endDate || endD.toISOString().slice(0, 10);

  const allDates: any[] = [];
  for (const room of rooms) {
    const roomId = room.roomId || room.id;
    try {
      const calData = await beds24(
        token,
        "GET",
        `/inventory/rooms/${roomId}/calendar?startDate=${startDate}&endDate=${endDate}`
      );
      const days = Array.isArray(calData) ? calData : (calData.data || []);
      for (const d of days) {
        allDates.push({
          date: d.date,
          roomId,
          available: d.numAvail > 0 || d.available !== false,
          status: d.numAvail > 0 ? "available" : "blocked",
          price: d.price1 || d.price || 0,
          minStay: d.minStay || 1,
          _beds24: d,
        });
      }
    } catch (_) { /* skip room */ }
  }

  return { ok: true, data: { dates: allDates, rooms }, provider: "beds24" };
}

// pushPrices → POST /inventory/rooms/calendar
async function pushPrices(token: string, params: any) {
  const propId = params.listingId || params.propId;
  if (!propId) throw new Error("listingId requis");

  // Récupérer les rooms
  const roomData = await beds24(token, "GET", `/properties/${propId}/rooms`);
  const rooms = Array.isArray(roomData) ? roomData : (roomData.data || []);
  if (!rooms.length) throw new Error("Aucune room trouvée pour cette propriété");

  const prices = params.prices || [];
  if (!prices.length) throw new Error("Aucun prix à pousser");

  let updated = 0;
  for (const room of rooms) {
    const roomId = room.roomId || room.id;
    // Beds24 accepte un tableau de jours avec prix
    const calendarUpdates = prices.map((p: any) => ({
      date: p.date,
      price1: p.price,
      ...(p.minStay ? { minStay: p.minStay } : {}),
    }));

    try {
      await beds24(token, "POST", `/inventory/rooms/${roomId}/calendar`, calendarUpdates);
      updated++;
    } catch (e: any) {
      console.error(`Push prices room ${roomId}:`, e.message);
    }
  }

  return { ok: true, data: { updated, rooms: rooms.length }, provider: "beds24" };
}

// pushListing → PUT /properties (mise à jour du contenu)
async function pushListing(token: string, params: any) {
  const propId = params.listingId || params.propId;
  if (!propId) throw new Error("listingId requis");

  // Construire le payload Beds24
  const update: any = { propId: Number(propId) };
  if (params.name) update.name = params.name;
  if (params.maxGuests) update.maxPeople = params.maxGuests;
  if (params.address) update.address = typeof params.address === "string" ? params.address : "";
  if (params.basePrice) update.price = params.basePrice;

  // Descriptions
  if (params.notes) {
    const extractText = (obj: any): string => {
      if (!obj) return "";
      if (typeof obj === "string") return obj;
      if (obj.texts && Array.isArray(obj.texts)) {
        const fr = obj.texts.find((t: any) => t.language === "fr");
        const en = obj.texts.find((t: any) => t.language === "en");
        return (fr || en || obj.texts[0])?.value || "";
      }
      return obj.value || "";
    };
    if (params.notes.description) update.description = extractText(params.notes.description);
  }

  // Check-in / check-out
  if (params.checkInTime) update.checkinTime = String(params.checkInTime).padStart(2, "0") + ":00";
  if (params.checkOutTime) update.checkoutTime = String(params.checkOutTime).padStart(2, "0") + ":00";

  // Chambres / sdb
  if (params.bedrooms) update.numBedrooms = params.bedrooms;
  if (params.bathrooms) update.numBathrooms = params.bathrooms;

  const result = await beds24(token, "PUT", "/properties", [update]);
  return { ok: true, data: result, provider: "beds24" };
}

// getAccounts → pas d'équivalent direct, on retourne les canaux configurés
async function getAccounts(token: string) {
  // Beds24 gère les canaux dans les propriétés, pas comme des "comptes" séparés
  // On liste les propriétés et leurs connexions canal
  const data = await beds24(token, "GET", "/properties");
  const props = Array.isArray(data) ? data : (data.data || []);

  const accounts: any[] = [];
  const seen = new Set<string>();
  for (const p of props) {
    if (p.channelAirbnb && !seen.has("airbnb")) {
      accounts.push({ _id: "beds24-airbnb", type: "Airbnb", name: "Airbnb (Beds24)" });
      seen.add("airbnb");
    }
    if (p.channelBooking && !seen.has("booking")) {
      accounts.push({ _id: "beds24-booking", type: "Booking", name: "Booking.com (Beds24)" });
      seen.add("booking");
    }
    if (p.channelVrbo && !seen.has("vrbo")) {
      accounts.push({ _id: "beds24-vrbo", type: "HomeAway", name: "Vrbo (Beds24)" });
      seen.add("vrbo");
    }
  }
  return { ok: true, data: { accounts }, provider: "beds24" };
}

// publishListing → non supporté directement, les canaux se configurent dans le dashboard Beds24
async function publishListing(_token: string, _params: any) {
  return {
    ok: false,
    error: "La publication sur une plateforme se fait directement dans le tableau de bord Beds24 (Settings > Channels). My Hostaway gère ensuite la synchronisation des prix, calendriers et réservations.",
    provider: "beds24",
  };
}

// getErrors → pas d'équivalent direct
async function getErrors(_token: string) {
  return { ok: true, data: { errors: [] }, provider: "beds24" };
}

// setupAuth → échange invite code contre refresh token
async function setupAuth(params: any, tenantId: string, sb: any) {
  const inviteCode = params.inviteCode;
  if (!inviteCode) throw new Error("inviteCode requis");

  const res = await fetch(`${BEDS24_BASE}/authentication/setup`, {
    method: "GET",
    headers: { "code": inviteCode },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Setup auth failed (${res.status}): ${txt}`);
  }
  const auth = await res.json();
  // auth = { token: "refresh_token_value", expiresIn: ... }

  const cfg: Beds24Config = {
    refreshToken: auth.token,
  };

  // Sauvegarder dans reglage
  await sb.from("reglage").upsert(
    { tenant_id: tenantId, cle: "beds24", valeur: cfg },
    { onConflict: "tenant_id,cle" }
  );

  return { ok: true, data: { message: "Beds24 configuré avec succès" }, provider: "beds24" };
}

/* ════════════════════════════════════════════════════════════════════════
 * AJOUTS 3 déc. 2026 — pilotage étendu de Beds24 depuis My Hostaway
 * ⚠️ CODE PRÉPARÉ, NON TESTÉ : Beds24 est encore bloqué en mode essai.
 * À déployer + tester quand le compte Beds24 sera actif.
 * Ces actions utilisent le helper beds24(token, method, path, body) existant.
 * ════════════════════════════════════════════════════════════════════════ */

// createBooking → POST /bookings : pousser une réservation directe dans Beds24
// pour bloquer automatiquement Airbnb/Booking/VRBO sur ces dates.
// C'est LA fonction qui fait de My Hostaway le pilote : une résa saisie dans
// My Hostaway se propage à toutes les plateformes via Beds24.
async function createBooking(token: string, params: any) {
  const propId = params.listingId || params.propId;
  if (!propId) throw new Error("listingId (propId Beds24) requis");
  // Récupérer la première room de la propriété (ou roomId fourni)
  let roomId = params.roomId;
  if (!roomId) {
    const roomData = await beds24(token, "GET", `/properties/${propId}/rooms`);
    const rooms = Array.isArray(roomData) ? roomData : (roomData.data || []);
    if (!rooms.length) throw new Error("Aucune room pour cette propriété");
    roomId = rooms[0].roomId || rooms[0].id;
  }
  const booking: any = {
    roomId: Number(roomId),
    status: params.status || "confirmed", // confirmed | request | cancelled | black (blocage)
    arrival: params.arrivee,              // YYYY-MM-DD
    departure: params.depart,             // YYYY-MM-DD
    numAdult: params.nb_personnes || 1,
    firstName: params.prenom || "",
    lastName: params.nom || "Voyageur",
    email: params.email || "",
    phone: params.tel || "",
    price: params.prix_total || 0,
    notes: params.notes || "Réservation créée depuis My Hostaway",
  };
  // POST /bookings accepte un tableau
  const result = await beds24(token, "POST", "/bookings", [booking]);
  return { ok: true, data: result, provider: "beds24" };
}

// cancelBooking → POST /bookings avec statut cancelled (on n'efface pas, on annule)
async function cancelBooking(token: string, params: any) {
  const bookId = params.beds24_booking_id || params.bookId;
  if (!bookId) throw new Error("beds24_booking_id requis");
  const result = await beds24(token, "POST", "/bookings", [
    { id: Number(bookId), status: "cancelled" },
  ]);
  return { ok: true, data: result, provider: "beds24" };
}

// pushAvailability → POST /inventory/rooms/calendar : pousser le nombre de
// chambres disponibles par jour (numAvail). Essentiel pour un hôtel / riad
// multi-chambres où N chambres identiques se louent séparément.
async function pushAvailability(token: string, params: any) {
  const propId = params.listingId || params.propId;
  if (!propId) throw new Error("listingId requis");
  const roomData = await beds24(token, "GET", `/properties/${propId}/rooms`);
  const rooms = Array.isArray(roomData) ? roomData : (roomData.data || []);
  if (!rooms.length) throw new Error("Aucune room trouvée");
  // params.availability = [{date:'YYYY-MM-DD', numAvail:2, ...}]
  const avail = params.availability || [];
  if (!avail.length) throw new Error("Aucune disponibilité à pousser");
  let updated = 0;
  for (const room of rooms) {
    const roomId = room.roomId || room.id;
    const calendarUpdates = avail.map((a: any) => ({
      date: a.date,
      numAvail: a.numAvail,
      ...(a.minStay ? { minStay: a.minStay } : {}),
      ...(a.maxStay ? { maxStay: a.maxStay } : {}),
    }));
    try {
      await beds24(token, "POST", `/inventory/rooms/${roomId}/calendar`, calendarUpdates);
      updated++;
    } catch (e: any) {
      console.error(`Push availability room ${roomId}:`, e.message);
    }
  }
  return { ok: true, data: { updated, rooms: rooms.length }, provider: "beds24" };
}

// getAvailability → GET /inventory/rooms/availability : lire la dispo par date
async function getAvailability(token: string, params: any) {
  const propId = params.listingId || params.propId;
  if (!propId) throw new Error("listingId requis");
  const qs = new URLSearchParams();
  if (propId) qs.set("propId", String(propId));
  if (params.startDate) qs.set("startDate", params.startDate);
  if (params.endDate) qs.set("endDate", params.endDate);
  const data = await beds24(token, "GET", `/inventory/rooms/availability?${qs.toString()}`);
  return { ok: true, data, provider: "beds24" };
}

// deleteProperty → DELETE /properties : retirer une propriété de Beds24
async function deleteProperty(token: string, params: any) {
  const propId = params.listingId || params.propId;
  if (!propId) throw new Error("listingId requis");
  const data = await beds24(token, "DELETE", `/properties?id=${propId}`);
  return { ok: true, data, provider: "beds24" };
}

/* ───────── Handler principal ───────── */
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { action, tenant_id, params } = await req.json();
    if (!tenant_id) throw new Error("tenant_id requis");

    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

    // Action spéciale : setup (pas besoin de token)
    if (action === "setupAuth") {
      const result = await setupAuth(params || {}, tenant_id, sb);
      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Toutes les autres actions nécessitent un token
    const token = await getBeds24Token(tenant_id, sb);

    let result: any;
    switch (action) {
      case "getListings":
        result = await getListings(token);
        break;
      case "getListing":
        result = await getListing(token, params || {});
        break;
      case "getReservations":
        result = await getReservations(token, params || {}, tenant_id, sb);
        break;
      case "getCalendar":
        result = await getCalendar(token, params || {});
        break;
      case "pushPrices":
        result = await pushPrices(token, params || {});
        break;
      case "pushListing":
        result = await pushListing(token, params || {});
        break;
      case "publishListing":
        result = await publishListing(token, params || {});
        break;
      case "getAccounts":
        result = await getAccounts(token);
        break;
      case "getErrors":
        result = await getErrors(token);
        break;
      // ── Ajouts 3 déc. 2026 : pilotage étendu (à tester quand Beds24 actif) ──
      case "createBooking":
        result = await createBooking(token, params || {});
        break;
      case "cancelBooking":
        result = await cancelBooking(token, params || {});
        break;
      case "pushAvailability":
        result = await pushAvailability(token, params || {});
        break;
      case "getAvailability":
        result = await getAvailability(token, params || {});
        break;
      case "deleteProperty":
        result = await deleteProperty(token, params || {});
        break;
      default:
        result = { ok: false, error: `Action inconnue : ${action}` };
    }

    return new Response(JSON.stringify({ ...result, action, timestamp: new Date().toISOString() }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: e.message || String(e),
        provider: "beds24",
        timestamp: new Date().toISOString(),
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
