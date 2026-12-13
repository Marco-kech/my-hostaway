/**
 * DPM Conciergerie — Widget Fiche bien (présentation tirée de My Hostaway)
 * Affiche photos + caractéristiques + équipements + description d'un bien,
 * récupérés en direct depuis My Hostaway via son UUID. Zéro saisie manuelle.
 *
 * Usage :
 *   <div id="dpm-fiche" data-bien-id="UUID_DU_BIEN"></div>
 *   <script src="https://marco-kech.github.io/my-hostaway/widget-fiche.js"></script>
 */
(function () {
  'use strict';
  const SUPABASE_URL = 'https://eztwwzzjzwmhfzmcafyu.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_v8lL0wuTAC7uHpuNuzE8WQ_O8vIOgg4';
  const C = { vert:'#14352A', or:'#C9A227', creme:'#FBFAF6', gris:'#6b6f6c', ligne:'#e7e3d8', blanc:'#fff' };

  const style = document.createElement('style');
  style.textContent = `
    .dpm-fiche { font-family: Arial,'Helvetica Neue',sans-serif; max-width: 980px; margin: 0 auto 10px; color:${C.vert}; }
    .dpm-fiche-gal { display:grid; grid-template-columns: 2fr 1fr 1fr; grid-auto-rows: 150px; gap:8px; border-radius:14px; overflow:hidden; }
    .dpm-fiche-gal img { width:100%; height:100%; object-fit:cover; display:block; cursor:pointer; transition:filter .2s; }
    .dpm-fiche-gal img:hover { filter:brightness(1.05); }
    .dpm-fiche-gal .big { grid-row: span 2; grid-column: 1; height:100%; }
    .dpm-fiche-title { font-family:'Cormorant Garamond',Georgia,serif; font-size:2em; font-weight:600; margin:18px 0 2px; }
    .dpm-fiche-loc { color:${C.gris}; font-size:.95em; margin-bottom:14px; }
    .dpm-fiche-specs { display:flex; flex-wrap:wrap; gap:22px; padding:14px 0; border-top:1px solid ${C.ligne}; border-bottom:1px solid ${C.ligne}; margin-bottom:18px; }
    .dpm-fiche-spec { text-align:center; }
    .dpm-fiche-spec b { display:block; font-size:1.25em; color:${C.vert}; }
    .dpm-fiche-spec span { font-size:.72em; text-transform:uppercase; letter-spacing:.04em; color:${C.gris}; }
    .dpm-fiche-desc { line-height:1.7; font-size:1.02em; color:#2b322e; margin-bottom:22px; white-space:pre-line; }
    .dpm-fiche-eq-t { font-family:'Cormorant Garamond',Georgia,serif; font-size:1.35em; color:${C.vert}; margin:0 0 12px; }
    .dpm-fiche-eq { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:10px; }
    .dpm-fiche-eq span { background:${C.creme}; border:1px solid ${C.ligne}; color:${C.vert}; border-radius:20px; padding:6px 14px; font-size:.86em; }
    .dpm-fiche-lb { position:fixed; inset:0; background:rgba(20,53,42,.92); display:none; align-items:center; justify-content:center; z-index:99999; }
    .dpm-fiche-lb.on { display:flex; }
    .dpm-fiche-lb img { max-width:92%; max-height:88%; border-radius:8px; box-shadow:0 8px 40px rgba(0,0,0,.4); }
    .dpm-fiche-lb .x { position:absolute; top:18px; right:26px; color:#fff; font-size:34px; cursor:pointer; line-height:1; }
    .dpm-fiche-lb .nav { position:absolute; top:50%; transform:translateY(-50%); color:#fff; font-size:44px; cursor:pointer; padding:0 22px; user-select:none; }
    .dpm-fiche-lb .prev { left:4px; } .dpm-fiche-lb .next { right:4px; }
    @media (max-width:640px){ .dpm-fiche-gal{ grid-template-columns:1fr 1fr; grid-auto-rows:120px; } .dpm-fiche-gal .big{ grid-column:span 2; } .dpm-fiche-title{ font-size:1.5em; } }
  `;
  document.head.appendChild(style);

  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

  async function fetchBien(id){
    const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/bien_public', {
      method:'POST',
      headers:{ 'apikey':SUPABASE_KEY, 'Authorization':'Bearer '+SUPABASE_KEY, 'Content-Type':'application/json' },
      body: JSON.stringify({ p_bien_id:id })
    });
    if(!r.ok) throw new Error('http '+r.status);
    return await r.json();
  }

  function render(el, d){
    if(!d || !d.nom){ el.style.display='none'; return; }
    const photos = Array.isArray(d.photos)? d.photos : [];
    const loc = [d.quartier, d.ville].filter(Boolean).join(', ');
    const specs = [];
    if(d.capacite) specs.push(['Voyageurs', d.capacite]);
    if(d.chambres) specs.push(['Chambres', d.chambres]);
    if(d.sdb) specs.push(['Salles de bain', d.sdb]);
    if(d.surface) specs.push(['Surface', d.surface+' m²']);
    const gal = photos.length ? ('<div class="dpm-fiche-gal">' +
      photos.slice(0,5).map((u,i)=>`<img class="${i===0?'big':''}" src="${esc(u)}" data-i="${i}" alt="${esc(d.nom)}">`).join('') +
      '</div>') : '';
    const eq = (Array.isArray(d.equipements)&&d.equipements.length) ?
      ('<div class="dpm-fiche-eq-t">Équipements</div><div class="dpm-fiche-eq">' +
        d.equipements.map(e=>`<span>${esc(e)}</span>`).join('') + '</div>') : '';
    el.innerHTML = gal +
      `<div class="dpm-fiche-title">${esc(d.nom)}</div>` +
      (loc?`<div class="dpm-fiche-loc">📍 ${esc(loc)}</div>`:'') +
      (specs.length?('<div class="dpm-fiche-specs">'+specs.map(s=>`<div class="dpm-fiche-spec"><b>${esc(s[1])}</b><span>${esc(s[0])}</span></div>`).join('')+'</div>'):'') +
      (d.description?`<div class="dpm-fiche-desc">${esc(d.description)}</div>`:'') +
      eq;
    // lightbox
    if(photos.length){
      const lb = document.createElement('div'); lb.className='dpm-fiche-lb';
      lb.innerHTML = '<span class="x">×</span><span class="nav prev">‹</span><img><span class="nav next">›</span>';
      document.body.appendChild(lb);
      const img = lb.querySelector('img'); let cur=0;
      const show=i=>{ cur=(i+photos.length)%photos.length; img.src=photos[cur]; lb.classList.add('on'); };
      el.querySelectorAll('.dpm-fiche-gal img').forEach(im=>im.addEventListener('click',()=>show(+im.dataset.i)));
      lb.querySelector('.x').addEventListener('click',()=>lb.classList.remove('on'));
      lb.querySelector('.prev').addEventListener('click',()=>show(cur-1));
      lb.querySelector('.next').addEventListener('click',()=>show(cur+1));
      lb.addEventListener('click',e=>{ if(e.target===lb) lb.classList.remove('on'); });
    }
  }

  function init(){
    document.querySelectorAll('#dpm-fiche[data-bien-id]').forEach(async el=>{
      const id = el.getAttribute('data-bien-id'); if(!id) return;
      try{ render(el, await fetchBien(id)); }catch(e){ el.style.display='none'; }
    });
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
