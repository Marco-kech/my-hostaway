/**
 * DPM Conciergerie — Widget Calendrier de Disponibilités et de Tarifs
 *
 * Source unique : My Hostaway (Supabase).
 *   - calendar_public        → disponibilités + tarif réel jour par jour
 *   - demande_reservation_public → enregistre la demande dans My Hostaway
 *
 * Usage :
 *   <div id="dpm-calendar" data-bien-id="UUID"></div>
 *   <script src="https://marco-kech.github.io/my-hostaway/widget-calendar.js"></script>
 *
 * Options (attributs) :
 *   data-months   nombre de mois chargés (défaut 12, max 18)
 *   data-contact  URL de repli si la demande ne peut pas partir
 *   data-demande  "non" pour un calendrier en lecture seule
 */
(function () {
  'use strict';

  // ── Config ──
  const SUPABASE_URL = 'https://eztwwzzjzwmhfzmcafyu.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_v8lL0wuTAC7uHpuNuzE8WQ_O8vIOgg4';

  // ── Couleurs DPM ──
  const C = {
    vert: '#14352A',
    or: '#C9A227',
    creme: '#FBFAF6',
    vertClair: '#EEF5EF',
    vertBord: '#B9D2BF',
    rougeClair: '#FBEFEF',
    blanc: '#ffffff',
    gris: '#6B6B63'
  };

  const MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
    'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
  const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

  // ── Styles ──
  const style = document.createElement('style');
  style.textContent = `
    .dpm-cal { font-family: Arial, 'Helvetica Neue', sans-serif; max-width: 460px; margin: 0 auto; background: ${C.blanc}; border-radius: 12px; box-shadow: 0 2px 16px rgba(0,0,0,0.10); overflow: hidden; color: #2B2B28; }
    .dpm-cal-header { background: ${C.vert}; color: ${C.blanc}; padding: 14px 18px; }
    .dpm-cal-header h3 { margin: 0; font-family: 'Cormorant Garamond', Georgia, serif; font-size: 1.2em; font-weight: 600; }
    .dpm-cal-header p { margin: 4px 0 0; font-size: .78em; opacity: .8; }
    .dpm-cal-nav { display: flex; justify-content: center; align-items: center; gap: 14px; padding: 12px 10px 4px; }
    .dpm-cal-nav button { background: none; border: 1.5px solid ${C.vertBord}; color: ${C.vert}; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; font-size: 15px; line-height: 1; }
    .dpm-cal-nav button:hover:not(:disabled) { background: ${C.creme}; border-color: ${C.or}; }
    .dpm-cal-nav button:disabled { opacity: .3; cursor: default; }
    .dpm-cal-month { font-size: .95em; min-width: 150px; text-align: center; font-weight: 600; color: ${C.vert}; }
    .dpm-cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; padding: 8px 10px 4px; }
    .dpm-cal-dow { text-align: center; font-size: .68em; font-weight: 700; color: #9a9a92; padding: 4px 0; text-transform: uppercase; }
    .dpm-cal-day { text-align: center; padding: 6px 1px 5px; border-radius: 8px; font-size: .85em; cursor: default; line-height: 1.12; min-height: 46px; border: 1px solid transparent; }
    .dpm-cal-day .n { display: block; font-weight: 600; }
    .dpm-cal-day .p { display: block; font-size: .64em; color: ${C.gris}; margin-top: 1px; white-space: nowrap; }
    .dpm-cal-day .e { display: block; font-size: .58em; color: #9a9a92; white-space: nowrap; }
    .dpm-cal-day.libre { background: ${C.vertClair}; border-color: ${C.vertBord}; color: ${C.vert}; cursor: pointer; }
    .dpm-cal-day.libre:hover { border-color: ${C.or}; }
    .dpm-cal-day.occupe { background: ${C.rougeClair}; color: #b3534f; }
    .dpm-cal-day.occupe .n { text-decoration: line-through; }
    .dpm-cal-day.passe { color: #ccc; }
    .dpm-cal-day.bord { background: ${C.vert}; border-color: ${C.vert}; color: ${C.blanc}; }
    .dpm-cal-day.bord .p { color: rgba(255,255,255,.8); }
    .dpm-cal-day.bord .e { color: rgba(255,255,255,.6); }
    .dpm-cal-day.dans { background: ${C.or}; border-color: ${C.or}; color: ${C.vert}; }
    .dpm-cal-day.dans .p { color: rgba(20,53,42,.8); }
    .dpm-cal-day.dans .e { color: rgba(20,53,42,.6); }
    .dpm-cal-legend { display: flex; gap: 14px; justify-content: center; padding: 6px 14px 10px; font-size: .74em; color: ${C.gris}; flex-wrap: wrap; }
    .dpm-cal-legend span { display: flex; align-items: center; gap: 5px; }
    .dpm-cal-legend .dot { width: 11px; height: 11px; border-radius: 3px; display: inline-block; }
    .dpm-cal-pied { border-top: 1px solid #eee; padding: 14px 16px 16px; background: ${C.creme}; }
    .dpm-cal-aide { font-size: .8em; color: ${C.gris}; text-align: center; margin: 0; line-height: 1.5; }
    .dpm-cal-recap { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 10px; }
    .dpm-cal-recap .d { font-size: .82em; color: ${C.vert}; }
    .dpm-cal-recap .t { font-size: 1.05em; font-weight: bold; color: ${C.vert}; white-space: nowrap; text-align: right; }
    .dpm-cal-recap .t small { display: block; font-size: .68em; font-weight: normal; color: ${C.gris}; margin-top: 2px; }
    .dpm-cal-detail { font-size: .74em; color: ${C.gris}; margin: -6px 0 10px; }
    .dpm-cal-btn { display: block; width: 100%; box-sizing: border-box; padding: 12px 16px; border: 0; border-radius: 8px; background: ${C.or}; color: ${C.vert}; font-weight: bold; font-size: .95em; cursor: pointer; font-family: inherit; text-align: center; text-decoration: none; }
    .dpm-cal-btn:hover { filter: brightness(1.06); }
    .dpm-cal-btn:disabled { opacity: .45; cursor: default; filter: none; }
    .dpm-cal-lien { display: block; width: 100%; margin-top: 8px; background: none; border: 0; color: ${C.gris}; font-size: .78em; text-decoration: underline; cursor: pointer; font-family: inherit; }
    .dpm-cal-form label { display: block; margin: 0 0 9px; font-size: .78em; color: ${C.vert}; font-weight: bold; }
    .dpm-cal-form input, .dpm-cal-form textarea { width: 100%; box-sizing: border-box; margin-top: 4px; padding: 9px 11px; border: 1px solid #E4DCC2; border-radius: 7px; background: ${C.blanc}; font: inherit; font-size: .9em; font-weight: normal; color: #2B2B28; }
    .dpm-cal-form textarea { min-height: 62px; resize: vertical; }
    .dpm-cal-deux { display: flex; gap: 9px; }
    .dpm-cal-deux label { flex: 1; }
    .dpm-cal-msg { padding: 11px 13px; border-radius: 8px; font-size: .82em; line-height: 1.5; margin-bottom: 10px; }
    .dpm-cal-msg.ok { background: #EEF5EF; border: 1px solid ${C.vert}; color: ${C.vert}; }
    .dpm-cal-msg.err { background: ${C.rougeClair}; border: 1px solid #9B3B3B; color: #7A2A2A; }
    .dpm-cal-loading { text-align: center; padding: 40px; color: #999; }
    @media (max-width: 480px) {
      .dpm-cal { max-width: 100%; }
      .dpm-cal-day { padding: 5px 0 4px; font-size: .8em; min-height: 42px; }
      .dpm-cal-day .p { font-size: .56em; }
      .dpm-cal-day .e { font-size: .52em; }
      .dpm-cal-deux { flex-direction: column; gap: 0; }
    }
    /* L'ancien calendrier statique du plugin WordPress (prix figé, symbole € en dur) est remplacé par ce widget */
    .dpm-bloc:has(.dpm-cal[data-prix]) { display: none !important; }
    .dpm-cal[data-prix] { display: none !important; }
  `;
  document.head.appendChild(style);

  // ── Outils ──
  const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const plusJours = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const nuitsEntre = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
  const echappe = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function money(v, devise) {
    const n = Math.round(Number(v) || 0);
    const esp = n.toLocaleString('fr-FR').replace(/\u202f/g, ' ');
    return devise === 'EUR' || devise === '€' ? esp + ' €' : esp + ' ' + (devise || 'MAD');
  }
  const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin',
    'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function jourLong(s) {
    const d = new Date(s + 'T12:00:00');
    return d.getDate() + ' ' + MOIS_COURT[d.getMonth()];
  }

  async function rpc(nom, corps) {
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + nom, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
      body: JSON.stringify(corps)
    });
    if (!r.ok) throw new Error('rpc ' + nom + ' ' + r.status);
    return r.json();
  }

  // ── Widget ──
  async function init() {
    const el = document.getElementById('dpm-calendar');
    if (!el) return;
    document.querySelectorAll('#dpm-calendar').forEach(n => { if (n !== el) n.remove(); });

    const bienId = el.dataset.bienId;
    const mois = Math.min(Math.max(parseInt(el.dataset.months || '12', 10) || 12, 1), 18);
    const urlContact = el.dataset.contact || '';
    const demandeActive = (el.dataset.demande || 'oui') !== 'non';

    if (!bienId) { el.innerHTML = '<div class="dpm-cal"><div class="dpm-cal-loading">Calendrier non configuré.</div></div>'; return; }

    el.innerHTML = '<div class="dpm-cal"><div class="dpm-cal-loading">Chargement du calendrier…</div></div>';

    let data;
    try {
      data = await rpc('calendar_public', { p_bien_id: bienId, p_months: mois });
      if (!data || data.error) throw new Error(data && data.error);
    } catch (e) {
      el.innerHTML = '<div class="dpm-cal"><div class="dpm-cal-loading">Disponibilités momentanément indisponibles.'
        + (urlContact ? ' <a href="' + echappe(urlContact) + '">Nous contacter</a>' : '') + '</div></div>';
      return;
    }

    const devise = data.devise || 'MAD';
    // Taux de conversion identique à celui poussé aux OTA (Réglages → conversion OTA)
    const taux = Number(data.taux_eur) > 0 && devise !== 'EUR' ? Number(data.taux_eur) : 0;
    const eur = v => (taux ? money(Number(v) / taux, 'EUR') : '');
    const nuitsMin = Math.max(parseInt(data.nuits_min, 10) || 1, 1);
    // Frais ajoutés au prix : ménage (une fois par séjour) et taxe de séjour (par personne et par nuit)
    const menage = Number(data.frais_menage) || 0;
    const taxeNuit = Number(data.taxe_sejour_nuit) || 0;
    const parJour = {};
    (data.days || []).forEach(j => { parJour[j.d] = j; });
    const dates = Object.keys(parJour).sort();
    const premier = dates[0] || iso(new Date());
    const dernier = dates[dates.length - 1] || premier;

    let vue = new Date(premier + 'T12:00:00');
    let arrivee = null, depart = null, vueForm = false, avis = null;

    const libre = d => parJour[d] && parJour[d].libre;
    const prix = d => (parJour[d] ? Number(parJour[d].p) : null);

    function totalSejour() {
      if (!arrivee || !depart) return 0;
      let t = 0;
      for (let d = arrivee; d < depart; d = plusJours(d, 1)) t += prix(d) || 0;
      return t;
    }
    function plageLibre(a, b) {
      for (let d = a; d < b; d = plusJours(d, 1)) if (!libre(d)) return false;
      return true;
    }

    function choisir(d) {
      avis = null;
      if (!libre(d)) return;
      if (!arrivee || (arrivee && depart)) { arrivee = d; depart = null; dessiner(); return; }
      if (d <= arrivee) { arrivee = d; depart = null; dessiner(); return; }
      if (!plageLibre(arrivee, d)) { avis = { t: 'err', m: 'Une date est déjà réservée dans cette période. Choisissez un autre départ.' }; dessiner(); return; }
      if (nuitsEntre(arrivee, d) < nuitsMin) { avis = { t: 'err', m: 'Séjour minimum : ' + nuitsMin + ' nuit' + (nuitsMin > 1 ? 's' : '') + '.' }; dessiner(); return; }
      depart = d; dessiner();
    }

    function grilleHTML() {
      const an = vue.getFullYear(), m = vue.getMonth();
      const dernierJour = new Date(an, m + 1, 0).getDate();
      let dow = new Date(an, m, 1).getDay(); dow = dow === 0 ? 6 : dow - 1;
      let h = JOURS.map(j => '<div class="dpm-cal-dow">' + j + '</div>').join('');
      for (let i = 0; i < dow; i++) h += '<div class="dpm-cal-day"></div>';
      for (let n = 1; n <= dernierJour; n++) {
        const d = an + '-' + String(m + 1).padStart(2, '0') + '-' + String(n).padStart(2, '0');
        const j = parJour[d];
        let cls = 'dpm-cal-day', p = '';
        if (!j) cls += ' passe';
        else if (!j.libre) cls += ' occupe';
        else {
          cls += ' libre';
          p = '<span class="p">' + money(j.p, devise) + '</span>'
            + (taux ? '<span class="e">' + eur(j.p) + '</span>' : '');
        }
        if (arrivee && (d === arrivee || d === depart)) cls = 'dpm-cal-day bord';
        else if (arrivee && depart && d > arrivee && d < depart) cls = 'dpm-cal-day dans';
        h += '<div class="' + cls + '" data-d="' + d + '"><span class="n">' + n + '</span>' + p + '</div>';
      }
      return h;
    }

    function piedHTML() {
      if (avis && avis.t === 'ok') {
        return '<div class="dpm-cal-msg ok">' + echappe(avis.m) + '</div>';
      }
      let h = '';
      if (avis) h += '<div class="dpm-cal-msg err">' + echappe(avis.m) + '</div>';

      if (!arrivee) {
        h += '<p class="dpm-cal-aide">Cliquez sur votre date d\'arrivée, puis sur votre date de départ. Les tarifs affichés sont ceux de chaque nuit.</p>';
        return h;
      }
      if (!depart) {
        h += '<p class="dpm-cal-aide">Arrivée le <strong>' + jourLong(arrivee) + '</strong> — choisissez maintenant votre date de départ.</p>'
          + '<button class="dpm-cal-lien" data-act="annuler">Effacer la sélection</button>';
        return h;
      }

      const n = nuitsEntre(arrivee, depart), heb = totalSejour(), t = heb + menage;
      h += '<div class="dpm-cal-recap"><span class="d">Du <strong>' + jourLong(arrivee) + '</strong> au <strong>' + jourLong(depart)
        + '</strong></span><span class="t">' + money(t, devise)
        + (taux ? '<small>soit ' + eur(t) + '</small>' : '') + '</span></div>'
        + '<p class="dpm-cal-detail">' + n + ' nuit' + (n > 1 ? 's' : '') + ' · soit ' + money(heb / n, devise)
        + (taux ? ' (' + eur(heb / n) + ')' : '') + ' la nuit en moyenne</p>'
        + (menage ? '<p class="dpm-cal-detail">Hébergement ' + money(heb, devise) + ' + ménage ' + money(menage, devise)
          + (taux ? ' (' + eur(menage) + ')' : '') + ', une fois par séjour</p>' : '')
        + (taxeNuit ? '<p class="dpm-cal-detail">Taxe de séjour en plus : ' + money(taxeNuit, devise)
          + (taux ? ' (' + eur(taxeNuit) + ')' : '') + ' par personne et par nuit, ajoutée selon le nombre de voyageurs</p>' : '');

      if (!demandeActive) {
        h += urlContact ? '<a class="dpm-cal-btn" href="' + echappe(urlContact) + '">Demander cette réservation</a>' : '';
        h += '<button class="dpm-cal-lien" data-act="annuler">Changer les dates</button>';
        return h;
      }

      if (!vueForm) {
        h += '<button class="dpm-cal-btn" data-act="form">Demander cette réservation</button>'
          + '<button class="dpm-cal-lien" data-act="annuler">Changer les dates</button>';
        return h;
      }

      h += '<form class="dpm-cal-form" data-act="envoyer">'
        + '<div class="dpm-cal-deux">'
        + '<label>Nom et prénom<input name="nom" required maxlength="120"></label>'
        + '<label>Voyageurs<input name="voyageurs" type="number" min="1" max="30" value="2"></label>'
        + '</div>'
        + '<div class="dpm-cal-deux">'
        + '<label>E-mail<input name="email" type="email" required maxlength="160"></label>'
        + '<label>Téléphone<input name="tel" maxlength="40"></label>'
        + '</div>'
        + '<label>Message (facultatif)<textarea name="message" maxlength="800"></textarea></label>'
        + '<button class="dpm-cal-btn" type="submit">Envoyer ma demande</button>'
        + '</form>'
        + '<button class="dpm-cal-lien" data-act="annuler">Changer les dates</button>';
      return h;
    }

    function dessiner() {
      const an = vue.getFullYear(), m = vue.getMonth();
      const avant = iso(new Date(an, m, 1)) > premier;
      const apres = iso(new Date(an, m + 1, 1)) <= dernier;
      el.innerHTML =
        '<div class="dpm-cal">'
        + '<div class="dpm-cal-header"><h3>Disponibilités et tarifs</h3><p>Mis à jour en direct depuis nos plannings</p></div>'
        + '<div class="dpm-cal-nav"><button data-act="prec"' + (avant ? '' : ' disabled') + '>◀</button>'
        + '<div class="dpm-cal-month">' + MOIS[m] + ' ' + an + '</div>'
        + '<button data-act="suiv"' + (apres ? '' : ' disabled') + '>▶</button></div>'
        + '<div class="dpm-cal-grid">' + grilleHTML() + '</div>'
        + '<div class="dpm-cal-legend">'
        + '<span><span class="dot" style="background:' + C.vertClair + ';border:1px solid ' + C.vertBord + '"></span> Libre</span>'
        + '<span><span class="dot" style="background:' + C.rougeClair + ';border:1px solid #e3b7b5"></span> Réservé</span>'
        + '<span><span class="dot" style="background:' + C.or + '"></span> Votre séjour</span>'
        + '</div>'
        + '<div class="dpm-cal-pied">' + piedHTML() + '</div>'
        + '</div>';
    }

    el.addEventListener('click', ev => {
      const jour = ev.target.closest('[data-d]');
      if (jour) { choisir(jour.dataset.d); return; }
      const b = ev.target.closest('[data-act]');
      if (!b || b.tagName === 'FORM') return;
      const a = b.dataset.act;
      if (a === 'prec') { vue = new Date(vue.getFullYear(), vue.getMonth() - 1, 1); dessiner(); }
      else if (a === 'suiv') { vue = new Date(vue.getFullYear(), vue.getMonth() + 1, 1); dessiner(); }
      else if (a === 'form') { vueForm = true; avis = null; dessiner(); }
      else if (a === 'annuler') { arrivee = null; depart = null; vueForm = false; avis = null; dessiner(); }
    });

    el.addEventListener('submit', async ev => {
      const f = ev.target.closest('form[data-act="envoyer"]');
      if (!f) return;
      ev.preventDefault();
      const bouton = f.querySelector('button[type="submit"]');
      bouton.disabled = true; bouton.textContent = 'Envoi…';
      const v = n => (f.elements[n] ? f.elements[n].value.trim() : '');
      try {
        const r = await rpc('demande_reservation_public', {
          p_bien_id: bienId, p_arrivee: arrivee, p_depart: depart,
          p_nom: v('nom'), p_email: v('email'), p_tel: v('tel'),
          p_voyageurs: parseInt(v('voyageurs'), 10) || null, p_message: v('message')
        });
        if (r && r.ok) {
          avis = {
            t: 'ok',
            m: 'Demande envoyée. Nous vérifions la disponibilité et nous vous répondons sous 24 h ouvrées'
              + (r.doublon ? '.' : ' — séjour du ' + jourLong(arrivee) + ' au ' + jourLong(depart) + ', '
                + money(Number(r.total) || (totalSejour() + menage), devise) + (taux ? ' (' + eur(Number(r.total) || (totalSejour() + menage)) + ')' : '')
                + ((Number(r.menage) || Number(r.taxe_sejour)) ? ', ménage et taxe de séjour compris' : '') + '.')
          };
          vueForm = false;
        } else {
          avis = { t: 'err', m: (r && r.erreur) || 'Envoi impossible. Réessayez dans un instant.' };
        }
      } catch (e) {
        avis = { t: 'err', m: 'Envoi impossible. Réessayez dans un instant' + (urlContact ? ', ou écrivez-nous depuis la page Contact.' : '.') };
      }
      dessiner();
    });

    dessiner();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
