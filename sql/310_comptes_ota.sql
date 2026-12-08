-- 310 — Multi-comptes OTA (8 déc. 2026)
-- Permet de gérer PLUSIEURS comptes par plateforme (ex. un hôtel avec son propre compte Booking,
-- un propriétaire avec son compte Airbnb…) et de choisir, pour chaque bien, sur quel compte il part.
-- Additif et rejouable. Les sélecteurs par bien sont stockés dans bien.parametres (pas de colonne ajoutée).

create table if not exists compte_ota (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenant(id) on delete cascade,
  nom text not null,                       -- libellé lisible : « Hôtel Atlas — Booking », « M. Benali — Airbnb »
  canal text not null,                     -- airbnb | booking | vrbo | expedia | agoda | trip | google | autre
  proprietaire_id uuid references proprietaire(id) on delete set null, -- optionnel : à quel propriétaire ce compte appartient
  identifiant_compte text,                 -- identifiant côté OTA (hotel id Booking, username Airbnb…)
  reference_beds24 text,                   -- référence côté Beds24 (sous-compte / propId), remplie au branchement
  notes text,
  actif boolean not null default true,
  cree_le timestamptz not null default now()
);

create index if not exists idx_compte_ota_tenant on compte_ota(tenant_id);
create index if not exists idx_compte_ota_canal on compte_ota(tenant_id, canal);

-- RLS (même patron que les autres tables : isolation par tenant)
alter table compte_ota enable row level security;
drop policy if exists compte_ota_sel on compte_ota;
create policy compte_ota_sel on compte_ota for select using (app_is_member(tenant_id));
drop policy if exists compte_ota_ins on compte_ota;
create policy compte_ota_ins on compte_ota for insert with check (app_is_member(tenant_id));
drop policy if exists compte_ota_upd on compte_ota;
create policy compte_ota_upd on compte_ota for update using (app_is_member(tenant_id));
drop policy if exists compte_ota_del on compte_ota;
create policy compte_ota_del on compte_ota for delete using (app_is_member(tenant_id));

-- Retour arrière (si besoin) : drop table compte_ota;
