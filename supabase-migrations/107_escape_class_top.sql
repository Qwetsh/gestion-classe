-- 107 — Escape game : la meilleure moyenne du trimestre de la classe (copie encadrée du salon)
--
-- À RANGER dans le dépôt gestion-classe (supabase-migrations/107_escape_class_top.sql, après la 106 de la branche
-- feat/escape-journal) et à appliquer avec apply_migration sous le nom « 107_escape_class_top ». Tant qu'elle n'est pas
-- appliquée, le jeu reçoit un 404 et montre une copie anonyme (« Cette place est libre… »).
--
-- Dans le salon de l'escape game « L'activité interne de la Terre », un cadre montre la « copie du trimestre » : le
-- prénom et la note du meilleur élève de la classe des élèves connectés. Cette fonction la donne :
--   * entrée : les codes élèves du poste (1 à 3), vérifiés par _student_work_resolve (donc par le frein de la 094) ;
--   * classe : celle de la majorité des élèves connectés ; professeur : celui de ces élèves ;
--   * trimestre : le plus récent du professeur (trimester_boundaries) qui a au moins une évaluation écrite validée
--     pour la classe ; période = de son début au début du trimestre suivant (ou à maintenant) ;
--   * note : moyenne des notes d'évaluations écrites validées (assessment_grades, statut « noted ») de la période,
--     arrondie au centième ; seuls comptent les élèves qui ont au moins la moitié des évaluations de la période
--     (une seule copie à 20 ne fait pas le meilleur trimestre) ; élèves supprimés et témoins exclus ;
--     ex aequo : tous les prénoms.
--   Pourquoi pas trimester_grades : les classes de 4e n'y ont rien (note de participation non utilisée), et là où elle
--   existe elle est plafonnée à 20 (six à huit élèves ex aequo par classe).
-- Ne sort que des prénoms (pseudo) et une note : ni nom, ni code, ni identifiant.
--
-- Réponse : {"found": true, "class_name", "school_year", "trimester", "grade", "pseudos": [...]}
--           {"found": false, "class_name"}   (aucune évaluation validée)
--           {"error": "invalid_code" | "bad_count" | "different_teacher"}
--
-- Rejouable.

create or replace function public.escape_class_top(p_codes text[])
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_err text;
  v_class uuid;
  v_user uuid;
  v_class_name text;
  b record;
  v_debut timestamptz;
  v_fin timestamptz;
  v_year text;
  v_tri int;
  v_nb int;
  v_grade numeric;
  v_pseudos json;
begin
  -- une seule résolution des codes (le frein compte chaque appel)
  with r as (select * from public._student_work_resolve(p_codes))
  select (select r.err from r where r.err is not null limit 1),
         (select r.class_id from r where r.class_id is not null group by r.class_id order by count(*) desc, r.class_id limit 1),
         (select r.user_id from r where r.user_id is not null limit 1)
    into v_err, v_class, v_user;

  if v_err is not null then
    return json_build_object('error', v_err);
  end if;
  if v_class is null then
    return json_build_object('found', false);
  end if;

  select c.name into v_class_name from classes c where c.id = v_class;

  -- du trimestre le plus récent au plus ancien : le premier qui a une évaluation validée pour la classe
  for b in
    select x.school_year, x.trimester, x.started_at,
           lead(x.started_at) over (order by x.started_at) as fin
      from trimester_boundaries x
     where x.user_id = v_user
     order by x.started_at desc
  loop
    select count(distinct wa.id) into v_nb
      from written_assessments wa
      join assessment_grades ag on ag.assessment_id = wa.id
     where wa.class_id = v_class
       and wa.date >= b.started_at::date and wa.date < coalesce(b.fin, now() + interval '1 day')::date
       and ag.is_validated and ag.status = 'noted' and ag.grade is not null;
    if v_nb > 0 then
      v_debut := b.started_at;
      v_fin := coalesce(b.fin, now() + interval '1 day');
      v_year := b.school_year;
      v_tri := b.trimester;
      exit;
    end if;
  end loop;

  if v_debut is null then
    return json_build_object('found', false, 'class_name', v_class_name);
  end if;

  with m as (
    select s.pseudo, round(avg(ag.grade), 2) as moy
      from assessment_grades ag
      join written_assessments wa on wa.id = ag.assessment_id
      join students s on s.id = ag.student_id
     where wa.class_id = v_class and s.class_id = v_class
       and wa.date >= v_debut::date and wa.date < v_fin::date
       and ag.is_validated and ag.status = 'noted' and ag.grade is not null
       and s.is_deleted = false and coalesce(s.is_witness, false) = false
     group by s.id, s.pseudo
    having count(distinct wa.id) * 2 >= v_nb
  )
  select (select max(moy) from m),
         (select json_agg(m.pseudo order by m.pseudo) from m where m.moy = (select max(moy) from m))
    into v_grade, v_pseudos;

  if v_grade is null then
    return json_build_object('found', false, 'class_name', v_class_name);
  end if;

  return json_build_object(
    'found', true,
    'class_name', v_class_name,
    'school_year', v_year,
    'trimester', v_tri,
    'grade', v_grade,
    'pseudos', coalesce(v_pseudos, '[]'::json)
  );
end;
$function$;

revoke all on function public.escape_class_top(text[]) from public;
grant execute on function public.escape_class_top(text[]) to anon, authenticated;
