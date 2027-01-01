-- ============================================================
-- Migration 118 : suivi d'une classe, pour l'onglet « Mini-jeux »
-- ============================================================
-- Remplace UNE fonction de la 117, minijeu_suivi_classe : même nom, mêmes paramètres, mêmes droits.
-- Aucune table, aucune donnée, aucune fonction appelée par le jeu n'est touchée.
--
-- Ce que l'écran « Au prochain cours » demandait et que la 117 ne rendait pas :
--   formes[].interroges     combien d'élèves ont été interrogés (« ratée par 11 élèves sur 19 »)
--   erreurs[]               les réponses fausses par élève : pour reconnaître une erreur typique
--                           (prétérit à la place du participe, -ed ajouté), le client connaît les verbes
--   eleves[].ecrites        formes écrites juste au moins une fois, sans aide : savoir écrire, pas choisir
--   eleves[].etats          les formes de chaque état, pour regrouper par famille de verbes
--   eleves[].seances_periode, equipe_periode   séances depuis p_depuis
--   eleves[].seance         la dernière séance, pour montrer qui joue ensemble en ce moment
-- Les champs de la 117 sont tous gardés.
--
-- Essais : gestion-classe-web/src/lib/__tests__/minijeuxDb.test.ts.
-- Rejouable. Retour arrière : rejouer la définition de minijeu_suivi_classe de 117_minijeux.sql.
-- ============================================================

