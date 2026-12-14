-- 114 — Collèges partagés, lot D : resserrer les règles du collège (PLAN_college_partage.md).
--
-- Aucun collège n'existe encore en base et le site n'appelle aucune de ces fonctions : les
-- signatures changées (remove_school_member, search_schools) ne cassent rien.
--
-- 1. Lister ou récupérer les élèves d'une classe du collège : seulement si j'y ai rattaché une
--    de mes classes (non supprimée), et seulement dans un collège vérifié par Thomas.
--    La récupération se fait depuis la classe du collège à laquelle ma classe est rattachée.
-- 2. Aménagements : copiés à la récupération (décision de Thomas, 13/12/2026), ensuite chacun
--    les siens. Rien à changer dans la copie ; la lecture suit la règle du point 1.
-- 3. Pseudo : propagé seulement entre membres actifs d'un même collège.
-- 4. Départ d'un membre : ses élèves partagés reçoivent un nouveau code, chez lui seulement ;
--    les changements sont consignés dans student_code_changes (lus par le professeur concerné,
--    liste imprimable au lot F). Administrateur promu automatiquement : promoted_at.
--    Suppression d'un collège qui a des demandes en attente : refusée sans p_force.
-- 5. schools.verified_at, posé par Thomas en SQL. Aucun client ne peut l'écrire (pas de règle
--    d'écriture sur schools).
-- 6. Rattacher une classe supprimée : refusé. Clé de nom : « 5A », « 5e A », « 5ème A » → « 5a ».
-- 7. Année scolaire calculée à l'heure de Paris ; school_years_on_offer() donne les deux années
--    de juillet à septembre.

-- ── 5. Collège vérifié, administrateur promu ──────────────────────────────────────────────
ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE public.school_members ADD COLUMN IF NOT EXISTS promoted_at timestamptz;

-- ── 4. Journal des codes changés ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.student_code_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  old_code varchar(6) NOT NULL,
  new_code varchar(6) NOT NULL,
  reason text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_code_changes_user_idx ON public.student_code_changes (user_id, changed_at DESC);
ALTER TABLE public.student_code_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.student_code_changes FROM anon, authenticated;
GRANT SELECT ON public.student_code_changes TO authenticated;
DROP POLICY IF EXISTS "Teachers read their code changes" ON public.student_code_changes;
CREATE POLICY "Teachers read their code changes" ON public.student_code_changes
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Le verrou d'identité laisse passer un changement fait par _recode_shared_students.
CREATE OR REPLACE FUNCTION public.lock_student_identity()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF current_setting('app.identity_recode', true) = 'on' THEN
    RETURN NEW;
  END IF;
  NEW.identity_id := OLD.identity_id;
  NEW.student_code := OLD.student_code;
  RETURN NEW;
END;
$function$;

