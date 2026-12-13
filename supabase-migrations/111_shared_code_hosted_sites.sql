-- ============================================================
-- Migration 111 : sites hébergés et travaux d'élèves avec un code partagé
-- (lot C de PLAN_college_partage.md). Rien ne change pour les élèves d'aujourd'hui : aucun code
-- n'est encore partagé entre deux professeurs.
-- ============================================================
--
-- Les sites hébergés (hôpital virtuel, Terre en mouvement…) présentent un à trois codes et une
-- activité. Avant, un code présent chez deux professeurs était refusé (« code incorrect ») ou,
-- pour les messages en direct, rattaché au hasard à l'un des deux. Désormais, une seule règle,
-- dans _student_work_resolve :
--
--   1. On garde les professeurs qui ont TOUS les codes du groupe. Aucun : « different_teacher ».
--   2. Un seul : c'est lui, comme avant (l'activité est créée au premier envoi s'il ne l'a pas).
--   3. Plusieurs : celui qui a déjà l'activité. Aucun ne l'a : « ask_teacher » (le professeur
--      doit ouvrir l'activité d'avance ; elle n'est plus créée par un élève partagé). Plusieurs
--      l'ont : « ambiguous_teacher ».
--   4. Connexion sans activité (student_work_login sans clé) : le premier professeur de l'élève.
--
-- Un compte enseignant connecté ne voit que ses propres élèves (même règle que la migration 110).
-- C'est ce qui rend sûre la reprise des travaux retenus (student_work_accept_held, appelée par
-- le professeur) : elle rejoue l'envoi avec les codes, et ne peut retomber que sur ses élèves.
--
-- _student_work_resolve et student_work_login prennent un paramètre de plus : l'ancienne version
-- est supprimée dans cette migration (deux versions d'une même fonction se gênent).
--
-- Deux codes d'erreur nouveaux pour les sites : « ask_teacher » et « ambiguous_teacher ». Les
-- sites publiés ne les connaissent pas encore ; ils ne peuvent pas apparaître tant qu'aucun
-- élève n'est partagé.
-- ============================================================

-- ── 1. La règle ─────────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public._student_work_resolve(text[]);

CREATE FUNCTION public._student_work_resolve(p_codes text[], p_activity_keys text[] DEFAULT NULL)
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
    IF v_with IS NULL THEN
      RETURN QUERY SELECT 'ask_teacher'::text, NULL::uuid, NULL::uuid, NULL::uuid, NULL::text, NULL::text, NULL::boolean, NULL::text;
      RETURN;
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

REVOKE ALL ON FUNCTION public._student_work_resolve(text[], text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._student_work_resolve(text[], text[]) TO service_role;

-- ── 2. Connexion : la clé d'activité, facultative, choisit le professeur ────────────────────
DROP FUNCTION IF EXISTS public.student_work_login(text[]);

CREATE FUNCTION public.student_work_login(p_codes text[], p_activity_key text DEFAULT NULL)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_keys text[] := CASE WHEN p_activity_key IS NULL THEN NULL ELSE ARRAY[p_activity_key] END;
  v_err text;
  v_students json;
BEGIN
  SELECT r.err INTO v_err FROM public._student_work_resolve(p_codes, v_keys) r LIMIT 1;
  IF v_err IS NOT NULL THEN
    RETURN json_build_object('error', v_err);
  END IF;

  SELECT json_agg(json_build_object('code', r.code, 'pseudo', r.pseudo, 'class_name', r.class_name, 'has_pap', r.has_pap))
  INTO v_students
  FROM public._student_work_resolve(p_codes, v_keys) r;

  RETURN json_build_object('students', v_students);
END;
$function$;

REVOKE ALL ON FUNCTION public.student_work_login(text[], text) FROM public;
GRANT EXECUTE ON FUNCTION public.student_work_login(text[], text) TO anon, authenticated, service_role;

-- ── 3. Reprendre sa fiche ───────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.student_work_get(p_code text, p_activity_key text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_err text;
  v_student_id uuid;
  v_user_id uuid;
  v_activity_id uuid;
  v_accepting boolean;
  v_row record;
BEGIN
  SELECT r.err, r.student_id, r.user_id INTO v_err, v_student_id, v_user_id
  FROM public._student_work_resolve(ARRAY[p_code], ARRAY[p_activity_key]) r LIMIT 1;
  -- Aucun des professeurs n'a encore l'activité : rien à reprendre (l'envoi dira quoi faire).
  IF v_err = 'ask_teacher' THEN
    RETURN json_build_object('found', false, 'accepting', true);
  END IF;
  IF v_err IS NOT NULL THEN
    RETURN json_build_object('error', CASE WHEN v_err = 'bad_count' THEN 'invalid_code' ELSE v_err END);
  END IF;

  SELECT a.id, a.accepting_submissions INTO v_activity_id, v_accepting
  FROM activities a WHERE a.user_id = v_user_id AND a.key = p_activity_key AND a.is_deleted = false;
  IF v_activity_id IS NULL THEN
    RETURN json_build_object('found', false, 'accepting', true);
  END IF;

  SELECT w.content, w.status, w.version, w.submitted_at, w.group_pseudos
  INTO v_row
  FROM student_works w WHERE w.activity_id = v_activity_id AND w.student_id = v_student_id AND w.is_deleted = false;

  IF NOT FOUND THEN
    RETURN json_build_object('found', false, 'accepting', v_accepting);
  END IF;
  RETURN json_build_object(
    'found', true, 'accepting', v_accepting,
    'content', v_row.content, 'status', v_row.status, 'version', v_row.version,
    'submitted_at', v_row.submitted_at, 'group_pseudos', to_json(v_row.group_pseudos)
  );
END;
$function$;

-- ── 4. Envoyer sa fiche ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.student_work_save(p_codes text[], p_activity jsonb, p_content jsonb, p_submit boolean)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_keys text[] := ARRAY[p_activity->>'key'];
  v_err text;
  v_user_id uuid;
  v_key text;
  v_activity_id uuid;
  v_accepting boolean;
  v_def_version int;
  v_incoming_version int;
  v_group_key text;
  v_pseudos text[];
  v_now timestamptz := now();
  r record;
  w record;
  v_results json[] := '{}';
  v_status text;
  v_version int;
  v_locked boolean;
  v_modified boolean;
BEGIN
  SELECT x.err INTO v_err FROM public._student_work_resolve(p_codes, v_keys) x LIMIT 1;
  IF v_err IS NOT NULL THEN
    RETURN json_build_object('error', v_err);
  END IF;

  v_key := p_activity->>'key';
  IF v_key IS NULL OR v_key !~ '^[a-z0-9-]{3,40}$' THEN
    RETURN json_build_object('error', 'invalid_activity');
  END IF;
  IF p_content IS NULL OR length(p_content::text) > 200000 THEN
    RETURN json_build_object('error', 'content_too_large');
  END IF;

  SELECT x.user_id INTO v_user_id FROM public._student_work_resolve(p_codes, v_keys) x LIMIT 1;
  SELECT array_agg(x.pseudo ORDER BY x.pseudo) INTO v_pseudos FROM public._student_work_resolve(p_codes, v_keys) x;
  v_group_key := CASE WHEN array_length(v_pseudos, 1) > 1
    THEN md5((SELECT string_agg(c, '+' ORDER BY c) FROM unnest(p_codes) AS c))
    ELSE NULL END;
  v_incoming_version := COALESCE((p_activity->>'definition_version')::int, 1);

  INSERT INTO activities (user_id, key, title, level, sequence, bareme_total, definition, definition_version)
  VALUES (
    v_user_id, v_key,
    COALESCE(p_activity->>'title', v_key),
    p_activity->>'level',
    p_activity->>'sequence',
    COALESCE((p_activity->>'bareme_total')::numeric, 10),
    COALESCE(p_activity->'definition', '{}'::jsonb),
    v_incoming_version
  )
  ON CONFLICT (user_id, key) DO NOTHING;

  SELECT a.id, a.accepting_submissions, a.definition_version INTO v_activity_id, v_accepting, v_def_version
  FROM activities a WHERE a.user_id = v_user_id AND a.key = v_key;

  IF NOT v_accepting THEN
    INSERT INTO student_work_held (user_id, activity_id, codes_key, codes, pseudos, class_name, activity, content, submit)
    VALUES (
      v_user_id, v_activity_id,
      (SELECT string_agg(DISTINCT c, '+' ORDER BY c) FROM unnest(p_codes) AS c),
      ARRAY(SELECT DISTINCT c FROM unnest(p_codes) AS c ORDER BY c),
      v_pseudos,
      (SELECT x.class_name FROM public._student_work_resolve(p_codes, v_keys) x LIMIT 1),
      p_activity, p_content, p_submit
    )
    ON CONFLICT (activity_id, codes_key) DO UPDATE SET
      activity = EXCLUDED.activity,
      content  = EXCLUDED.content,
      pseudos  = EXCLUDED.pseudos,
      class_name = EXCLUDED.class_name,
      submit   = student_work_held.submit OR EXCLUDED.submit,
      attempts = student_work_held.attempts + 1,
      last_at  = v_now;
    RETURN json_build_object('error', 'closed', 'held', true);
  END IF;
  IF p_activity ? 'definition' AND (
       v_incoming_version > v_def_version
       OR NOT EXISTS (SELECT 1 FROM activities a WHERE a.id = v_activity_id AND jsonb_typeof(a.definition->'questions') = 'array' AND jsonb_array_length(a.definition->'questions') > 0)
     ) THEN
    UPDATE activities SET
      definition = p_activity->'definition',
      definition_version = v_incoming_version,
      title = COALESCE(p_activity->>'title', title),
      bareme_total = COALESCE((p_activity->>'bareme_total')::numeric, bareme_total)
    WHERE id = v_activity_id;
  END IF;

  FOR r IN SELECT * FROM public._student_work_resolve(p_codes, v_keys) LOOP
    SELECT * INTO w FROM student_works
    WHERE activity_id = v_activity_id AND student_id = r.student_id;

    v_locked := false;
    IF NOT FOUND THEN
      v_status := CASE WHEN p_submit THEN 'submitted' ELSE 'draft' END;
      v_version := CASE WHEN p_submit THEN 1 ELSE 0 END;
      INSERT INTO student_works (user_id, activity_id, student_id, class_id, group_key, group_pseudos, content, status, version,
                                 first_submitted_at, submitted_at)
      VALUES (v_user_id, v_activity_id, r.student_id, r.class_id, v_group_key, v_pseudos, p_content, v_status, v_version,
              CASE WHEN p_submit THEN v_now END, CASE WHEN p_submit THEN v_now END)
      RETURNING id INTO w;
      IF p_submit THEN
        INSERT INTO student_work_versions (work_id, version, content, submitted_at) VALUES (w.id, 1, p_content, v_now);
      END IF;
    ELSIF w.status = 'validated' THEN
      v_locked := true;
      v_status := w.status;
      v_version := w.version;
    ELSE
      v_modified := (w.status = 'corrected') AND (w.content IS DISTINCT FROM p_content);
      IF p_submit THEN
        v_status := 'submitted';
        v_version := w.version + 1;
      ELSE
        v_status := CASE WHEN w.status = 'draft' THEN 'draft' ELSE w.status END;
        v_version := w.version;
      END IF;
      UPDATE student_works SET
        content = p_content,
        class_id = COALESCE(r.class_id, class_id),
        group_key = v_group_key,
        group_pseudos = v_pseudos,
        status = v_status,
        version = v_version,
        first_submitted_at = CASE WHEN p_submit THEN COALESCE(first_submitted_at, v_now) ELSE first_submitted_at END,
        submitted_at = CASE WHEN p_submit THEN v_now ELSE submitted_at END,
        modified_after_correction = modified_after_correction OR COALESCE(v_modified, false) OR (p_submit AND w.status = 'corrected')
      WHERE id = w.id;
      IF p_submit THEN
        INSERT INTO student_work_versions (work_id, version, content, submitted_at) VALUES (w.id, v_version, p_content, v_now);
      END IF;
    END IF;

    v_results := v_results || json_build_object('code', r.code, 'pseudo', r.pseudo, 'status', v_status, 'version', v_version, 'locked', v_locked);
  END LOOP;

  RETURN json_build_object('saved_at', v_now, 'submitted', p_submit, 'results', to_json(v_results));
END;
$function$;

-- ── 5. Tableau d'honneur ────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.student_work_honors(p_codes text[], p_activity_keys text[])
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_keys text[] := COALESCE(p_activity_keys[1:20], '{}');
  v_err text;
  v_user_id uuid;
  v_class_id uuid;
  v_key text;
  v_activity_id uuid;
  v_best numeric;
  v_groups json;
  v_count int;
BEGIN
  SELECT r.err INTO v_err FROM public._student_work_resolve(p_codes, v_keys) r LIMIT 1;
  IF v_err IN ('ask_teacher', 'ambiguous_teacher') THEN
    RETURN json_build_object('found', false);
  END IF;
  IF v_err IS NOT NULL THEN
    RETURN json_build_object('error', v_err);
  END IF;

  SELECT r.user_id, r.class_id INTO v_user_id, v_class_id
  FROM public._student_work_resolve(p_codes, v_keys) r
  WHERE r.class_id IS NOT NULL
  LIMIT 1;
  IF v_class_id IS NULL THEN
    RETURN json_build_object('found', false);
  END IF;

  FOREACH v_key IN ARRAY v_keys LOOP
    SELECT a.id INTO v_activity_id FROM activities a WHERE a.user_id = v_user_id AND a.key = v_key;
    CONTINUE WHEN v_activity_id IS NULL;

    SELECT MAX(w.total_points) INTO v_best
    FROM student_works w
    WHERE w.activity_id = v_activity_id AND w.class_id = v_class_id
      AND w.status = 'validated' AND NOT w.is_deleted AND w.total_points IS NOT NULL;
    CONTINUE WHEN v_best IS NULL;

    WITH laureats AS (
      SELECT COALESCE(w.group_key, w.id::text) AS groupe, s.pseudo, w.first_submitted_at
      FROM student_works w
      JOIN students s ON s.id = w.student_id AND NOT s.is_deleted
      WHERE w.activity_id = v_activity_id AND w.class_id = v_class_id
        AND w.status = 'validated' AND NOT w.is_deleted AND w.total_points = v_best
    ), groupes AS (
      SELECT groupe, array_agg(pseudo ORDER BY pseudo) AS pseudos, MIN(first_submitted_at) AS premier
      FROM laureats GROUP BY groupe
    )
    SELECT (SELECT json_agg(g.pseudos ORDER BY g.premier NULLS LAST, g.groupe)
            FROM (SELECT * FROM groupes ORDER BY premier NULLS LAST, groupe LIMIT 3) g),
           (SELECT COUNT(*) FROM groupes)
    INTO v_groups, v_count;

    RETURN json_build_object('found', true, 'activity_key', v_key, 'groups', v_groups, 'others', GREATEST(v_count - 3, 0));
  END LOOP;

  RETURN json_build_object('found', false);
END;
$function$;

-- ── 6. Corrections animées ouvertes ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.student_open_corrections(p_codes text[], p_activity_keys text[])
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_err text;
  v_user_id uuid;
  v_classes uuid[];
  v_keys json;
BEGIN
  IF COALESCE(array_length(p_activity_keys, 1), 0) > 50 THEN
    RETURN json_build_object('error', 'too_many_keys');
  END IF;
  SELECT r.err INTO v_err FROM public._student_work_resolve(p_codes, p_activity_keys) r LIMIT 1;
  IF v_err IN ('ask_teacher', 'ambiguous_teacher') THEN
    RETURN json_build_object('keys', '[]'::json);
  END IF;
  IF v_err IS NOT NULL THEN
    RETURN json_build_object('error', v_err);
  END IF;

  SELECT min(r.user_id::text)::uuid, array_agg(DISTINCT r.class_id) FILTER (WHERE r.class_id IS NOT NULL)
  INTO v_user_id, v_classes
  FROM public._student_work_resolve(p_codes, p_activity_keys) r;

  IF v_classes IS NULL THEN
    RETURN json_build_object('keys', '[]'::json);
  END IF;

  SELECT COALESCE(json_agg(DISTINCT a.key), '[]'::json) INTO v_keys
  FROM public.activities a
  JOIN public.activity_class_settings s ON s.activity_id = a.id
  WHERE a.user_id = v_user_id
    AND NOT a.is_deleted
    AND a.key = ANY (p_activity_keys)
    AND s.class_id = ANY (v_classes)
    AND s.animated_correction_open;

  RETURN json_build_object('keys', v_keys);
END;
$function$;

-- ── 7. Messages et points en direct : la même règle, plus de professeur pris au hasard ──────
CREATE OR REPLACE FUNCTION public.student_live_points(p_codes text[], p_activity_key text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_err text;
  v_user_id uuid;
  v_students uuid[];
  v_classes uuid[];
  v_activity_id uuid;
  v_out json;
BEGIN
  SELECT r.err INTO v_err FROM public._student_work_resolve(p_codes, ARRAY[p_activity_key]) r LIMIT 1;
  IF v_err IS NOT NULL THEN
    RETURN '[]'::json;
  END IF;
  SELECT min(r.user_id::text)::uuid, array_agg(r.student_id), array_agg(DISTINCT r.class_id) FILTER (WHERE r.class_id IS NOT NULL)
  INTO v_user_id, v_students, v_classes
  FROM public._student_work_resolve(p_codes, ARRAY[p_activity_key]) r;
  IF v_user_id IS NULL THEN
    RETURN '[]'::json;
  END IF;
  SELECT a.id INTO v_activity_id FROM activities a
  WHERE a.user_id = v_user_id AND a.key = p_activity_key AND a.is_deleted = false;
  IF v_activity_id IS NULL THEN
    RETURN '[]'::json;
  END IF;

  SELECT coalesce(json_agg(json_build_object('id', m.id, 'points', m.points, 'texte', m.texte, 'signe', m.signe, 'created_at', m.created_at)
                           ORDER BY m.created_at), '[]'::json)
  INTO v_out
  FROM live_messages m
  WHERE m.user_id = v_user_id
    AND m.points IS NOT NULL
    AND m.activity_id = v_activity_id
    AND (m.class_id IS NULL OR m.class_id = ANY (coalesce(v_classes, '{}')))
    AND (m.student_ids IS NULL OR m.student_ids && v_students);
  RETURN v_out;
END;
$function$;

CREATE OR REPLACE FUNCTION public.student_live_messages(p_codes text[], p_activity_key text, p_since timestamp with time zone DEFAULT NULL::timestamp with time zone)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_err text;
  v_user_id uuid;
  v_students uuid[];
  v_classes uuid[];
  v_activity_id uuid;
  v_out json;
BEGIN
  SELECT r.err INTO v_err FROM public._student_work_resolve(p_codes, ARRAY[p_activity_key]) r LIMIT 1;
  IF v_err IS NOT NULL THEN
    RETURN '[]'::json;
  END IF;
  SELECT min(r.user_id::text)::uuid, array_agg(r.student_id), array_agg(DISTINCT r.class_id) FILTER (WHERE r.class_id IS NOT NULL)
  INTO v_user_id, v_students, v_classes
  FROM public._student_work_resolve(p_codes, ARRAY[p_activity_key]) r;
  IF v_user_id IS NULL THEN
    RETURN '[]'::json;
  END IF;
  SELECT a.id INTO v_activity_id FROM activities a
  WHERE a.user_id = v_user_id AND a.key = p_activity_key AND a.is_deleted = false;

  SELECT coalesce(json_agg(json_build_object('id', m.id, 'texte', m.texte, 'style', m.style, 'signe', m.signe, 'points', m.points,
                                             'created_at', m.created_at) ORDER BY m.created_at), '[]'::json)
  INTO v_out
  FROM (
    SELECT * FROM live_messages m
    WHERE m.user_id = v_user_id
      AND m.expires_at > now()
      AND m.created_at > coalesce(p_since, now() - interval '20 minutes')
      AND (m.activity_id IS NULL OR m.activity_id = v_activity_id)
      AND (m.class_id IS NULL OR m.class_id = ANY (coalesce(v_classes, '{}')))
      AND (m.student_ids IS NULL OR m.student_ids && v_students)
    ORDER BY m.created_at DESC
    LIMIT 10
  ) m;
  RETURN v_out;
END;
$function$;
