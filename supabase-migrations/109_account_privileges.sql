-- ============================================================
-- Migration 109 : comptes complets (lot A de PLAN_college_partage.md)
-- ============================================================
-- Deux sortes de comptes : « complet » (toutes les fonctions de l'app, y compris celles qui
-- coûtent : correction par Claude, MP4 YouTube) et « standard » (tous les autres).
--
-- Ce qu'un compte complet n'a PAS : les élèves ou les données d'un autre professeur (aucune
-- règle de sécurité par ligne ne lit cette table), ni le menu Dev (journaux et retours de tous
-- les utilisateurs), qui reste lié au seul compte du propriétaire.
--
-- La table remplace ai_correction_allowed_users (migration 083), dont les lignes sont reprises.
-- L'ancienne table reste en place le temps que la fonction serveur corriger-copie soit
-- redéployée ; elle sera supprimée par une migration suivante.
--
-- Comme pour 083 : la table est invisible et non modifiable depuis l'app (sécurité par ligne
-- activée, aucune règle). Les comptes s'ajoutent à la main, dans le SQL editor, jamais dans un
-- fichier du dépôt (public) :
--   insert into account_privileges (user_id, level, note) values ('<uuid du compte>', 'complet', '<qui>');
-- ============================================================

CREATE TABLE IF NOT EXISTS public.account_privileges (
  user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  level      text NOT NULL DEFAULT 'complet' CHECK (level IN ('complet')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  note       text
);

COMMENT ON TABLE public.account_privileges IS
  'Comptes complets : toutes les fonctions de l''app (correction par Claude, MP4…). Ne donne accès à aucune donnée d''un autre professeur. Lue seulement par my_account_level(), can_use_ai_correction() et les fonctions serveur (clé de service).';

ALTER TABLE public.account_privileges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_privileges FROM anon, authenticated;

-- Reprise de la liste de la correction par Claude.
INSERT INTO public.account_privileges (user_id, level, granted_at, note)
SELECT a.user_id, 'complet', a.created_at, 'repris de ai_correction_allowed_users'
FROM public.ai_correction_allowed_users a
ON CONFLICT (user_id) DO NOTHING;

-- Niveau du compte connecté, et de lui seul. Un compte anonyme ou absent de la table : standard.
CREATE OR REPLACE FUNCTION public.my_account_level()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM account_privileges WHERE user_id = auth.uid() AND level = 'complet')
      THEN 'complet'
    ELSE 'standard'
  END;
$$;

REVOKE ALL ON FUNCTION public.my_account_level() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.my_account_level() TO authenticated, service_role;

-- Gardée pour les pages déjà ouvertes avec l'ancienne version du site : même réponse, nouvelle table.
CREATE OR REPLACE FUNCTION public.can_use_ai_correction()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM account_privileges WHERE user_id = auth.uid() AND level = 'complet');
$$;

REVOKE ALL ON FUNCTION public.can_use_ai_correction() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_use_ai_correction() TO authenticated, service_role;
