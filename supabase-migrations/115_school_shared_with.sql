-- 115 — Collèges partagés, lot F : « Partagé avec » (PLAN_college_partage.md).
--
-- Pour une liste de mes élèves, les collègues qui ont le même élève : membres actifs de mon
-- collège, avec une ligne non supprimée sur la même identité. C'est exactement le cercle où le
-- pseudo est propagé (migration 114, point 3) : le site s'en sert pour la fiche élève
-- (« Partagé avec : SVT, Français ») et pour prévenir avant de modifier un pseudo partagé.
--
-- Ne rend que le nom affiché et la matière du collègue, jamais ses données. Seulement pour mes
-- propres lignes (s.user_id = auth.uid()), comptes anonymes exclus.

CREATE OR REPLACE FUNCTION public.student_shared_with(p_student_ids uuid[])
RETURNS TABLE(student_id uuid, display_name text, subject text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT DISTINCT mine.id, m.display_name, m.subject
  FROM students mine
  JOIN students other ON other.identity_id = mine.identity_id
                     AND other.user_id <> mine.user_id
                     AND NOT other.is_deleted
  JOIN school_members m ON m.user_id = other.user_id
                       AND m.school_id = my_school_id()
                       AND m.status = 'active'
  WHERE public.is_real_account()
    AND mine.user_id = auth.uid()
    AND mine.id = ANY (p_student_ids)
    AND NOT mine.is_deleted
  ORDER BY mine.id, m.subject, m.display_name;
$function$;

REVOKE ALL ON FUNCTION public.student_shared_with(uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.student_shared_with(uuid[]) TO authenticated, service_role;
