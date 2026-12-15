-- ============================================================
-- Migration 116 : une activité neuve d'un site hébergé va au professeur qui utilise déjà ce site
-- (suite du lot C de PLAN_college_partage.md, décidé par Thomas le 15/12/2026).
-- ============================================================
--
-- Depuis la migration 111, la fiche d'un élève partagé entre plusieurs professeurs part chez celui
-- qui a déjà l'activité. Si aucun ne l'a (activité jamais envoyée, par exemple un nouveau patient de
-- l'hôpital virtuel), le serveur refusait avec « ask_teacher » ; or rien dans Gestion Classe ne permet
-- d'ouvrir une activité à l'avance : seul le site connaît son contenu.
--
-- Nouvelle étape dans _student_work_resolve, seulement quand aucun professeur n'a l'activité :
-- le professeur de l'élève qui a déjà une activité du même site. Le site se lit au début de la clé,
-- avant le premier tiret (« hopital-eva-quesine » → « hopital », « 4e-s2-a2 » → « 4e »,
-- « escape-terre-4e » → « escape »). Un seul professeur : c'est lui, et l'activité se crée chez lui
-- au premier envoi (comme pour un élève non partagé). Aucun, ou plusieurs : « ask_teacher » comme avant.
--
-- Rien d'autre ne change : même signature, mêmes droits (CREATE OR REPLACE les garde).
-- ============================================================

CREATE OR REPLACE FUNCTION public._student_work_resolve(p_codes text[], p_activity_keys text[] DEFAULT NULL)
RETURNS TABLE(err text, student_id uuid, user_id uuid, class_id uuid, pseudo text, class_name text, has_pap boolean, code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_codes text[];
  v_n int;
  v_teacher boolean := public.is_real_account();
  v_teachers uuid[];
  v_with uuid[];
  v_user uuid;
  v_rows int;
BEGIN
  v_codes := ARRAY(SELECT DISTINCT c FROM unnest(p_codes) AS c);
  v_n := COALESCE(array_length(v_codes, 1), 0);
  IF v_n < 1 OR v_n > 3 THEN
    RETURN QUERY SELECT 'bad_count'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_codes) AS c WHERE c IS NULL OR c !~ '^\d{6}$') THEN
    RETURN QUERY SELECT 'invalid_code'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
    RETURN;
  END IF;
  IF _student_code_gate(v_codes) THEN
    RETURN QUERY SELECT 'invalid_code'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
    RETURN;
  END IF;

  -- Chaque code doit mener à au moins un élève (visible pour un compte connecté).
  IF EXISTS (
    SELECT 1 FROM unnest(v_codes) AS c
    WHERE NOT EXISTS (
      SELECT 1 FROM students s
      WHERE s.student_code = c AND s.is_deleted = false
        AND (NOT v_teacher OR s.user_id = auth.uid())
    )
  ) THEN
    RETURN QUERY SELECT 'invalid_code'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
    RETURN;
  END IF;

  -- Professeurs qui ont tous les codes, du plus ancien au plus récent (premier élève créé).
  SELECT array_agg(t.user_id ORDER BY t.first_at, t.user_id) INTO v_teachers
  FROM (
    SELECT s.user_id, min(s.created_at) AS first_at
    FROM students s
    WHERE s.student_code = ANY (v_codes) AND s.is_deleted = false
      AND (NOT v_teacher OR s.user_id = auth.uid())
    GROUP BY s.user_id
    HAVING count(DISTINCT s.student_code) = v_n
  ) t;

  IF v_teachers IS NULL THEN
    RETURN QUERY SELECT 'different_teacher'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
    RETURN;
  END IF;

  IF array_length(v_teachers, 1) = 1 OR p_activity_keys IS NULL THEN
    v_user := v_teachers[1];
  ELSE
    SELECT array_agg(DISTINCT a.user_id) INTO v_with
    FROM activities a
    WHERE a.user_id = ANY (v_teachers) AND a.key = ANY (p_activity_keys) AND a.is_deleted = false;

    -- Personne n'a encore l'activité : le professeur qui utilise déjà ce site (migration 116).
    IF v_with IS NULL THEN
      SELECT array_agg(DISTINCT a.user_id) INTO v_with
      FROM activities a
      WHERE a.user_id = ANY (v_teachers) AND a.is_deleted = false
        AND split_part(a.key, '-', 1) IN (
          SELECT split_part(k, '-', 1) FROM unnest(p_activity_keys) AS k WHERE position('-' IN k) > 1
        );
      IF v_with IS NULL OR array_length(v_with, 1) > 1 THEN
        RETURN QUERY SELECT 'ask_teacher'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
        RETURN;
      END IF;
    END IF;

    IF array_length(v_with, 1) > 1 THEN
      RETURN QUERY SELECT 'ambiguous_teacher'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
      RETURN;
    END IF;
    v_user := v_with[1];
  END IF;

  -- Une ligne par code, comme avant (deux fiches d'un même code chez un professeur : refus).
  SELECT count(*) INTO v_rows FROM students s
  WHERE s.student_code = ANY (v_codes) AND s.is_deleted = false AND s.user_id = v_user;
  IF v_rows <> v_n THEN
    RETURN QUERY SELECT 'invalid_code'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
    RETURN;
  END IF;

  RETURN QUERY
    SELECT NULL::text, s.id, s.user_id, s.class_id, s.pseudo, c.name, COALESCE(s.has_pap, false), s.student_code::text
    FROM students s
    LEFT JOIN classes c ON c.id = s.class_id
    WHERE s.student_code = ANY (v_codes) AND s.is_deleted = false AND s.user_id = v_user
    ORDER BY s.pseudo;
END;
$function$;
