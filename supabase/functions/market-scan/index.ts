import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/*
 * ============================================================================
 * market-scan — Edge Function de relevé des prix marché (comp set filtré)
 * ============================================================================
 *
 * ÉTAT : prête à déployer. Les statistiques (médiane, P25, P75), le stockage
 * dans prix_marche et le filtrage par comp set sont COMPLETS et testables.
 * Le seul morceau qui dépend d'une DÉCISION PAYANTE de Marc est l'appel au
 * fournisseur de données externe (Apify ou autre). Par défaut provider='none'
 * → la fonction ne coûte RIEN et renvoie "non configuré".
 *
 * POUR ACTIVER (à faire par Marc quand il décide) :
 *   1. Choisir un fournisseur : Apify (scraper Airbnb/Booking) OU PriceLabs API.
 *   2. Créer le compte + obtenir une clé API.
 *   3. Enregistrer la config dans la table reglage :
 *        cle = 'market_scan_config'
 *        valeur = {
 *          "provider": "apify",
 *          "apify_token": "apify_api_xxx",
 *          "actor_airbnb": "tri_angle/airbnb-scraper",   // id de l'acteur Apify
 *          "max_results": 40,                              // annonces par bien
 *          "rayon_km": 3
 *        }
 *   4. Déployer cette fonction (Supabase dashboard > Edge Functions, ou CLI).
 *   5. Tester via le bouton "Scanner Airbnb & Booking" de la page Tarification.
 *
 * CONTRAT (identique à ce qu'attend le front-end dans renderTarifDyn) :
 *   POST { tenant_id, biens: [{id,nom,ville,secteur,lat,lng,nb_chambres,capacite,type}] }
 *   -> { ok:true, results:[{bien, secteur, airbnb:{count,median,min,max},
 *                           booking:{count,median,min,max}, global:{count,median}}] }
 *   -> { ok:false, error:"..." }
 * ============================================================================
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/* ---------- Statistiques ---------- */
function mediane(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}
function percentile(arr: number[], p: number): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))));
  return s[idx];
}

/* ---------- Filtrage comp set : garder les annonces comparables ----------
 * Même logique que filtrerConcurrentsParBien côté front :
 * chambres ±1, capacité ±2, même type si renseigné.
 */
function estComparable(annonce: any, bien: any): boolean {
  const ch = Number(bien.nb_chambres) || 0;
  const cap = Number(bien.capacite) || 0;
  const typ = (bien.type || '').toLowerCase();
  if (ch > 0 && annonce.bedrooms != null && Math.abs(Number(annonce.bedrooms) - ch) > 1) return false;
  if (cap > 0 && annonce.capacity != null && Math.abs(Number(annonce.capacity) - cap) > 2) return false;
  if (typ && annonce.propertyType && !String(annonce.propertyType).toLowerCase().includes(typ)) return false;
  return true;
}

/* ============================================================================
 * FOURNISSEUR DE DONNÉES — section pluggable (décision payante de Marc)
 * Retourne une liste d'annonces { price, bedrooms, capacity, propertyType }.
 * ============================================================================
 */