create or replace function public.minijeu_suivi_classe(p_jeu text, p_class_id uuid, p_depuis timestamptz default null)
returns json
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_ids uuid[];
begin
  perform _minijeu_ma_classe(p_jeu, p_class_id);
  select coalesce(array_agg(s.identity_id), '{}') into v_ids
  from students s where s.class_id = p_class_id and not coalesce(s.is_deleted, false) and not s.is_witness;

  return json_build_object(
    'eleves', (
      with f as (
        select * from _minijeu_bilan(p_jeu, v_ids) x where x.forme in ('preterit', 'participle')
      ), b as (
        select f.identity_id, count(*) filter (where f.etat = 'su') as su, count(*) filter (where f.etat = 'a_rafraichir') as a_rafraichir,
               count(*) filter (where f.etat = 'reconnu') as reconnu, count(*) filter (where f.etat = 'a_revoir') as a_revoir
        from f group by 1
      ), e as (
        select g.identity_id, json_object_agg(g.etat, g.formes) as etats
        from (select f.identity_id, f.etat, json_agg(f.question || ':' || f.forme order by f.question, f.forme) as formes from f group by 1, 2) g
        group by 1
      ), r as (
        select x.identity_id, count(*) as reponses, count(*) filter (where x.equipe > 1) as en_equipe, count(*) filter (where not x.juste) as rates
        from minijeux_reponses x
        where x.identity_id = any (v_ids) and x.jeu = p_jeu and x.ecartee_le is null and not x.hors_liste
          and (p_depuis is null or x.fait_le >= p_depuis)
        group by 1
      ), w as (
        select x.identity_id, count(distinct (x.question, x.forme)) as ecrites
        from minijeux_reponses x
        where x.identity_id = any (v_ids) and x.jeu = p_jeu and x.ecartee_le is null and not x.hors_liste
          and x.juste and not x.apres and not x.aide and x.mode in ('tape', 'lettres') and x.forme in ('preterit', 'participle')
        group by 1
      ), p as (
        select x.identity_id, count(*) as seances, count(*) filter (where x.equipe > 1) as seances_equipe, max(x.vu_le) as derniere,
               count(*) filter (where p_depuis is null or x.vu_le >= p_depuis) as seances_periode,
               count(*) filter (where x.equipe > 1 and (p_depuis is null or x.vu_le >= p_depuis)) as equipe_periode,
               (array_agg(x.seance order by x.vu_le desc, x.debut desc))[1] as seance
        from minijeux_presences x where x.identity_id = any (v_ids) and x.jeu = p_jeu group by 1
      ), t as (
        select x.identity_id, max(x.cree_le) as entree from minijeux_jetons x
        where x.identity_id = any (v_ids) and x.jeu = p_jeu and x.genre = 'seance' group by 1
      )
      select coalesce(json_agg(json_build_object(
        'student_id', s.id, 'pseudo', s.pseudo,
        'seances', coalesce(p.seances, 0), 'seances_equipe', coalesce(p.seances_equipe, 0),
        'seances_periode', coalesce(p.seances_periode, 0), 'equipe_periode', coalesce(p.equipe_periode, 0),
        'reponses', coalesce(r.reponses, 0), 'en_equipe', coalesce(r.en_equipe, 0), 'rates', coalesce(r.rates, 0),
        'su', coalesce(b.su, 0), 'a_rafraichir', coalesce(b.a_rafraichir, 0), 'reconnu', coalesce(b.reconnu, 0), 'a_revoir', coalesce(b.a_revoir, 0),
        'ecrites', coalesce(w.ecrites, 0), 'etats', coalesce(e.etats, '{}'::json),
        'succes', coalesce((select count(*) from minijeux_profils f, jsonb_object_keys(f.succes) where f.identity_id = s.identity_id and f.jeu = p_jeu), 0),
        'entree', t.entree, 'enregistre', p.derniere, 'seance', p.seance
      ) order by s.pseudo), '[]'::json)
      from students s
      left join b on b.identity_id = s.identity_id left join e on e.identity_id = s.identity_id
      left join r on r.identity_id = s.identity_id left join w on w.identity_id = s.identity_id
      left join p on p.identity_id = s.identity_id left join t on t.identity_id = s.identity_id
      where s.class_id = p_class_id and not coalesce(s.is_deleted, false) and not s.is_witness),
    'formes', (
      with x as (
        select * from minijeux_reponses r
        where r.identity_id = any (v_ids) and r.jeu = p_jeu and r.ecartee_le is null and not r.hors_liste and not r.frappe and not r.apres
          and coalesce(r.cause, '') not in ('temps', 'depasse') and (p_depuis is null or r.fait_le >= p_depuis)
      ), d as (
        select x.question, x.forme, lower(x.donne) as donne, count(*) as n,
               row_number() over (partition by x.question, x.forme order by count(*) desc, lower(x.donne)) as rang
        from x where not x.juste and x.donne is not null and x.mode in ('tape', 'choisi') and position(' ' in x.donne) = 0
        group by 1, 2, 3
      ), e as (
        select d.question, d.forme, json_agg(json_build_object('donne', d.donne, 'n', d.n) order by d.rang) as erreurs
        from d where d.rang <= 3 group by 1, 2
      )
      select coalesce(json_agg(json_build_object(
        'question', g.question, 'forme', g.forme, 'essais', g.essais, 'rates', g.rates, 'eleves', g.eleves, 'interroges', g.interroges,
        'erreurs', coalesce(e.erreurs, '[]'::json)
      ) order by g.rates desc, g.essais, g.question, g.forme), '[]'::json)
      from (select x.question, x.forme, count(*) as essais, count(*) filter (where not x.juste) as rates,
                   count(distinct x.identity_id) filter (where not x.juste) as eleves, count(distinct x.identity_id) as interroges
            from x group by 1, 2) g
      left join e on e.question = g.question and e.forme = g.forme
      where g.rates > 0),
    'erreurs', (
      select coalesce(json_agg(json_build_object('student_id', y.student_id, 'question', y.question, 'forme', y.forme, 'donne', y.donne, 'n', y.n)
               order by y.student_id, y.question, y.forme, y.donne), '[]'::json)
      from (select s.id as student_id, x.question, x.forme, lower(x.donne) as donne, count(*) as n
            from minijeux_reponses x
            join students s on s.identity_id = x.identity_id and s.class_id = p_class_id and not coalesce(s.is_deleted, false) and not s.is_witness
            where x.identity_id = any (v_ids) and x.jeu = p_jeu and x.ecartee_le is null and not x.hors_liste and not x.frappe and not x.apres
              and not x.juste and x.donne is not null and x.mode in ('tape', 'choisi') and position(' ' in x.donne) = 0
              and x.forme in ('preterit', 'participle') and (p_depuis is null or x.fait_le >= p_depuis)
            group by 1, 2, 3, 4) y)
  );
end;
$function$;

notify pgrst, 'reload schema';
