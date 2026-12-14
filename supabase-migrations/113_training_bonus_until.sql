-- 113 — Date limite du bonus d'entraînement (PLAN_remediation_qr.md, § 12).
--
-- Le bonus d'entraînement (migration 112) s'ajoute à la note du devoir tant que l'élève fait ses
-- exercices, et un lien de QR vit 60 jours : sans date limite, une note peut encore changer après
-- le conseil de classe. Le professeur fixe donc, s'il le veut, le dernier jour où le bonus se gagne.
--
--   training_bonus_until : dernier jour inclus (heure de Paris), ou NULL : pas de date limite.
--
-- Après cette date, la fonction serveur eval-eleve n'écrit plus dans training_bonuses pour cette
-- éval ; les exercices restent ouverts et continuent de s'enregistrer (remediation_progress).
-- Le professeur garde la main : il peut toujours changer un bonus dans son carnet.
--
-- Pas de nouvelle règle de sécurité : la colonne suit celles de written_assessments (le professeur
-- ne lit et n'écrit que ses évals). Aucune fonction ouverte aux élèves ne rend la ligne entière.

alter table public.written_assessments
  add column if not exists training_bonus_until date;

comment on column public.written_assessments.training_bonus_until is
  'Dernier jour (inclus, heure de Paris) où le bonus d''entraînement se gagne ; NULL : pas de date limite. Lu par la fonction serveur eval-eleve.';
