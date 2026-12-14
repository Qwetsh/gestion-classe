-- ============================================================
-- Migration 112 : bonus d'entraînement (demande de Thomas, 14/12/2026)
-- ============================================================
-- L'élève qui fait les exercices de remédiation de la page de son QR (/e#<jeton>) gagne des points
-- sur la note de l'éval : 0,5 par priorité dont tous les exercices de la page sont faits, 1,5 au
-- plus (règle dans supabase/functions/eval-eleve/logic.ts, trainingPoints). Le bonus s'ajoute à la
-- note pour les moyennes (20 au plus) ; la note elle-même ne change pas, ni les statistiques de l'éval.
--
-- Ce qu'elle fait :
--  1. training_bonuses : le bonus d'un élève pour une éval. `source` = 'auto' (écrit par la fonction
--     serveur eval-eleve à chaque exercice terminé) ou 'manuel' (le professeur l'a changé dans le
--     carnet : la fonction serveur n'y touche plus). Hors de assessment_grades : un renvoi de notes ne
--     l'efface pas, et le changer ne valide pas une note ni n'entre dans son historique.
--  2. get_student_grades rend `training_bonus` (avec la note validée seulement) : l'espace élève
--     montre le bonus et le compte dans la moyenne, comme le carnet. Reprise exacte de la version 093
--     (identique à la production le 14/12/2026), plus ce champ.
--  3. Le commentaire de remediation_progress dit qu'elle s'écrit aussi depuis la page du QR.
--
-- Sécurité : sécurité par ligne, un professeur ne lit et n'écrit que ses lignes, écriture par un vrai
-- compte (is_real_account) qui possède l'éval et l'élève. La fonction serveur écrit avec la clé de
-- service.
--
-- Rejouable. Retour arrière : réappliquer get_student_grades de 093, puis
--   drop table if exists public.training_bonuses;
-- ============================================================

-- ------------------------------------------------------------
-- 1. Bonus d'entraînement
-- ------------------------------------------------------------
create table if not exists public.training_bonuses (
  assessment_id uuid not null references public.written_assessments(id) on delete cascade,
  student_id    uuid not null references public.students(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  points        numeric(4,2) not null check (points >= 0 and points <= 20),
  source        text not null check (source in ('auto', 'manuel')),
  updated_at    timestamptz not null default now(),
  primary key (assessment_id, student_id)
);

comment on table public.training_bonuses is
  'Bonus d''entraînement d''un élève pour une éval (points ajoutés à la note pour la moyenne, 20 au plus). auto : calculé par eval-eleve ; manuel : changé par le professeur.';

create index if not exists idx_training_bonuses_user on public.training_bonuses (user_id);
create index if not exists idx_training_bonuses_student on public.training_bonuses (student_id);

alter table public.training_bonuses enable row level security;
revoke all on public.training_bonuses from anon;

drop policy if exists "training_bonuses_select" on public.training_bonuses;
create policy "training_bonuses_select" on public.training_bonuses
  for select using (auth.uid() = user_id);

drop policy if exists "training_bonuses_insert" on public.training_bonuses;
create policy "training_bonuses_insert" on public.training_bonuses
  for insert with check (
    auth.uid() = user_id
    and public.is_real_account()
    and exists (select 1 from public.written_assessments a where a.id = assessment_id and a.user_id = auth.uid())
    and exists (select 1 from public.students s where s.id = student_id and s.user_id = auth.uid())
  );

drop policy if exists "training_bonuses_update" on public.training_bonuses;
create policy "training_bonuses_update" on public.training_bonuses
  for update using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and public.is_real_account()
    and exists (select 1 from public.written_assessments a where a.id = assessment_id and a.user_id = auth.uid())
    and exists (select 1 from public.students s where s.id = student_id and s.user_id = auth.uid())
  );

drop policy if exists "training_bonuses_delete" on public.training_bonuses;
create policy "training_bonuses_delete" on public.training_bonuses
  for delete using (auth.uid() = user_id);

-- ------------------------------------------------------------
-- 2. Espace élève : le bonus accompagne la note
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_student_grades(p_code text, p_student_id uuid DEFAULT NULL::uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_student_id uuid;
  v_class_id uuid;
  v_pseudo text;
  v_is_witness boolean;
  v_show_grades boolean;
  v_rows json;
BEGIN
  IF p_code IS NULL OR LENGTH(p_code) != 6 OR p_code !~ '^\d{6}$' THEN
    RETURN json_build_object('error', 'invalid_code');
  END IF;

  v_student_id := resolve_student_code(p_code, p_student_id);
  IF v_student_id IS NULL THEN
    RETURN json_build_object('error', 'invalid_code');
  END IF;

  SELECT s.class_id, s.pseudo, COALESCE(s.is_witness, false)
  INTO v_class_id, v_pseudo, v_is_witness
  FROM students s
  WHERE s.id = v_student_id;

  SELECT cst.show_grades INTO v_show_grades
  FROM class_student_tabs cst
  WHERE cst.class_id = v_class_id;

  v_show_grades := COALESCE(v_show_grades, false) OR v_is_witness;

  IF NOT v_show_grades THEN
    RETURN json_build_object('enabled', false, 'assessments', '[]'::json);
  END IF;

  SELECT COALESCE(json_agg(row_to_json(r) ORDER BY r.period, r.date NULLS LAST, r.name), '[]'::json)
  INTO v_rows
  FROM (
    SELECT
      a.id,
      a.name,
      a.subject,
      a.date,
      a.period,
      a.kind,
      a.coefficient,
      a.bareme_total,
      a.counts_in_average,
      -- Ne compte que si elle fait monter la moyenne de l'élève (093).
      a.only_if_raises_average,
      -- Brouillon du correcteur : rien de la note tant que le prof ne l'a pas validée (053).
      CASE WHEN g.is_validated THEN g.grade END     AS grade,
      CASE WHEN g.is_validated THEN g.grade_raw END AS grade_raw,
      -- Corrections retenues (064) : la note seule, sans commentaire ni détail.
      CASE WHEN g.is_validated AND NOT a.corrections_withheld THEN g.comment END AS comment,
      CASE WHEN g.is_validated AND NOT a.corrections_withheld THEN g.details END AS details,
      COALESCE(g.status, 'noted') AS status,
      (COALESCE(a.subject_path, se.subject_path) IS NOT NULL) AS has_subject,
      (NOT a.corrections_withheld AND COALESCE(a.correction_path, se.correction_path) IS NOT NULL) AS has_correction,
      -- Activité numérique : la copie corrigée de l'élève est consultable (migration 047).
      (NOT a.corrections_withheld AND EXISTS (
        SELECT 1
        FROM activity_assessments aa
        JOIN student_works w
          ON w.activity_id = aa.activity_id
         AND w.student_id = v_student_id
         AND w.is_deleted = false
         AND w.correction IS NOT NULL
         AND w.status IN ('corrected', 'validated')
        WHERE aa.assessment_id = a.id
      )) AS has_work,
      a.corrections_withheld,
      -- Bonus d'entraînement (112) : points ajoutés à la note pour la moyenne, avec la note validée.
      CASE WHEN g.is_validated THEN COALESCE(tb.points, 0) END AS training_bonus
    FROM written_assessments a
    LEFT JOIN assessment_series se ON se.id = a.series_id
    LEFT JOIN assessment_grades g
      ON g.assessment_id = a.id AND g.student_id = v_student_id
    LEFT JOIN training_bonuses tb
      ON tb.assessment_id = a.id AND tb.student_id = v_student_id AND tb.user_id = a.user_id
    WHERE a.class_id = v_class_id
      AND a.is_deleted = false
      AND a.published_to_students = true
  ) r;

  RETURN json_build_object(
    'enabled', true,
    'pseudo', v_pseudo,
    'assessments', v_rows
  );
END;
$function$;

-- ------------------------------------------------------------
-- 3. Progression : écrite aussi depuis la page du QR
-- ------------------------------------------------------------
comment on table public.remediation_progress is
  'Exercice de remédiation fait ou non, meilleur score (0 à 1). Écrite par la fonction serveur eval-eleve depuis la page du QR (jeton personnel), plus tard par le code élève. Aucune réponse.';
