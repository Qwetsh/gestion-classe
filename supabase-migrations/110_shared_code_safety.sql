-- ============================================================
-- Migration 110 : un code élève sûr quand il mène à plusieurs professeurs
-- (lot B de PLAN_college_partage.md). Rien ne change pour les élèves d'aujourd'hui : aucun code
-- n'est encore partagé entre deux professeurs.
-- ============================================================
--
-- 1. Codes retirés. Un code dont l'identité disparaît (élève supprimé chez son dernier professeur)
--    est gardé dans retired_student_codes et n'est plus jamais tiré pour un autre élève : un ancien
--    code resté dans un navigateur ou imprimé n'ouvre plus l'espace d'un autre enfant. Ce qui
--    était retiré avant cette migration n'est pas connu (aucune trace).
--
-- 2. Renvoi d'un élève par le mobile. Le téléphone envoie ses élèves par « insérer ou mettre à
--    jour » (upsert sur id). Le déclencheur d'avant insertion s'exécute avant que PostgreSQL ne voie
--    que la ligne existe : il créait à chaque fois une identité inutile. Désormais, si la ligne
--    existe déjà pour le même professeur, il reprend son identité et son code. (Il ne suffit pas de
--    « ne rien faire » : identity_id est obligatoire et vérifié avant la détection du conflit.)
--
-- 3. Un compte enseignant connecté n'ouvre par un code que ses propres élèves (décision de Thomas,
--    13/12/2026) : un professeur qui connaît le code d'un élève partagé n'ouvre pas son espace chez
--    un collègue. C'est une barrière, pas une serrure : sans connexion, le code ouvre l'espace de
--    l'élève chez tous ses professeurs, comme pour l'élève. Les fonctions serveur (clé de service)
--    ne sont pas concernées.
--
-- 4. La liste « Avec quel professeur ? » ne prend le nom et la matière que d'un membre actif d'un
--    établissement ; sinon « Professeur », et la classe distingue les entrées.
-- ============================================================

-- ── 1. Codes retirés ────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.retired_student_codes (
  student_code varchar(6) PRIMARY KEY,
  retired_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.retired_student_codes IS
  'Codes élèves dont l''identité a disparu : jamais redonnés. Lue et écrite seulement par les déclencheurs.';

ALTER TABLE public.retired_student_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.retired_student_codes FROM anon, authenticated;

-- Toute disparition d'identité, quel que soit le chemin (purge après suppression, fusion future).
CREATE OR REPLACE FUNCTION public.retire_student_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO retired_student_codes (student_code) VALUES (OLD.student_code)
  ON CONFLICT (student_code) DO NOTHING;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.retire_student_code() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS trg_retire_student_code ON public.student_identities;
CREATE TRIGGER trg_retire_student_code
  AFTER DELETE ON public.student_identities
  FOR EACH ROW EXECUTE FUNCTION public.retire_student_code();

-- ── 2. Création d'un élève : identité reprise au renvoi, codes retirés exclus ───────────────
CREATE OR REPLACE FUNCTION public.generate_student_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_code varchar(6);
  v_identity_id uuid;
BEGIN
  IF NEW.identity_id IS NOT NULL THEN
    IF current_setting('app.identity_import', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'identity_id ne peut être fourni que par import_school_students';
    END IF;
    SELECT student_code INTO v_code FROM student_identities WHERE id = NEW.identity_id;
    IF v_code IS NULL THEN
      RAISE EXCEPTION 'identité élève introuvable';
    END IF;
    NEW.student_code := v_code;
    RETURN NEW;
  END IF;

  -- Renvoi d'une ligne déjà en base par son professeur (upsert du mobile) : on garde son identité.
  -- La mise à jour qui suit est contrôlée comme d'habitude (sécurité par ligne, lock_student_identity).
  SELECT s.identity_id, s.student_code INTO v_identity_id, v_code
  FROM students s
  WHERE s.id = NEW.id AND s.user_id = NEW.user_id;
  IF v_identity_id IS NOT NULL THEN
    NEW.identity_id := v_identity_id;
    NEW.student_code := v_code;
    RETURN NEW;
  END IF;

  -- Code proposé par le client : gardé seulement s'il est libre et n'a jamais servi.
  v_code := NEW.student_code;
  IF v_code IS NULL OR v_code !~ '^\d{6}$'
     OR EXISTS (SELECT 1 FROM student_identities WHERE student_code = v_code)
     OR EXISTS (SELECT 1 FROM retired_student_codes WHERE student_code = v_code) THEN
    LOOP
      v_code := LPAD(FLOOR(RANDOM() * 1000000)::text, 6, '0');
      EXIT WHEN NOT EXISTS (SELECT 1 FROM student_identities WHERE student_code = v_code)
            AND NOT EXISTS (SELECT 1 FROM retired_student_codes WHERE student_code = v_code);
    END LOOP;
  END IF;

  INSERT INTO student_identities (student_code) VALUES (v_code) RETURNING id INTO v_identity_id;
  NEW.identity_id := v_identity_id;
  NEW.student_code := v_code;
  RETURN NEW;
END;
$function$;

-- ── 3. Un compte enseignant connecté n'ouvre que ses propres élèves ─────────────────────────
CREATE OR REPLACE FUNCTION public.resolve_student_code(p_code text, p_student_id uuid DEFAULT NULL::uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_ids uuid[];
  v_teacher boolean := public.is_real_account();
BEGIN
  IF p_code IS NULL OR p_code !~ '^\d{6}$' THEN RETURN NULL; END IF;
  IF _student_code_gate(ARRAY[p_code]) THEN RETURN NULL; END IF;

  SELECT array_agg(s.id ORDER BY s.created_at) INTO v_ids
  FROM students s
  JOIN classes c ON c.id = s.class_id AND NOT coalesce(c.is_deleted, false)
  WHERE s.student_code = p_code AND NOT s.is_deleted
    AND (NOT v_teacher OR s.user_id = auth.uid());

  IF v_ids IS NULL THEN RETURN NULL; END IF;
  IF p_student_id IS NOT NULL THEN
    RETURN CASE WHEN p_student_id = ANY (v_ids) THEN p_student_id END;
  END IF;
  IF array_length(v_ids, 1) = 1 THEN RETURN v_ids[1]; END IF;
  RETURN NULL;
END;
$function$;

-- ── 4. La liste du choix ────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_student_spaces(p_code text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_teacher boolean := public.is_real_account();
BEGIN
  IF p_code IS NULL OR p_code !~ '^\d{6}$' THEN RETURN '[]'::json; END IF;
  IF _student_code_gate(ARRAY[p_code]) THEN RETURN '[]'::json; END IF;

  RETURN (
    SELECT coalesce(json_agg(json_build_object(
      'student_id', s.id,
      'teacher', coalesce(m.display_name, 'Professeur'),
      'subject', m.subject,
      'class_name', c.name
    ) ORDER BY m.subject NULLS LAST, s.created_at), '[]'::json)
    FROM students s
    JOIN classes c ON c.id = s.class_id AND NOT coalesce(c.is_deleted, false)
    LEFT JOIN school_members m ON m.user_id = s.user_id AND m.status = 'active'
    WHERE s.student_code = p_code
      AND NOT s.is_deleted
      AND (NOT v_teacher OR s.user_id = auth.uid())
  );
END;
$function$;