-- Donne un nouveau code aux élèves de p_user_id dont l'identité est aussi celle d'un autre
-- professeur. L'ancienne identité reste aux autres (elle n'est donc pas retirée).
CREATE OR REPLACE FUNCTION public._recode_shared_students(p_user_id uuid, p_reason text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  v_code varchar(6);
  v_identity uuid;
  v_n integer := 0;
BEGIN
  PERFORM set_config('app.identity_recode', 'on', true);
  FOR r IN
    SELECT s.id, s.identity_id, s.student_code
    FROM students s
    WHERE s.user_id = p_user_id
      AND EXISTS (SELECT 1 FROM students o WHERE o.identity_id = s.identity_id AND o.user_id <> p_user_id)
    FOR UPDATE OF s
  LOOP
    LOOP
      v_code := LPAD(FLOOR(RANDOM() * 1000000)::text, 6, '0');
      EXIT WHEN NOT EXISTS (SELECT 1 FROM student_identities WHERE student_code = v_code)
            AND NOT EXISTS (SELECT 1 FROM retired_student_codes WHERE student_code = v_code);
    END LOOP;
    INSERT INTO student_identities (student_code) VALUES (v_code) RETURNING id INTO v_identity;
    UPDATE students SET identity_id = v_identity, student_code = v_code, updated_at = now()
    WHERE id = r.id;
    INSERT INTO student_code_changes (user_id, student_id, old_code, new_code, reason)
    VALUES (p_user_id, r.id, r.student_code, v_code, p_reason);

    -- Travaux retenus des sites hébergés : rangés par codes, on suit le nouveau code.
    UPDATE student_work_held h
    SET codes = ARRAY(SELECT DISTINCT CASE WHEN c = r.student_code THEN v_code ELSE c END
                      FROM unnest(h.codes) AS c ORDER BY 1),
        codes_key = (SELECT string_agg(DISTINCT CASE WHEN c = r.student_code THEN v_code ELSE c END, '+' ORDER BY CASE WHEN c = r.student_code THEN v_code ELSE c END)
                     FROM unnest(h.codes) AS c)
    WHERE h.user_id = p_user_id AND r.student_code = ANY (h.codes);

    v_n := v_n + 1;
  END LOOP;
  PERFORM set_config('app.identity_recode', 'off', true);
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public._recode_shared_students(uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._recode_shared_students(uuid, text) TO service_role;

-- ── 4. Départ d'un membre ─────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.remove_school_member(uuid);
CREATE FUNCTION public.remove_school_member(p_user_id uuid DEFAULT NULL, p_force boolean DEFAULT false)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_school uuid;
  v_recoded integer := 0;
  v_deleted boolean := false;
  v_promoted uuid;
BEGIN
  IF NOT public.is_real_account() THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT school_id INTO v_school FROM school_members WHERE user_id = v_target;
  IF v_school IS NULL THEN
    RETURN json_build_object('recoded', 0, 'school_deleted', false);
  END IF;

  IF v_target <> auth.uid() AND NOT EXISTS (
    SELECT 1 FROM school_members
    WHERE school_id = v_school AND user_id = auth.uid() AND role = 'admin' AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Le collège disparaîtrait avec des demandes en attente : prévenir d'abord.
  IF NOT p_force
     AND NOT EXISTS (SELECT 1 FROM school_members
                     WHERE school_id = v_school AND status = 'active' AND user_id <> v_target)
     AND EXISTS (SELECT 1 FROM school_members
                 WHERE school_id = v_school AND status = 'pending' AND user_id <> v_target) THEN
    RAISE EXCEPTION 'pending_requests';
  END IF;

  UPDATE classes SET school_class_id = NULL, updated_at = now()
  WHERE user_id = v_target AND school_class_id IS NOT NULL;

  v_recoded := public._recode_shared_students(v_target, 'left_school');

  DELETE FROM school_members WHERE school_id = v_school AND user_id = v_target;

  IF NOT EXISTS (SELECT 1 FROM school_members WHERE school_id = v_school AND status = 'active') THEN
    DELETE FROM schools WHERE id = v_school;
    v_deleted := true;
  ELSIF NOT EXISTS (
    SELECT 1 FROM school_members WHERE school_id = v_school AND role = 'admin' AND status = 'active'
  ) THEN
    SELECT user_id INTO v_promoted FROM school_members
    WHERE school_id = v_school AND status = 'active'
    ORDER BY joined_at LIMIT 1;
    UPDATE school_members SET role = 'admin', promoted_at = now()
    WHERE school_id = v_school AND user_id = v_promoted;
  END IF;

  -- Les nouveaux codes ne sont donnés qu'au professeur concerné (student_code_changes).
  RETURN json_build_object('recoded', v_recoded, 'school_deleted', v_deleted);
END;
$function$;
REVOKE ALL ON FUNCTION public.remove_school_member(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remove_school_member(uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.dismiss_school_promotion()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  UPDATE school_members SET promoted_at = NULL WHERE user_id = auth.uid();
$function$;
REVOKE ALL ON FUNCTION public.dismiss_school_promotion() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_school_promotion() TO authenticated, service_role;

-- ── 3. Pseudo propagé seulement entre membres actifs d'un même collège ────────────────────
CREATE OR REPLACE FUNCTION public.propagate_student_pseudo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_school uuid;
BEGIN
  SELECT school_id INTO v_school FROM school_members
  WHERE user_id = NEW.user_id AND status = 'active';
  IF v_school IS NULL THEN RETURN NULL; END IF;

  UPDATE students s
  SET pseudo = NEW.pseudo, updated_at = now()
  WHERE s.identity_id = NEW.identity_id
    AND s.id <> NEW.id
    AND s.pseudo IS DISTINCT FROM NEW.pseudo
    AND EXISTS (SELECT 1 FROM school_members m
                WHERE m.user_id = s.user_id AND m.school_id = v_school AND m.status = 'active');
  RETURN NULL;
END;
$function$;

-- ── 1. Élèves d'une classe du collège : seulement pour qui l'a, dans un collège vérifié ────
DROP FUNCTION IF EXISTS public.list_school_class_students(uuid);
CREATE FUNCTION public.list_school_class_students(p_school_class_id uuid)
RETURNS TABLE(identity_id uuid, pseudo text, gender character varying, has_pap boolean, has_ppre boolean, has_pai boolean, already_mine boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_school uuid := my_school_id();
BEGIN
  IF v_school IS NULL THEN RAISE EXCEPTION 'not_member'; END IF;
  IF NOT EXISTS (SELECT 1 FROM schools WHERE id = v_school AND verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'school_not_verified';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM classes c
    JOIN school_classes sc ON sc.id = c.school_class_id AND sc.school_id = v_school
    WHERE c.school_class_id = p_school_class_id AND c.user_id = auth.uid() AND NOT coalesce(c.is_deleted, false)
  ) THEN
    RAISE EXCEPTION 'class_not_linked';
  END IF;

  RETURN QUERY
  SELECT DISTINCT ON (s.identity_id)
    s.identity_id, s.pseudo, s.gender, s.has_pap, s.has_ppre, s.has_pai,
    EXISTS (SELECT 1 FROM students mine
             WHERE mine.identity_id = s.identity_id AND mine.user_id = auth.uid() AND NOT mine.is_deleted)
  FROM school_classes sc
  JOIN classes c ON c.school_class_id = sc.id AND NOT coalesce(c.is_deleted, false)
  JOIN school_members m ON m.user_id = c.user_id AND m.school_id = v_school AND m.status = 'active'
  JOIN students s ON s.class_id = c.id AND NOT s.is_deleted AND NOT s.is_witness
  WHERE sc.id = p_school_class_id
    AND sc.school_id = v_school
  ORDER BY s.identity_id, s.created_at;
END;
$function$;
REVOKE ALL ON FUNCTION public.list_school_class_students(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.list_school_class_students(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.import_school_students(p_target_class_id uuid, p_identity_ids uuid[])
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_school uuid := my_school_id();
  v_sc uuid;
  v_imported int;
  v_requested int := coalesce(array_length(p_identity_ids, 1), 0);
BEGIN
  IF v_school IS NULL THEN RAISE EXCEPTION 'not_member'; END IF;
  IF NOT EXISTS (SELECT 1 FROM schools WHERE id = v_school AND verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'school_not_verified';
  END IF;
  SELECT c.school_class_id INTO v_sc
  FROM classes c
  WHERE c.id = p_target_class_id AND c.user_id = auth.uid() AND NOT coalesce(c.is_deleted, false);
  IF NOT FOUND THEN RAISE EXCEPTION 'class_not_found'; END IF;
  IF v_sc IS NULL OR NOT EXISTS (SELECT 1 FROM school_classes WHERE id = v_sc AND school_id = v_school) THEN
    RAISE EXCEPTION 'class_not_linked';
  END IF;

  PERFORM set_config('app.identity_import', 'on', true);

  -- Seulement les élèves de la classe du collège à laquelle ma classe est rattachée.
  -- Aménagements copiés (décision du 13/12/2026), ensuite chacun les siens.
  WITH allowed AS (
    SELECT DISTINCT ON (s.identity_id)
      s.identity_id, s.pseudo, s.gender, s.has_pap, s.has_ppre, s.has_pai
    FROM students s
    JOIN classes c ON c.id = s.class_id AND NOT coalesce(c.is_deleted, false) AND c.school_class_id = v_sc
    JOIN school_members m ON m.user_id = c.user_id AND m.school_id = v_school AND m.status = 'active'
    WHERE s.identity_id = ANY (p_identity_ids)
      AND NOT s.is_deleted
      AND NOT s.is_witness
      AND s.user_id <> auth.uid()
    ORDER BY s.identity_id, s.created_at
  ),
  ins AS (
    INSERT INTO students (user_id, class_id, pseudo, gender, has_pap, has_ppre, has_pai, identity_id)
    SELECT auth.uid(), p_target_class_id, a.pseudo, a.gender, a.has_pap, a.has_ppre, a.has_pai, a.identity_id
    FROM allowed a
    ON CONFLICT (user_id, identity_id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_imported FROM ins;

  PERFORM set_config('app.identity_import', 'off', true);

  RETURN json_build_object('imported', v_imported, 'skipped', v_requested - v_imported);
END;
$function$;

-- ── 6. Classes : classe supprimée refusée, clé de nom améliorée ───────────────────────────
-- « 5A », « 5e A », « 5ème A », « 5ieme A », « 5°A » → « 5a » ; « 5E », « 5ème E » → « 5e » ;
-- « 4e1 », « 4ème 1 », « 41 » → « 41 » ; « 5ème » seul → « 5e » ; « 6EGPA » inchangé.
-- Les textes plus longs (recherche de collège) gardent l'ancienne règle.
CREATE OR REPLACE FUNCTION public.school_class_name_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $function$
  WITH k AS (
    SELECT regexp_replace(
      lower(translate(coalesce(p_name, ''),
        'ÀÂÄÉÈÊËÎÏÔÖÙÛÜÇàâäéèêëîïôöùûüç',
        'AAAEEEEIIOOUUUCaaaeeeeiioouuuc')),
      '[^a-z0-9]', '', 'g') AS v
  )
  SELECT CASE
    WHEN v ~ '^[0-9](ieme|eme|e)?[a-z0-9]{1,2}$' AND v !~ '^[0-9]i?eme$'
      THEN regexp_replace(v, '^([0-9])(ieme|eme|e)(?=[a-z0-9])', '\1')
    ELSE regexp_replace(v, '^([0-9])i?eme', '\1e')
  END
  FROM k;
$function$;

CREATE OR REPLACE FUNCTION public.link_class_to_school_class(p_class_id uuid, p_school_class_id uuid DEFAULT NULL::uuid, p_new_name text DEFAULT NULL::text, p_school_year text DEFAULT NULL::text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_school uuid := my_school_id();
  v_sc uuid := p_school_class_id;
BEGIN
  IF v_school IS NULL THEN RAISE EXCEPTION 'not_member'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM classes WHERE id = p_class_id AND user_id = auth.uid() AND NOT coalesce(is_deleted, false)
  ) THEN
    RAISE EXCEPTION 'class_not_found';
  END IF;

  IF v_sc IS NULL AND coalesce(trim(p_new_name), '') <> '' THEN
    INSERT INTO school_classes (school_id, school_year, name, name_key)
    VALUES (v_school, coalesce(p_school_year, current_school_year()), p_new_name, school_class_name_key(p_new_name))
    ON CONFLICT (school_id, school_year, name_key) DO UPDATE SET name = school_classes.name
    RETURNING id INTO v_sc;
  ELSIF v_sc IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM school_classes WHERE id = v_sc AND school_id = v_school
  ) THEN
    RAISE EXCEPTION 'school_class_not_found';
  END IF;

  UPDATE classes SET school_class_id = v_sc, updated_at = now() WHERE id = p_class_id;
  RETURN v_sc;
END;
$function$;

-- Clés déjà en base recalculées (aucune ligne le 13/12/2026).
UPDATE public.school_classes SET name = name;

-- ── 7. Année scolaire à l'heure de Paris ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.current_school_year()
RETURNS text
LANGUAGE sql
STABLE
AS $function$
  WITH t AS (SELECT (now() AT TIME ZONE 'Europe/Paris') AS d)
  SELECT CASE
    WHEN EXTRACT(MONTH FROM d) >= 8 THEN
      EXTRACT(YEAR FROM d)::int || '-' || (EXTRACT(YEAR FROM d)::int + 1)
    ELSE
      (EXTRACT(YEAR FROM d)::int - 1) || '-' || EXTRACT(YEAR FROM d)::int
  END
  FROM t;
$function$;

-- De juillet à septembre, les deux années (dans l'ordre) ; sinon l'année en cours seule.
CREATE OR REPLACE FUNCTION public.school_years_on_offer()
RETURNS text[]
LANGUAGE sql
STABLE
AS $function$
  WITH t AS (
    SELECT EXTRACT(MONTH FROM (now() AT TIME ZONE 'Europe/Paris'))::int AS m,
           split_part(current_school_year(), '-', 1)::int AS y
  )
  SELECT CASE
    WHEN m = 7 THEN ARRAY[y || '-' || (y + 1), (y + 1) || '-' || (y + 2)]
    WHEN m IN (8, 9) THEN ARRAY[(y - 1) || '-' || y, y || '-' || (y + 1)]
    ELSE ARRAY[y || '-' || (y + 1)]
  END
  FROM t;
$function$;

-- ── Lecture du collège : vérifié, promu, années proposées ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_my_school()
RETURNS json
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  select json_build_object(
    'id', s.id,
    'name', s.name,
    'city', s.city,
    'uai', s.uai,
    'verified', s.verified_at is not null,
    'my_role', me.role,
    'my_status', me.status,
    'my_display_name', me.display_name,
    'my_subject', me.subject,
    'my_promoted_at', me.promoted_at,
    'school_year', current_school_year(),
    'school_years', to_json(school_years_on_offer()),
    'members', case when me.status = 'active' then (
      select json_agg(json_build_object(
        'user_id', m.user_id,
        'display_name', m.display_name,
        'subject', m.subject,
        'role', m.role,
        'status', m.status,
        'joined_at', m.joined_at,
        'is_me', m.user_id = auth.uid()
      ) order by m.joined_at)
      from school_members m where m.school_id = s.id
    ) else '[]'::json end
  )
  from school_members me
  join schools s on s.id = me.school_id
  where me.user_id = auth.uid();
$function$;

DROP FUNCTION IF EXISTS public.search_schools(text);
CREATE FUNCTION public.search_schools(p_query text DEFAULT ''::text)
RETURNS TABLE(id uuid, name text, city text, uai character varying, member_count bigint, verified boolean)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  select s.id, s.name, s.city, s.uai,
         (select count(*) from school_members m where m.school_id = s.id and m.status = 'active'),
         s.verified_at is not null
  from schools s
  where public.is_real_account()
    and (
      coalesce(trim(p_query), '') = ''
      or school_class_name_key(s.name || ' ' || coalesce(s.city, '') || ' ' || coalesce(s.uai, ''))
         like '%' || school_class_name_key(p_query) || '%'
    )
  order by s.verified_at is null, s.name
  limit 50;
$function$;
REVOKE ALL ON FUNCTION public.search_schools(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_schools(text) TO authenticated, service_role;