async function scrapeAnnonces(cfg: any, bien: any, plateforme: 'airbnb' | 'booking'): Promise<any[]> {
  if (!cfg || cfg.provider === 'none' || !cfg.provider) return [];

  if (cfg.provider === 'apify') {
    if (!cfg.apify_token) return [];
    const actor = plateforme === 'airbnb' ? (cfg.actor_airbnb || '') : (cfg.actor_booking || '');
    if (!actor) return [];
    /* Appel synchrone Apify : run-sync-get-dataset-items.
     * NB : le format d'input dépend de l'acteur choisi ; adapter 'input' ci-dessous
     * à la doc de l'acteur retenu. Ci-dessous un gabarit géo + dates générique. */
    const input = {
      locationQuery: bien.ville || bien.secteur,
      maxItems: cfg.max_results || 40,
      currency: 'MAD',
      // certains acteurs acceptent minBedrooms/maxBedrooms :
      minBedrooms: bien.nb_chambres ? Math.max(0, bien.nb_chambres - 1) : undefined,
      maxBedrooms: bien.nb_chambres ? bien.nb_chambres + 1 : undefined,
    };
    const url = `https://api.apify.com/v2/acts/${actor.replace('/', '~')}/run-sync-get-dataset-items?token=${cfg.apify_token}`;
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!r.ok) throw new Error(`Apify ${plateforme} : HTTP ${r.status}`);
    const items = await r.json();
    /* Normaliser : chaque acteur nomme ses champs différemment.
     * On tente les noms les plus courants (price/pricing, bedrooms, persons...). */
    return (Array.isArray(items) ? items : []).map((it: any) => ({
      price: Number(it.price?.rate ?? it.price ?? it.pricing?.rate ?? it.nightlyPrice ?? 0),
      bedrooms: it.bedrooms ?? it.numberOfBedrooms ?? null,
      capacity: it.persons ?? it.guests ?? it.maxGuests ?? null,
      propertyType: it.propertyType ?? it.roomType ?? it.type ?? null,
    })).filter((x: any) => x.price > 0);
  }

  /* Autres fournisseurs (PriceLabs API, etc.) : à brancher ici selon la décision. */
  return [];
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );
    const body = await req.json().catch(() => ({}));
    const { tenant_id, biens } = body;
    if (!tenant_id || !Array.isArray(biens)) {
      return new Response(JSON.stringify({ ok: false, error: 'tenant_id et biens requis' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    /* Config fournisseur depuis la table reglage */
    const { data: cfgRow } = await supabase.from('reglage').select('valeur')
      .eq('tenant_id', tenant_id).eq('cle', 'market_scan_config').maybeSingle();
    const cfg = (cfgRow && cfgRow.valeur) || { provider: 'none' };

    if (!cfg.provider || cfg.provider === 'none') {
      return new Response(JSON.stringify({
        ok: false,
        error: "Scraping non configuré. Enregistrez une clé fournisseur dans reglage (cle='market_scan_config'). Voir l'en-tête de la fonction market-scan.",
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const results: any[] = [];
    const dateReleve = new Date().toISOString().slice(0, 10);

    for (const bien of biens) {
      try {
        /* Scraper les deux plateformes */
        const [brutAirbnb, brutBooking] = await Promise.all([
          scrapeAnnonces(cfg, bien, 'airbnb').catch(() => []),
          scrapeAnnonces(cfg, bien, 'booking').catch(() => []),
        ]);
        /* Filtrer par comp set (chambres/capacité/type) */
        const airbnb = brutAirbnb.filter((a) => estComparable(a, bien)).map((a) => a.price);
        const booking = brutBooking.filter((a) => estComparable(a, bien)).map((a) => a.price);
        const tous = [...airbnb, ...booking];

        const statAir = { count: airbnb.length, median: mediane(airbnb), min: airbnb.length ? Math.min(...airbnb) : 0, max: airbnb.length ? Math.max(...airbnb) : 0 };
        const statBook = { count: booking.length, median: mediane(booking), min: booking.length ? Math.min(...booking) : 0, max: booking.length ? Math.max(...booking) : 0 };
        const statGlob = { count: tous.length, median: mediane(tous) };

        /* Stocker dans prix_marche (par bien + par plateforme) */
        if (tous.length) {
          const rows = [
            { tenant_id, bien_id: bien.id, secteur: bien.secteur, platform: 'global',
              prix_median: statGlob.median, prix_p25: percentile(tous, 25), prix_p75: percentile(tous, 75),
              nb_annonces: tous.length, date_releve: dateReleve },
          ];
          if (airbnb.length) rows.push({ tenant_id, bien_id: bien.id, secteur: bien.secteur, platform: 'airbnb',
            prix_median: statAir.median, prix_p25: percentile(airbnb, 25), prix_p75: percentile(airbnb, 75),
            nb_annonces: airbnb.length, date_releve: dateReleve });
          if (booking.length) rows.push({ tenant_id, bien_id: bien.id, secteur: bien.secteur, platform: 'booking',
            prix_median: statBook.median, prix_p25: percentile(booking, 25), prix_p75: percentile(booking, 75),
            nb_annonces: booking.length, date_releve: dateReleve });
          await supabase.from('prix_marche').insert(rows);
        }

        results.push({ bien: bien.nom, secteur: bien.secteur, airbnb: statAir, booking: statBook, global: statGlob });
      } catch (e) {
        results.push({ bien: bien.nom, secteur: bien.secteur, airbnb: { count: 0 }, booking: { count: 0 }, global: { count: 0, median: 0 }, erreur: String(e) });
      }
    }

    return new Response(JSON.stringify({ ok: true, results }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});
