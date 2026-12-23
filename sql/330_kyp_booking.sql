-- 330 — Vérification Booking (KYP « Connaître son partenaire ») : informations du propriétaire,
-- saisies une seule fois sur sa fiche et réutilisées pour tous ses biens. Ajout seulement, rejouable.
-- Clés : type (individual|business), denomination, nom_commercial, numero, code_postal, pays, decisionnaires.
-- Les informations de la société de gestion vivent dans reglage (cle = 'compte', clés kyp_*).
alter table proprietaire add column if not exists kyp jsonb not null default '{}'::jsonb;
-- Retour arrière (si besoin) : alter table proprietaire drop column kyp;
