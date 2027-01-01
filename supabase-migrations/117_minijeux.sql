-- ============================================================
-- Migration 117 : mini-jeux avec le code élève (connexion, parties, réponses, suivi partagé)
-- ============================================================
-- Premier jeu : « Les Quatre Fragments » (verbes irréguliers), site public à part, sans compte.
-- L'élève y entre avec son code à 6 chiffres, seul ou à trois au plus sur le même poste. Ses
-- réponses, ses succès et ses parties sont gardés ici ; ses professeurs qui ont ouvert le jeu à sa
-- classe voient le même suivi. Cette migration ne touche à aucune table ni fonction existante.
--
-- Tout est rattaché à student_identities (l'élève), pas à students (sa fiche chez UN professeur) :
-- deux professeurs qui ont le même élève lisent les mêmes lignes, sans copie.
--
-- Ce qu'elle crée :
--  1. minijeux            un jeu par ligne, avec les questions et les formes qu'il a le droit d'envoyer.
--  2. minijeux_classes    les classes où un professeur l'a ouvert, et sa liste de la semaine.
--  3. minijeux_jetons     après la connexion, le code ne sert plus : un jeton de séance (6 h : lire et
--                         écrire) et un jeton de dépôt (14 jours : ajouter des réponses, rien d'autre).
--                         Seule leur empreinte est gardée.
--  4. minijeux_profils    par élève : succès et verbes rencontrés (on ajoute, on ne retire jamais),
--                         et une copie de la maîtrise, pour aller vite.
--  5. minijeux_reponses   une ligne par réponse, au nom de celui qui a répondu. C'est elle qui fait foi.
--  6. minijeux_parties    l'état d'une partie. Jamais modifié : chaque sauvegarde en écrit un nouveau.
--  7. minijeux_mes_parties  trois places par élève, chacune vers un état (et vers celui d'avant la
--                         dernière séance). Une équipe partage le même état, écrit une seule fois.
--  8. minijeux_presences  qui était là pendant une séance de jeu, même sans répondre.
--
-- La règle des parties : un état ne remplace celui d'un élève QUE s'il en est la suite. Chaque état
-- porte la liste de ses séances, [[séance, numéro de sauvegarde], …]. Une séance est tirée au sort à
-- chaque chargement ; en son sein les sauvegardes se suivent. Voir _minijeu_suite.
--
-- Sécurité :
--  - Sécurité par ligne active, aucune politique, aucun droit aux clients : tout passe par les fonctions.
--  - Élève : la porte d'entrée passe par _student_code_gate (094). Les fonctions sont VOLATILE.
--  - Professeur : vrai compte (is_real_account), sa propre classe, et seulement s'il y a ouvert le jeu.
--  - Sans classe ouverte, rien ne s'enregistre ; le jeu garde alors les réponses sur le poste.
--  - Jamais rendus au jeu : aménagements (PAP…), nom des professeurs, identifiants internes.
--  - Le nom d'un équipier n'est rendu qu'au professeur qui a aussi cet élève.
--  - Le journal et le nom de pilote ne doivent pas partir du jeu ; s'ils arrivent, ils sont retirés
--    (minijeux.a_retirer).
--
-- Effacement : tout suit l'identité (ON DELETE CASCADE). Supprimer un élève ou sa classe efface son
-- suivi si aucun autre professeur ne l'a. Un professeur qui quitte le collège perd l'historique des
-- élèves partagés (nouvelle identité, 114) ; l'autre le garde.
--
-- Un verbe ajouté au jeu doit l'être aussi dans minijeux.questions, AVANT la mise en ligne du jeu :
-- sinon ses réponses sont refusées.
--
-- Essais : gestion-classe-web/src/lib/__tests__/minijeuxDb.test.ts (base en mémoire, classe fictive).
--
-- Rejouable. Retour arrière (efface tout le suivi) :
--   select cron.unschedule('purge-minijeux');
--   drop function if exists public.minijeu_entrer(text, text), public.minijeu_accueil(text),
--     public.minijeu_partie(text, integer, boolean), public.minijeu_enregistrer(text, uuid, jsonb, jsonb),
--     public.minijeu_deposer(text, jsonb), public.minijeu_sortir(text), public.minijeux_mes_jeux(),
--     public.minijeu_ouvrir(text, uuid, boolean), public.minijeu_liste(text, uuid, text[], date),
--     public.minijeu_suivi_classe(text, uuid, timestamptz), public.minijeu_suivi_eleve(text, uuid),
--     public.minijeu_ecarter(text, uuid, uuid, boolean), public._minijeu_purge(),
--     public._minijeu_ma_classe(text, uuid), public._minijeu_bilan(text, uuid[]),
--     public._minijeu_recoit(uuid, text, jsonb), public._minijeu_accueil(uuid, text),
--     public._minijeu_jeton(text, text), public._minijeu_eleve(uuid, text), public._minijeu_suite(jsonb, jsonb);
--   drop table if exists public.minijeux_presences, public.minijeux_mes_parties, public.minijeux_parties,
--     public.minijeux_reponses, public.minijeux_profils, public.minijeux_jetons, public.minijeux_classes,
--     public.minijeux;
--   drop function if exists public._minijeu_partie_orpheline();
-- ============================================================

-- ── 1. Tables ───────────────────────────────────────────────────────────────────────────────
create table if not exists public.minijeux (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  nom text not null,
  description text,
  url text not null,
  image_url text,
  questions text[] not null,
  formes text[] not null,
  a_retirer text[] not null default '{}',   -- chemins retirés d'un état de partie (« vars.nom »)
  actif boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.minijeux_classes (
  jeu text not null references public.minijeux(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  ouvert boolean not null default true,
  liste text[] not null default '{}',
  liste_jusqu date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (jeu, class_id)
);
create index if not exists minijeux_classes_class_idx on public.minijeux_classes (class_id);

create table if not exists public.minijeux_jetons (
  empreinte bytea primary key,
  genre text not null check (genre in ('seance', 'depot')),
  jeu text not null references public.minijeux(id) on delete cascade,
  identity_id uuid not null references public.student_identities(id) on delete cascade,
  cree_le timestamptz not null default now(),
  vu_le timestamptz not null default now(),
  expire_le timestamptz not null
);
create index if not exists minijeux_jetons_eleve_idx on public.minijeux_jetons (identity_id, jeu, genre, cree_le);
create index if not exists minijeux_jetons_expire_idx on public.minijeux_jetons (expire_le);

create table if not exists public.minijeux_profils (
  identity_id uuid not null references public.student_identities(id) on delete cascade,
  jeu text not null references public.minijeux(id) on delete cascade,
  succes jsonb not null default '{}'::jsonb,      -- { succès : { "le": date, "equipe": 1 à 3 } }
  rencontres text[] not null default '{}',
  copie jsonb,                                    -- la maîtrise, recalculable à partir des réponses
  rev integer not null default 0,
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now(),
  primary key (identity_id, jeu)
);

create table if not exists public.minijeux_reponses (
  identity_id uuid not null references public.student_identities(id) on delete cascade,
  id uuid not null,                               -- tiré par le jeu : un renvoi ne compte pas deux fois
  jeu text not null references public.minijeux(id) on delete cascade,
  seance uuid not null,
  question text not null,
  forme text not null,
  juste boolean not null,
  donne varchar(40),
  cause varchar(40),
  mecanique varchar(40),
  lieu varchar(40),
  mode text check (mode in ('tape', 'lettres', 'choisi', 'tri')),
  essai integer,
  partie integer,
  apres boolean not null default false,           -- juste après une correction : ne prouve rien
  aide boolean not null default false,
  frappe boolean not null default false,          -- ressemble à une faute de frappe
  hors_liste boolean not null default false,      -- un verbe régulier, servi comme leurre
  equipe smallint not null default 1 check (equipe between 1 and 3),
  fait_le timestamptz not null,
  recu_le timestamptz not null default now(),
  ecartee_le timestamptz,
  ecartee_par uuid references auth.users(id) on delete set null,
  primary key (identity_id, id)
);
create index if not exists minijeux_reponses_eleve_idx on public.minijeux_reponses (identity_id, jeu, fait_le desc);
create index if not exists minijeux_reponses_recu_idx on public.minijeux_reponses (identity_id, recu_le);

create table if not exists public.minijeux_parties (
  id uuid primary key,
  jeu text not null references public.minijeux(id) on delete cascade,
  seances jsonb not null,
  etat jsonb not null,
  resume jsonb not null default '{}'::jsonb,
  cree_le timestamptz not null default now()
);

create table if not exists public.minijeux_mes_parties (
  identity_id uuid not null references public.student_identities(id) on delete cascade,
  jeu text not null references public.minijeux(id) on delete cascade,
  place smallint not null check (place between 1 and 3),
  actuel uuid not null references public.minijeux_parties(id),
  precedent uuid references public.minijeux_parties(id),
  maj_le timestamptz not null default now(),
  primary key (identity_id, jeu, place)
);
create index if not exists minijeux_mes_parties_actuel_idx on public.minijeux_mes_parties (actuel);
create index if not exists minijeux_mes_parties_precedent_idx on public.minijeux_mes_parties (precedent);

create table if not exists public.minijeux_presences (
  jeu text not null references public.minijeux(id) on delete cascade,
  seance uuid not null,
  identity_id uuid not null references public.student_identities(id) on delete cascade,
  equipe smallint not null default 1 check (equipe between 1 and 3),
  debut timestamptz not null default now(),
  vu_le timestamptz not null default now(),
  primary key (jeu, seance, identity_id)
);
create index if not exists minijeux_presences_eleve_idx on public.minijeux_presences (identity_id, jeu, vu_le desc);

do $do$
declare t text;
begin
  foreach t in array array['minijeux', 'minijeux_classes', 'minijeux_jetons', 'minijeux_profils',
    'minijeux_reponses', 'minijeux_parties', 'minijeux_mes_parties', 'minijeux_presences'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end;
$do$;

-- Un état de partie que plus personne ne montre du doigt s'efface.
create or replace function public._minijeu_partie_orpheline()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  delete from minijeux_parties p
  where p.id in (old.actuel, old.precedent)
    and not exists (select 1 from minijeux_mes_parties m where m.actuel = p.id or m.precedent = p.id);
  return null;
end;
$function$;

drop trigger if exists trg_minijeu_partie_orpheline on public.minijeux_mes_parties;
create trigger trg_minijeu_partie_orpheline
  after update or delete on public.minijeux_mes_parties
  for each row execute function public._minijeu_partie_orpheline();

-- ── 2. Outils internes ──────────────────────────────────────────────────────────────────────

-- p_apres est-il la suite de p_avant ? Mêmes séances dans le même ordre, et la dernière de p_avant
-- poussée au moins aussi loin. Lina [[s1,9]] : [[s1,9],[s2,1]] est sa suite ; [[s1,5],[s2,1]] (repris
-- de la copie plus ancienne de Noé) ne l'est pas, et ne doit pas l'effacer.
create or replace function public._minijeu_suite(p_avant jsonb, p_apres jsonb)
returns boolean
language plpgsql
immutable
set search_path to 'public'
as $function$
declare
  k integer := jsonb_array_length(p_avant);
begin
  if k > jsonb_array_length(p_apres) then return false; end if;
  for i in 0 .. k - 2 loop
    if p_avant -> i is distinct from p_apres -> i then return false; end if;
  end loop;
  return p_avant -> (k - 1) ->> 0 = p_apres -> (k - 1) ->> 0
     and (p_avant -> (k - 1) ->> 1)::integer <= (p_apres -> (k - 1) ->> 1)::integer;
end;
$function$;

-- Le prénom et la classe de l'élève pour ce jeu, chez un professeur qui le lui a ouvert. Rien si
-- aucun. Un professeur connecté n'ouvre que ses propres élèves (même règle que la migration 110).
create or replace function public._minijeu_eleve(p_identity uuid, p_jeu text)
returns table(pseudo text, class_name text)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select s.pseudo, c.name
  from students s
  join classes c on c.id = s.class_id and not coalesce(c.is_deleted, false)
  join minijeux_classes o on o.class_id = c.id and o.jeu = p_jeu and o.ouvert
  join minijeux j on j.id = o.jeu and j.actif
  where s.identity_id = p_identity
    and not coalesce(s.is_deleted, false)
    and (not public.is_real_account() or s.user_id = auth.uid())
  order by s.created_at, s.id
  limit 1;
$function$;

-- Un jeton → son élève, ou pourquoi il ne sert plus : « expire » (retaper le code) ou « ferme » (le
-- jeu garde tout sur le poste et réessaie).
create or replace function public._minijeu_jeton(p_jeton text, p_genre text)
returns table(err text, identity_id uuid, jeu text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_jeu text;
begin
  if p_jeton is null or p_jeton !~ '^[0-9a-f]{64}$' then
    return query select 'expire'::text, null::uuid, null::text; return;
  end if;
  update minijeux_jetons j set vu_le = now()
  where j.empreinte = sha256(convert_to(p_jeton, 'UTF8')) and j.genre = p_genre and j.expire_le > now()
  returning j.identity_id, j.jeu into v_id, v_jeu;
  if v_id is null then
    return query select 'expire'::text, null::uuid, null::text; return;
  end if;
  if not exists (select 1 from _minijeu_eleve(v_id, v_jeu)) then
    return query select 'ferme'::text, null::uuid, null::text; return;
  end if;
  return query select null::text, v_id, v_jeu;
end;
$function$;

-- Ce que le jeu montre en entrant : le profil, les trois places, la liste de la semaine.
create or replace function public._minijeu_accueil(p_identity uuid, p_jeu text)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'profil', coalesce((
      select jsonb_build_object('succes', p.succes, 'rencontres', to_jsonb(p.rencontres), 'copie', p.copie, 'rev', p.rev)
      from minijeux_profils p where p.identity_id = p_identity and p.jeu = p_jeu
    ), jsonb_build_object('succes', '{}'::jsonb, 'rencontres', '[]'::jsonb, 'copie', null, 'rev', 0)),
    'parties', coalesce((
      select jsonb_agg(jsonb_build_object(
        'place', m.place, 'id', a.id, 'resume', a.resume, 'le', m.maj_le,
        'precedent', case when b.id is null then null else jsonb_build_object('resume', b.resume, 'le', b.cree_le) end
      ) order by m.place)
      from minijeux_mes_parties m
      join minijeux_parties a on a.id = m.actuel
      left join minijeux_parties b on b.id = m.precedent
      where m.identity_id = p_identity and m.jeu = p_jeu
    ), '[]'::jsonb),
    'liste', coalesce((
      select jsonb_agg(distinct q)
      from students s
      join classes c on c.id = s.class_id and not coalesce(c.is_deleted, false)
      join minijeux_classes o on o.class_id = c.id and o.jeu = p_jeu and o.ouvert
        and (o.liste_jusqu is null or o.liste_jusqu >= (now() at time zone 'Europe/Paris')::date)
      cross join lateral unnest(o.liste) q
      where s.identity_id = p_identity and not coalesce(s.is_deleted, false)
    ), '[]'::jsonb)
  );
$function$;

-- Range des réponses. Rend celles qui sont refusées pour de bon (à oublier) et si la limite du jour
-- est atteinte (à garder et renvoyer plus tard). Tout le reste est acquis, renvois compris.
create or replace function public._minijeu_recoit(p_identity uuid, p_jeu text, p_reponses jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r jsonb;
  v_jeu minijeux%rowtype;
  v_n integer;
  v_recues integer := 0;
  v_refusees jsonb := '[]'::jsonb;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if p_reponses is null or jsonb_typeof(p_reponses) <> 'array' or jsonb_array_length(p_reponses) = 0 then
    return jsonb_build_object('recues', 0, 'refusees', v_refusees);
  end if;
  if jsonb_array_length(p_reponses) > 200 then
    return jsonb_build_object('recues', 0, 'refusees', v_refusees, 'erreur', 'trop_de_reponses');
  end if;
  select count(*) into v_n from minijeux_reponses x
  where x.identity_id = p_identity and x.recu_le > now() - interval '24 hours';
  if v_n + jsonb_array_length(p_reponses) > 3000 then
    return jsonb_build_object('recues', 0, 'refusees', v_refusees, 'erreur', 'limite_du_jour');
  end if;
  select * into v_jeu from minijeux where id = p_jeu;

  for r in select e from jsonb_array_elements(p_reponses) e loop
    begin
      if jsonb_typeof(r) is distinct from 'object'
         or coalesce(r ->> 'id', '') !~ v_uuid
         or coalesce(r ->> 'seance', '') !~ v_uuid
         or jsonb_typeof(r -> 'juste') is distinct from 'boolean'
         or not coalesce(r ->> 'forme', '') = any (v_jeu.formes)
         or not (case when coalesce((r ->> 'hors_liste')::boolean, false)
                     then coalesce(r ->> 'question', '') ~ '^[a-z][a-z'' -]{0,39}$'
                     else coalesce(r ->> 'question', '') = any (v_jeu.questions) end)
      then
        raise exception 'refusee';
      end if;
      insert into minijeux_reponses (identity_id, id, jeu, seance, question, forme, juste, donne, cause, mecanique,
        lieu, mode, essai, partie, apres, aide, frappe, hors_liste, equipe, fait_le)
      values (p_identity, (r ->> 'id')::uuid, p_jeu, (r ->> 'seance')::uuid, r ->> 'question', r ->> 'forme',
        (r ->> 'juste')::boolean, left(nullif(btrim(r ->> 'donne'), ''), 40), left(r ->> 'cause', 40),
        left(r ->> 'mecanique', 40), left(r ->> 'lieu', 40), r ->> 'mode', (r ->> 'essai')::integer, (r ->> 'partie')::integer,
        coalesce((r ->> 'apres')::boolean, false), coalesce((r ->> 'aide')::boolean, false),
        coalesce((r ->> 'frappe')::boolean, false), coalesce((r ->> 'hors_liste')::boolean, false),
        coalesce((r ->> 'equipe')::smallint, 1),
        -- L'heure d'un PC de collège peut être fausse : le jeu dit « il y a tant de secondes ».
        now() - make_interval(secs => least(greatest(coalesce((r ->> 'il_y_a')::double precision, 0), 0), 14 * 86400)))
      on conflict (identity_id, id) do nothing;
      v_recues := v_recues + 1;
    exception when others then
      v_refusees := v_refusees || jsonb_build_array(r -> 'id');
    end;
  end loop;
  return jsonb_build_object('recues', v_recues, 'refusees', v_refusees);
end;
$function$;

-- Où en est chaque élève, forme par forme. La seule définition de « su » : le jeu et Gestion Classe
-- lisent celle-ci.
--   su            tapé sans aide, du premier coup, seul, deux jours différents, sans erreur depuis
--   a_rafraichir  su, mais plus rien depuis 30 jours
--   a_revoir      le dernier premier essai est faux
--   reconnu       juste, sans avoir encore prouvé plus
--   vu            rencontré en question, rien de concluant
-- Ne comptent pas : séances écartées, verbes réguliers, fautes de frappe, temps écoulé. Une réponse en
-- équipe ne donne ni ne retire jamais « su ».
create or replace function public._minijeu_bilan(p_jeu text, p_identities uuid[])
returns table(identity_id uuid, question text, forme text, etat text, essais integer, rates integer, derniere timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with r as (
    select x.*, (x.equipe = 1 and not x.apres) as seul,
           max(x.fait_le) filter (where x.equipe = 1 and not x.apres and not x.juste)
             over (partition by x.identity_id, x.question, x.forme) as dernier_rate
    from minijeux_reponses x
    where x.jeu = p_jeu and x.identity_id = any (p_identities)
      and x.ecartee_le is null and not x.hors_liste and not x.frappe
      and coalesce(x.cause, '') not in ('temps', 'depasse')
  ), g as (
    select r.identity_id, r.question, r.forme,
      count(*) filter (where not r.apres)::integer as essais,
      count(*) filter (where not r.apres and not r.juste)::integer as rates,
      bool_or(r.juste and not r.apres) as deja_juste,
      bool_or(not r.juste) as deja_faux,
      (array_agg(r.juste order by r.fait_le desc, r.recu_le desc, r.id) filter (where not r.apres))[1] as dernier,
      count(distinct (r.fait_le at time zone 'Europe/Paris')::date) filter (
        where r.seul and r.juste and r.mode = 'tape' and not r.aide
          and (r.dernier_rate is null or r.fait_le > r.dernier_rate)) as jours,
      max(r.fait_le) filter (where r.seul) as derniere_seul,
      max(r.fait_le) as derniere
    from r group by 1, 2, 3
  )
  select g.identity_id, g.question, g.forme,
    case when g.jours >= 2 and g.derniere_seul < now() - interval '30 days' then 'a_rafraichir'
         when g.jours >= 2 then 'su'
         when g.dernier = false then 'a_revoir'
         when g.deja_juste then 'reconnu'
         when g.deja_faux then 'a_revoir'
         else 'vu' end,
    g.essais, g.rates, g.derniere
  from g;
$function$;

-- La classe est à moi, et j'y ai ouvert le jeu (même refermé depuis : le suivi reste lisible).
create or replace function public._minijeu_ma_classe(p_jeu text, p_class_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_real_account() then raise exception 'not_authenticated'; end if;
  if not exists (
    select 1 from classes c join minijeux_classes o on o.class_id = c.id and o.jeu = p_jeu
    where c.id = p_class_id and c.user_id = auth.uid() and not coalesce(c.is_deleted, false)
  ) then
    raise exception 'forbidden';
  end if;
end;
$function$;

-- ── 3. Côté élève ───────────────────────────────────────────────────────────────────────────

-- Entrer avec son code. Erreurs : code_inconnu, trop_essais (adresse suspendue, 094), ferme.
create or replace function public.minijeu_entrer(p_jeu text, p_code text)
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_identity uuid;
  v_eleve record;
  v_seance text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_depot text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if p_code is null or p_code !~ '^\d{6}$' then return json_build_object('erreur', 'code_inconnu'); end if;
  if not exists (select 1 from minijeux where id = p_jeu and actif) then return json_build_object('erreur', 'ferme'); end if;
  if _student_code_gate(array[p_code]) then return json_build_object('erreur', 'trop_essais'); end if;

  select i.id into v_identity from student_identities i
  where i.student_code = p_code
    and exists (select 1 from students s
                where s.identity_id = i.id and not coalesce(s.is_deleted, false)
                  and (not public.is_real_account() or s.user_id = auth.uid()));
  if v_identity is null then return json_build_object('erreur', 'code_inconnu'); end if;
  select * into v_eleve from _minijeu_eleve(v_identity, p_jeu);
  if not found then return json_build_object('erreur', 'ferme'); end if;

  insert into minijeux_jetons (empreinte, genre, jeu, identity_id, expire_le) values
    (sha256(convert_to(v_seance, 'UTF8')), 'seance', p_jeu, v_identity, now() + interval '6 hours'),
    (sha256(convert_to(v_depot, 'UTF8')), 'depot', p_jeu, v_identity, now() + interval '14 days');
  -- Un élève garde ses 30 derniers jetons de chaque sorte : se reconnecter en boucle ne remplit pas la table.
  delete from minijeux_jetons j where j.empreinte in (
    select x.empreinte from (
      select t.empreinte, row_number() over (partition by t.genre order by t.cree_le desc) as rang
      from minijeux_jetons t where t.identity_id = v_identity and t.jeu = p_jeu
    ) x where x.rang > 30);

  return json_build_object(
    'jeton', v_seance, 'depot', v_depot, 'expire_dans', 6 * 3600,
    'prenom', v_eleve.pseudo, 'classe', v_eleve.class_name,
    'accueil', _minijeu_accueil(v_identity, p_jeu));
end;
$function$;

-- Retrouver son accueil sans retaper le code (page rechargée, copie de la maîtrise périmée).
create or replace function public.minijeu_accueil(p_jeton text)
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  j record;
  v_eleve record;
begin
  select * into j from _minijeu_jeton(p_jeton, 'seance');
  if j.err is not null then return json_build_object('erreur', j.err); end if;
  select * into v_eleve from _minijeu_eleve(j.identity_id, j.jeu);
  return json_build_object('prenom', v_eleve.pseudo, 'classe', v_eleve.class_name,
    'accueil', _minijeu_accueil(j.identity_id, j.jeu));
end;
$function$;

-- Charger une de ses parties ; p_precedent : l'état d'avant la dernière séance.
create or replace function public.minijeu_partie(p_jeton text, p_place integer, p_precedent boolean default false)
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  j record;
  p record;
begin
  select * into j from _minijeu_jeton(p_jeton, 'seance');
  if j.err is not null then return json_build_object('erreur', j.err); end if;
  select x.id, x.seances, x.etat, x.resume into p
  from minijeux_mes_parties m
  join minijeux_parties x on x.id = case when p_precedent then m.precedent else m.actuel end
  where m.identity_id = j.identity_id and m.jeu = j.jeu and m.place = p_place;
  if not found then return json_build_object('erreur', 'introuvable'); end if;
  return json_build_object('id', p.id, 'seances', p.seances, 'etat', p.etat, 'resume', p.resume);
end;
$function$;

-- Enregistrer, pour un à trois élèves, en un seul appel.
--   p_seance   la séance de jeu en cours (tirée à chaque chargement)
--   p_eleves   [{ jeton, reponses, succes: [..], rencontres: [..], copie, rev, garder, laisser }, …]
--                garder   faux : il joue sans garder la partie
--                laisser  la place (1 à 3) qu'il accepte de remplacer
--   p_partie   { id, seances, etat, resume }, ou null pour n'envoyer que des réponses
-- Rend une réponse par élève, dans l'ordre. Le refus de l'un n'empêche pas les autres.
--   partie : gardee | deja (il l'a déjà plus avancée) | plus_de_place | non_gardee | refusee
create or replace function public.minijeu_enregistrer(p_jeu text, p_seance uuid, p_eleves jsonb, p_partie jsonb default null)
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  e jsonb;
  j record;
  v_avant uuid;
  v_avant_seances jsonb;
  v_n integer;
  v_ids uuid[] := '{}';
  v_errs text[] := '{}';
  v_id uuid;
  v_equipe integer;
  v_out jsonb := '[]'::jsonb;
  v_res jsonb;
  v_profil minijeux_profils%rowtype;
  v_perimee boolean;
  v_partie uuid;
  v_seances jsonb;
  v_etat jsonb;
  v_resume jsonb;
  v_refus boolean := false;
  v_ecrite boolean := false;
  v_sort text;
  v_place integer;
  v_laisser integer;
  v_chemin text;
begin
  if p_seance is null or p_eleves is null or jsonb_typeof(p_eleves) <> 'array' then
    return json_build_object('erreur', 'demande_invalide');
  end if;
  v_n := jsonb_array_length(p_eleves);
  if v_n < 1 or v_n > 3 then return json_build_object('erreur', 'demande_invalide'); end if;

  -- Qui est là ?
  for e in select x from jsonb_array_elements(p_eleves) with ordinality t(x, o) order by o loop
    select * into j from _minijeu_jeton(e ->> 'jeton', 'seance');
    if j.err is null and j.jeu <> p_jeu then j.err := 'expire'; j.identity_id := null; end if;
    if j.err is null and j.identity_id = any (v_ids) then j.err := 'deja_la'; j.identity_id := null; end if;
    v_ids := v_ids || j.identity_id;
    v_errs := v_errs || j.err;
  end loop;
  select count(*) into v_equipe from unnest(v_ids) x where x is not null;
  if v_equipe = 0 then
    return json_build_object('eleves', (select json_agg(json_build_object('erreur', x) order by o) from unnest(v_errs) with ordinality t(x, o)));
  end if;
  -- Toujours dans le même ordre : deux équipes qui partagent un élève ne se bloquent pas.
  for v_id in select x from unnest(v_ids) x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended('minijeu:' || v_id::text, 0));
  end loop;

  -- La partie tient-elle debout ?
  if p_partie is not null and jsonb_typeof(p_partie) = 'object' then
    begin
      v_partie := (p_partie ->> 'id')::uuid;
      v_seances := p_partie -> 'seances';
      v_etat := p_partie -> 'etat';
      v_resume := coalesce(p_partie -> 'resume', '{}'::jsonb);
      for v_chemin in select unnest(a_retirer) from minijeux where id = p_jeu loop
        v_etat := v_etat #- string_to_array(v_chemin, '.');
        v_resume := v_resume #- string_to_array(v_chemin, '.');
      end loop;
      v_refus := v_partie is null
        or jsonb_typeof(v_seances) is distinct from 'array' or jsonb_array_length(v_seances) not between 1 and 300
        or jsonb_typeof(v_etat) is distinct from 'object' or octet_length(v_etat::text) > 65536
        or jsonb_typeof(v_resume) is distinct from 'object' or octet_length(v_resume::text) > 4096
        or exists (select 1 from jsonb_array_elements(v_seances) s
                   where jsonb_typeof(s) is distinct from 'array' or jsonb_array_length(s) <> 2
                      or (s ->> 0)::uuid is null or (s ->> 1)::integer is null or (s ->> 1)::integer < 1)
        or (v_seances -> -1 ->> 0)::uuid is distinct from p_seance
        -- Un identifiant déjà pris par une autre partie.
        or exists (select 1 from minijeux_parties p where p.id = v_partie and (p.jeu <> p_jeu or p.seances <> v_seances));
    exception when others then
      v_refus := true;
    end;
    v_ecrite := not v_refus and exists (select 1 from minijeux_parties p where p.id = v_partie);
  end if;

  for i in 1 .. v_n loop
    if v_errs[i] is not null then
      v_out := v_out || jsonb_build_object('erreur', v_errs[i]);
      continue;
    end if;
    v_id := v_ids[i];
    e := p_eleves -> (i - 1);
    v_res := jsonb_build_object('reponses', _minijeu_recoit(v_id, p_jeu, e -> 'reponses'));

    insert into minijeux_presences (jeu, seance, identity_id, equipe) values (p_jeu, p_seance, v_id, v_equipe)
    on conflict (jeu, seance, identity_id) do update
      set vu_le = now(), equipe = greatest(minijeux_presences.equipe, excluded.equipe);

    -- Profil : succès et rencontres s'ajoutent ; la copie ne passe que si elle part de la dernière.
    insert into minijeux_profils (identity_id, jeu) values (v_id, p_jeu) on conflict do nothing;
    select * into v_profil from minijeux_profils p where p.identity_id = v_id and p.jeu = p_jeu for update;
    v_perimee := false;
    if jsonb_typeof(e -> 'succes') = 'array' then
      select coalesce(jsonb_object_agg(s, jsonb_build_object('le', now(), 'equipe', v_equipe)), '{}'::jsonb) || v_profil.succes
      into v_profil.succes
      from (select distinct s from jsonb_array_elements_text(e -> 'succes') s where s ~ '^[a-z0-9_-]{1,40}$' limit 100) x;
    end if;
    if jsonb_typeof(e -> 'rencontres') = 'array' then
      select coalesce(array_agg(distinct q order by q), '{}') into v_profil.rencontres
      from (
        select unnest(v_profil.rencontres) q
        union
        select q from jsonb_array_elements_text(e -> 'rencontres') q where q = any (select unnest(g.questions) from minijeux g where g.id = p_jeu)
      ) x;
    end if;
    if jsonb_typeof(e -> 'copie') = 'object' and octet_length((e -> 'copie')::text) <= 65536 then
      if e ->> 'rev' = v_profil.rev::text then
        v_profil.copie := e -> 'copie';
        v_profil.rev := v_profil.rev + 1;
      else
        v_perimee := true;
      end if;
    end if;
    if (select count(*) from jsonb_object_keys(v_profil.succes)) > 200 then
      select p.succes into v_profil.succes from minijeux_profils p where p.identity_id = v_id and p.jeu = p_jeu;
    end if;
    update minijeux_profils p
    set succes = v_profil.succes, rencontres = v_profil.rencontres, copie = v_profil.copie, rev = v_profil.rev, maj_le = now()
    where p.identity_id = v_id and p.jeu = p_jeu;
    v_res := v_res || jsonb_build_object('rev', v_profil.rev, 'perimee', v_perimee);

    -- Partie : ranger l'état à la bonne place, sans jamais effacer autre chose que ce dont il est la suite.
    if p_partie is not null then
      v_sort := null;
      v_place := null;
      v_avant := null;
      v_avant_seances := null;
      if v_refus then
        v_sort := 'refusee';
      elsif coalesce(e -> 'garder', 'true'::jsonb) = 'false'::jsonb then
        v_sort := 'non_gardee';
      else
        v_laisser := case when e ->> 'laisser' in ('1', '2', '3') then (e ->> 'laisser')::integer end;
        -- a) la partie dont c'est la suite, la plus avancée d'abord
        select x.place, x.actuel, p.seances into v_place, v_avant, v_avant_seances
        from minijeux_mes_parties x join minijeux_parties p on p.id = x.actuel
        where x.identity_id = v_id and x.jeu = p_jeu and _minijeu_suite(p.seances, v_seances)
        order by jsonb_array_length(p.seances) desc, (p.seances -> -1 ->> 1)::integer desc limit 1;
        if found then
          v_sort := 'gardee';
        else
          -- b) un envoi en retard : il l'a déjà, plus avancée
          select x.place into v_place
          from minijeux_mes_parties x join minijeux_parties p on p.id = x.actuel
          where x.identity_id = v_id and x.jeu = p_jeu and _minijeu_suite(v_seances, p.seances) limit 1;
          if found then
            v_sort := 'deja';
          else
            -- c) une partie de plus : la place qu'il laisse, sinon une place libre
            if v_laisser is not null then
              v_place := v_laisser;
            else
              select g into v_place from generate_series(1, 3) g
              where not exists (select 1 from minijeux_mes_parties x where x.identity_id = v_id and x.jeu = p_jeu and x.place = g)
              order by g limit 1;
            end if;
            v_sort := case when v_place is null then 'plus_de_place' else 'gardee' end;
          end if;
        end if;
        if v_sort = 'gardee' then
          if not v_ecrite then
            insert into minijeux_parties (id, jeu, seances, etat, resume) values (v_partie, p_jeu, v_seances, v_etat, v_resume);
            v_ecrite := true;
          end if;
          insert into minijeux_mes_parties (identity_id, jeu, place, actuel) values (v_id, p_jeu, v_place, v_partie)
          on conflict (identity_id, jeu, place) do update set
            actuel = excluded.actuel, maj_le = now(),
            -- « précédent » : où elle en était avant la séance d'aujourd'hui, pas à la porte d'avant.
            precedent = case when v_avant is null then null
                             when v_avant_seances -> -1 ->> 0 = v_seances -> -1 ->> 0 then minijeux_mes_parties.precedent
                             else v_avant end;
        end if;
      end if;
      v_res := v_res || jsonb_build_object('partie', v_sort, 'place', v_place);
    end if;
    v_out := v_out || v_res;
  end loop;
  return json_build_object('eleves', v_out);
end;
$function$;

-- Les réponses restées sur un poste, déposées plus tard. Ne rend rien de l'élève.
create or replace function public.minijeu_deposer(p_depot text, p_reponses jsonb)
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  j record;
begin
  select * into j from _minijeu_jeton(p_depot, 'depot');
  if j.err is not null then return json_build_object('erreur', j.err); end if;
  perform pg_advisory_xact_lock(hashtextextended('minijeu:' || j.identity_id::text, 0));
  return _minijeu_recoit(j.identity_id, j.jeu, p_reponses)::json;
end;
$function$;

-- « Changer d'élève » : le jeton de séance meurt. Celui de dépôt reste, pour ce qui n'est pas parti.
create or replace function public.minijeu_sortir(p_jeton text)
returns void
language sql
security definer
set search_path to 'public'
as $function$
  delete from minijeux_jetons where empreinte = sha256(convert_to(coalesce(p_jeton, ''), 'UTF8')) and genre = 'seance';
$function$;

-- ── 4. Côté professeur ──────────────────────────────────────────────────────────────────────

-- La page d'entrée de l'onglet : chaque jeu, et chacune de mes classes.
create or replace function public.minijeux_mes_jeux()
returns json
language sql
stable
security definer
set search_path to 'public'
as $function$
  select coalesce(json_agg(json_build_object(
    'id', j.id, 'nom', j.nom, 'description', j.description, 'url', j.url, 'image_url', j.image_url,
    'questions', to_json(j.questions),
    'classes', (
      select coalesce(json_agg(json_build_object(
        'class_id', c.id, 'nom', c.name, 'ouvert', coalesce(o.ouvert, false), 'deja_ouvert', o.class_id is not null,
        'liste', coalesce(to_json(o.liste), '[]'::json), 'liste_jusqu', o.liste_jusqu,
        'eleves', (select count(*) from students s where s.class_id = c.id and not coalesce(s.is_deleted, false) and not s.is_witness),
        'cette_semaine', case when o.class_id is null then 0 else (
          select count(distinct s.identity_id) from students s
          join minijeux_presences p on p.identity_id = s.identity_id and p.jeu = j.id and p.vu_le > now() - interval '7 days'
          where s.class_id = c.id and not coalesce(s.is_deleted, false) and not s.is_witness) end
      ) order by c.name), '[]'::json)
      from classes c left join minijeux_classes o on o.class_id = c.id and o.jeu = j.id
      where c.user_id = auth.uid() and not coalesce(c.is_deleted, false))
  ) order by j.created_at, j.id), '[]'::json)
  from minijeux j where j.actif and public.is_real_account();
$function$;

create or replace function public.minijeu_ouvrir(p_jeu text, p_class_id uuid, p_ouvert boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_real_account() then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from classes c where c.id = p_class_id and c.user_id = auth.uid() and not coalesce(c.is_deleted, false))
     or not exists (select 1 from minijeux j where j.id = p_jeu and j.actif) then
    raise exception 'forbidden';
  end if;
  insert into minijeux_classes (jeu, class_id, ouvert) values (p_jeu, p_class_id, coalesce(p_ouvert, false))
  on conflict (jeu, class_id) do update set ouvert = excluded.ouvert, updated_at = now();
end;
$function$;

create or replace function public.minijeu_liste(p_jeu text, p_class_id uuid, p_questions text[], p_jusqu date default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_liste text[];
begin
  perform _minijeu_ma_classe(p_jeu, p_class_id);
  select coalesce(array_agg(distinct q order by q), '{}') into v_liste
  from unnest(p_questions) q where q = any (select unnest(j.questions) from minijeux j where j.id = p_jeu);
  if cardinality(v_liste) > 40 then raise exception 'liste_trop_longue'; end if;
  update minijeux_classes set liste = v_liste, liste_jusqu = p_jusqu, updated_at = now()
  where jeu = p_jeu and class_id = p_class_id;
end;
$function$;

-- Une classe : chaque élève en une ligne, et les formes les plus ratées (p_depuis : sur une période).
-- L'état des élèves, lui, tient toujours compte de tout. L'élève témoin n'est pas compté.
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
      with b as (
        select x.identity_id, count(*) filter (where x.etat = 'su') as su, count(*) filter (where x.etat = 'a_rafraichir') as a_rafraichir,
               count(*) filter (where x.etat = 'reconnu') as reconnu, count(*) filter (where x.etat = 'a_revoir') as a_revoir
        from _minijeu_bilan(p_jeu, v_ids) x where x.forme in ('preterit', 'participle') group by 1
      ), r as (
        select x.identity_id, count(*) as reponses, count(*) filter (where x.equipe > 1) as en_equipe, count(*) filter (where not x.juste) as rates
        from minijeux_reponses x
        where x.identity_id = any (v_ids) and x.jeu = p_jeu and x.ecartee_le is null and not x.hors_liste
          and (p_depuis is null or x.fait_le >= p_depuis)
        group by 1
      ), p as (
        select x.identity_id, count(*) as seances, count(*) filter (where x.equipe > 1) as seances_equipe, max(x.vu_le) as derniere
        from minijeux_presences x where x.identity_id = any (v_ids) and x.jeu = p_jeu group by 1
      ), t as (
        select x.identity_id, max(x.cree_le) as entree from minijeux_jetons x
        where x.identity_id = any (v_ids) and x.jeu = p_jeu and x.genre = 'seance' group by 1
      )
      select coalesce(json_agg(json_build_object(
        'student_id', s.id, 'pseudo', s.pseudo,
        'seances', coalesce(p.seances, 0), 'seances_equipe', coalesce(p.seances_equipe, 0),
        'reponses', coalesce(r.reponses, 0), 'en_equipe', coalesce(r.en_equipe, 0), 'rates', coalesce(r.rates, 0),
        'su', coalesce(b.su, 0), 'a_rafraichir', coalesce(b.a_rafraichir, 0), 'reconnu', coalesce(b.reconnu, 0), 'a_revoir', coalesce(b.a_revoir, 0),
        'succes', coalesce((select count(*) from minijeux_profils f, jsonb_object_keys(f.succes) where f.identity_id = s.identity_id and f.jeu = p_jeu), 0),
        'entree', t.entree, 'enregistre', p.derniere
      ) order by s.pseudo), '[]'::json)
      from students s
      left join b on b.identity_id = s.identity_id left join r on r.identity_id = s.identity_id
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
        'question', g.question, 'forme', g.forme, 'essais', g.essais, 'rates', g.rates, 'eleves', g.eleves,
        'erreurs', coalesce(e.erreurs, '[]'::json)
      ) order by g.rates desc, g.essais, g.question, g.forme), '[]'::json)
      from (select x.question, x.forme, count(*) as essais, count(*) filter (where not x.juste) as rates,
                   count(distinct x.identity_id) filter (where not x.juste) as eleves
            from x group by 1, 2) g
      left join e on e.question = g.question and e.forme = g.forme
      where g.rates > 0)
  );
end;
$function$;

-- Un élève : ses formes, ses erreurs telles que données, ses succès, ses séances et avec qui.
create or replace function public.minijeu_suivi_eleve(p_jeu text, p_student_id uuid)
returns json
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_identity uuid;
  v_class uuid;
  v_pseudo text;
begin
  if not public.is_real_account() then raise exception 'not_authenticated'; end if;
  select s.identity_id, s.class_id, s.pseudo into v_identity, v_class, v_pseudo
  from students s where s.id = p_student_id and s.user_id = auth.uid() and not coalesce(s.is_deleted, false);
  if v_identity is null then raise exception 'forbidden'; end if;
  perform _minijeu_ma_classe(p_jeu, v_class);

  return json_build_object(
    'pseudo', v_pseudo,
    'formes', (select coalesce(json_agg(json_build_object('question', b.question, 'forme', b.forme, 'etat', b.etat, 'essais', b.essais,
                 'rates', b.rates, 'derniere', b.derniere) order by b.question, b.forme), '[]'::json)
               from _minijeu_bilan(p_jeu, array[v_identity]) b),
    'succes', coalesce((select p.succes from minijeux_profils p where p.identity_id = v_identity and p.jeu = p_jeu), '{}'::jsonb),
    'erreurs', (select coalesce(json_agg(json_build_object('question', r.question, 'forme', r.forme, 'donne', r.donne, 'cause', r.cause,
                  'mode', r.mode, 'frappe', r.frappe, 'equipe', r.equipe, 'le', r.fait_le) order by r.fait_le desc), '[]'::json)
                from (select * from minijeux_reponses x where x.identity_id = v_identity and x.jeu = p_jeu and not x.juste
                        and not x.hors_liste and x.ecartee_le is null order by x.fait_le desc limit 100) r),
    'seances', (
      with r as (
        select x.seance, min(x.fait_le) as debut, max(x.fait_le) as fin, count(*) as reponses, count(*) filter (where x.juste) as justes,
               max(x.equipe) as equipe, bool_and(x.ecartee_le is not null) as ecartee
        from minijeux_reponses x where x.identity_id = v_identity and x.jeu = p_jeu group by 1
      ), t as (
        select coalesce(r.seance, p.seance) as seance, least(r.debut, p.debut) as debut, greatest(r.fin, p.vu_le) as fin,
               coalesce(r.reponses, 0) as reponses, coalesce(r.justes, 0) as justes,
               greatest(r.equipe, p.equipe) as equipe, coalesce(r.ecartee, false) as ecartee
        from r full join (select * from minijeux_presences x where x.identity_id = v_identity and x.jeu = p_jeu) p on p.seance = r.seance
      )
      select coalesce(json_agg(json_build_object(
        'seance', t.seance, 'debut', t.debut, 'fin', t.fin, 'reponses', t.reponses, 'justes', t.justes, 'equipe', t.equipe, 'ecartee', t.ecartee,
        -- Les équipiers que j'ai aussi ; les autres ne sont que comptés.
        'avec', (select coalesce(json_agg(s.pseudo order by s.pseudo), '[]'::json)
                 from minijeux_presences a join students s on s.identity_id = a.identity_id and s.user_id = auth.uid() and not coalesce(s.is_deleted, false)
                 where a.jeu = p_jeu and a.seance = t.seance and a.identity_id <> v_identity),
        'autres', (select count(*) from minijeux_presences a where a.jeu = p_jeu and a.seance = t.seance and a.identity_id <> v_identity
                   and not exists (select 1 from students s where s.identity_id = a.identity_id and s.user_id = auth.uid() and not coalesce(s.is_deleted, false)))
      ) order by t.debut desc), '[]'::json) from (select * from t order by t.debut desc limit 100) t)
  );
end;
$function$;

-- Écarter une séance jouée par quelqu'un d'autre, ou la reprendre. Vaut pour tous ses professeurs ; les
-- réponses ne sont pas effacées, et les succès restent.
create or replace function public.minijeu_ecarter(p_jeu text, p_student_id uuid, p_seance uuid, p_ecarter boolean)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_identity uuid;
  v_class uuid;
  v_n integer;
begin
  if not public.is_real_account() then raise exception 'not_authenticated'; end if;
  select s.identity_id, s.class_id into v_identity, v_class
  from students s where s.id = p_student_id and s.user_id = auth.uid() and not coalesce(s.is_deleted, false);
  if v_identity is null then raise exception 'forbidden'; end if;
  perform _minijeu_ma_classe(p_jeu, v_class);
  update minijeux_reponses r
  set ecartee_le = case when p_ecarter then now() end, ecartee_par = case when p_ecarter then auth.uid() end
  where r.identity_id = v_identity and r.jeu = p_jeu and r.seance = p_seance and (r.ecartee_le is not null) is distinct from p_ecarter;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

-- ── 5. Ménage de nuit ───────────────────────────────────────────────────────────────────────
-- Jetons finis ; états de partie restés seuls (deux élèves qui s'en détachent au même instant).
create or replace function public._minijeu_purge()
returns void
language sql
security definer
set search_path to 'public'
as $function$
  delete from minijeux_jetons where expire_le < now();
  delete from minijeux_parties p
  where p.cree_le < now() - interval '1 day'
    and not exists (select 1 from minijeux_mes_parties m where m.actuel = p.id or m.precedent = p.id);
$function$;

do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('purge-minijeux', '50 3 * * *', 'select public._minijeu_purge()');
  end if;
end;
$do$;

-- ── 6. Qui peut appeler quoi ────────────────────────────────────────────────────────────────
do $do$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname ~ '^_?minijeux?_' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('minijeu_entrer', 'minijeu_accueil', 'minijeu_partie', 'minijeu_enregistrer', 'minijeu_deposer', 'minijeu_sortir') then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.proname !~ '^_' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end;
$do$;

-- ── 7. Le premier jeu ───────────────────────────────────────────────────────────────────────
-- Les 176 verbes de src/content/verbs.json du jeu. Il reste fermé : aucune classe n'est ouverte ici.
insert into public.minijeux (id, nom, description, url, questions, formes, a_retirer)
values (
  'quatre-fragments',
  'Les Quatre Fragments',
  'Un jeu d''aventure pour apprendre les verbes irréguliers anglais.',
  'https://qwetsh.github.io/',
  regexp_split_to_array(btrim('
    abide arise awake be bear beat become beget begin bend bet bid bite bleed blow break breed bring
    broadcast build burn burst buy can cast catch chide choose cling clothe come cost creep cut deal dig dive
    do draw dream drink drive dwell eat fall feed feel fight find flee fling fly forbid forecast foresee
    forget forgive forsake freeze get give go grind grow hang have hear hide hit hold hurt keep kneel know
    lay lead lean leap learn leave lend let lie light lose make mean meet mow offset overcome partake pay
    plead preset prove put quit read relay rend rid ride ring rise run saw say see seek sell send set shake
    shed shine shoe shoot show shut sing sink sit slay sleep slide slink slit smell sow speak speed spell
    spend spill spin spit split spoil spread spring stand steal stick sting stink strew strike strive swear
    sweat sweep swell swim swing take teach tear tell think thrive throw thrust tread typeset undergo
    understand wake wear weep wet win wind withdraw wring write
  ', E' \r\n'), '\s+'),
  array['base', 'preterit', 'participle', 'fr', 'famille'],
  array['journal', 'pedago', 'profil', 'vars.nom']
)
on conflict (id) do update set
  nom = excluded.nom, description = excluded.description, url = excluded.url,
  questions = excluded.questions, formes = excluded.formes, a_retirer = excluded.a_retirer;

notify pgrst, 'reload schema';
