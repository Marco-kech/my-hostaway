-- ============================================================
-- 300_pricing_v3.sql
-- Migrations pour la tarification dynamique v3 (session 3 déc. 2026)
-- Ajouts sûrs et idempotents (if not exists) — aucune suppression.
-- ============================================================

-- Amélioration 3 : tarif différencié par catégorie de chambre
-- Catégories : suite / superieure / standard / economique
alter table bien_unite
  add column if not exists categorie text not null default 'standard';

-- Pré-remplissage des événements Marrakech : le bouton "🇲🇦 Pré-remplir Marrakech"
-- fait un upsert avec onConflict:'tenant_id,nom'. Il faut la contrainte d'unicité.
-- (create unique index if not exists est idempotent et sert de contrainte pour l'upsert)
create unique index if not exists evenement_local_tenant_nom_uniq
  on evenement_local (tenant_id, nom);

-- Auto-apprentissage saisonnier : insère des lignes secteur='auto' dans saisonnalite.
-- La contrainte onConflict:'tenant_id,secteur,mois' existe déjà (utilisée par "Initialiser Marrakech"),
-- rien à ajouter ici. Laissé en commentaire pour mémoire.
-- create unique index if not exists saisonnalite_uniq on saisonnalite (tenant_id, secteur, mois);
