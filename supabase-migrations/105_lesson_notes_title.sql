-- ============================================================
-- Migration 105 : Titre d'un cours de l'emploi du temps
-- ============================================================
-- La fiche d'un cours sur le calendrier de l'accueil reçoit un « Titre du cours »
-- (« Activité 2 — La digestion »), en plus de la « Note pour ce cours ». Le titre du
-- cours précédent de la classe est rappelé sur la fiche suivante.
--
-- Choix :
--  - Le titre vit sur la ligne de lesson_notes du cours (même clé : user_id, starts_at,
--    label). Une ligne existe dès qu'un titre OU une note est écrit ; l'application la
--    supprime quand les deux sont vides.
--  - content prend la valeur par défaut '' : une ligne peut n'avoir qu'un titre.
--  - Le téléphone affiche un bandeau pour toute ligne non « vue » (done = false) sans
--    regarder content. Une ligne sans note est donc toujours écrite avec done = true par
--    l'application web : aucun bandeau vide, sans mise à jour de l'APK.
--  - Aucune ligne existante n'est modifiée : les notes déjà écrites restent des notes.
-- ============================================================

ALTER TABLE public.lesson_notes ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.lesson_notes ALTER COLUMN content SET DEFAULT '';

COMMENT ON COLUMN public.lesson_notes.title IS 'Titre du cours (« Activité 2 — La digestion »), rappelé sur la fiche du cours suivant de la classe. NULL = pas de titre';
COMMENT ON COLUMN public.lesson_notes.content IS 'Note pour ce cours ; vide si la ligne ne porte qu''un titre (done vaut alors true, pour que le téléphone n''affiche rien)';

-- Le titre du cours précédent se cherche par classe, du plus récent au plus ancien
CREATE INDEX IF NOT EXISTS idx_lesson_notes_user_class_start_titled
  ON public.lesson_notes (user_id, class_id, starts_at DESC)
  WHERE title IS NOT NULL;
