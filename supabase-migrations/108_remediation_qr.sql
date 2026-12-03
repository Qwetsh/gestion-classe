-- ============================================================
-- Migration 108 : QR code personnel de la fiche de correction (lot 1 du plan PLAN_remediation_qr.md)
-- ============================================================
-- Sur la fiche de correction imprimée par le site, un QR code propre à l'élève ouvrira (lot 2) une
-- page « Ma correction » et « Mes priorités » : des exercices de remédiation choisis par « souci »
-- (une difficulté précise, reliée à une compétence). Cette migration pose la base ; elle ne touche
-- à aucune table ni fonction existante.
--
-- Numéro : 106 et 107 sont pris par deux branches non fusionnées (jeu d'évasion) ; d'où 108.
--
-- Ce qu'elle crée :
--  1. assessment_link_generations : la « génération » des liens d'une éval. « Couper les liens »
--     l'augmente et supprime les liens : les QR déjà imprimés ne mènent plus à rien.
--  2. assessment_student_links : un lien par (éval, élève). Le jeton (20 caractères, après le # de
--     l'adresse) est calculé par la fonction serveur eval-eleve à partir d'un secret, de l'éval, de
--     l'élève et de la génération : la réimpression redonne le même QR. Seule son empreinte
--     (SHA-256) est gardée ici. Expire (60 jours par défaut).
--  3. remediation_sets : la définition des soucis et exercices (remediation.json, v 1) d'une éval
--     ou de sa série, éventuellement propre à une version de sujet. Fermée aux élèves par défaut.
--  4. remediation_assignments : les priorités d'un élève (3 soucis au plus, dans l'ordre). Hors de
--     assessment_grades.details : un renvoi de notes ne les efface pas, et leur envoi ne touche ni
--     la note ni la validation.
--  5. remediation_progress : exercice fait, meilleur score (0 à 1). Écrite seulement par le chemin
--     du code élève (lot 4) ; rien ne l'écrit encore. Pas de réponse, pas d'historique.
--  6. _assessment_release(éval, élève) : les verrous de l'espace élève, rendus en quatre booléens,
--     avec exactement la logique de get_student_grades (093), get_student_work_correction (064) et
--     de la fonction serveur student-doc. get_student_grades n'est pas réécrite : un test
--     (src/lib/__tests__/remediationDb.test.ts) prouve que les deux disent la même chose.
--  7. _eval_links_issue / _eval_links_store / _eval_links_revoke / _eval_link_get : les quatre
--     opérations de la fonction serveur eval-eleve, qui seule les appelle (clé de service).
--
-- Sécurité :
--  - Toutes les tables portent user_id ; un professeur ne lit que ses lignes. Les liens, les
--    générations et la progression ne s'écrivent que par la fonction serveur (pas de politique
--    d'écriture). Les définitions et les priorités s'écrivent par le professeur, qui doit être un
--    vrai compte (is_real_account, 096) et posséder l'éval ou la série, et l'élève.
--  - Les fonctions _eval_* reçoivent l'identifiant du professeur en paramètre : c'est la fonction
--    serveur qui l'a vérifié (auth.getUser sur son jeton de session). Elles sont donc fermées à
--    tout autre que la clé de service (revoke ... from public, anon, authenticated).
--  - Un élève qui a changé de classe perd l'accès, comme partout dans l'espace élève.
--
-- Rejouable. Retour arrière :
--   drop function if exists public._eval_link_get(text);
--   drop function if exists public._eval_links_revoke(uuid, uuid);
--   drop function if exists public._eval_links_store(uuid, uuid, integer, jsonb, integer);
--   drop function if exists public._eval_links_issue(uuid, uuid, uuid[]);
--   drop function if exists public._assessment_release(uuid, uuid);
--   drop table if exists public.remediation_progress, public.remediation_assignments,
--     public.remediation_sets, public.assessment_student_links, public.assessment_link_generations;
-- ============================================================

-- ------------------------------------------------------------
-- 1. Génération des liens d'une éval
-- ------------------------------------------------------------
create table if not exists public.assessment_link_generations (
  assessment_id uuid primary key references public.written_assessments(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  generation    integer not null default 1 check (generation >= 1),
  updated_at    timestamptz not null default now()
);

comment on table public.assessment_link_generations is
  'Génération des liens QR personnels d''une éval : « Couper les liens » l''augmente, les anciens QR ne mènent plus à rien.';

create index if not exists idx_assessment_link_generations_user on public.assessment_link_generations (user_id);

-- ------------------------------------------------------------
-- 2. Liens personnels (QR de la fiche de correction)
-- ------------------------------------------------------------
create table if not exists public.assessment_student_links (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  assessment_id uuid not null references public.written_assessments(id) on delete cascade,
  student_id    uuid not null references public.students(id) on delete cascade,
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  generation    integer not null check (generation >= 1),
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now(),
  unique (assessment_id, student_id)
);

comment on table public.assessment_student_links is
  'Lien QR personnel d''un élève vers sa correction et ses priorités, pour une éval. Jamais le jeton : son empreinte.';
comment on column public.assessment_student_links.token_hash is
  'SHA-256 (hexadécimal) du jeton de 20 caractères placé après le # de l''adresse ; le jeton lui-même n''est stocké nulle part.';

create index if not exists idx_assessment_student_links_user on public.assessment_student_links (user_id);
create index if not exists idx_assessment_student_links_student on public.assessment_student_links (student_id);

-- ------------------------------------------------------------
-- 3. Définition des soucis et exercices
-- ------------------------------------------------------------
create table if not exists public.remediation_sets (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  series_id        uuid references public.assessment_series(id) on delete cascade,
  assessment_id    uuid references public.written_assessments(id) on delete cascade,
  subject_version  text check (subject_version is null or btrim(subject_version) <> ''),
  -- coalesce : une clé absente rendrait le contrôle NULL, qu'une contrainte laisse passer
  definition       jsonb not null check (coalesce(
                     jsonb_typeof(definition) = 'object'
                     and definition ->> 'v' = '1'
                     and jsonb_typeof(definition -> 'soucis') = 'array'
                     and octet_length(definition::text) <= 1048576,
                   false)),
  open_to_students boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Une définition appartient à une éval ou à une série, pas aux deux
  check (num_nonnulls(series_id, assessment_id) = 1)
);

comment on table public.remediation_sets is
  'Soucis et exercices de remédiation (remediation.json, v 1) d''une éval ou de sa série ; celle de l''éval l''emporte.';
comment on column public.remediation_sets.subject_version is
  'Version de sujet (assessment_grades.subject_version) à laquelle la définition s''applique ; NULL = toutes.';
comment on column public.remediation_sets.open_to_students is
  'Faux tant que le professeur n''a pas ouvert les exercices aux élèves.';

-- Une seule définition par éval (ou série) et par version de sujet, « toutes versions » compris
create unique index if not exists uq_remediation_sets_assessment
  on public.remediation_sets (assessment_id, subject_version) nulls not distinct where assessment_id is not null;
create unique index if not exists uq_remediation_sets_series
  on public.remediation_sets (series_id, subject_version) nulls not distinct where series_id is not null;
create index if not exists idx_remediation_sets_user on public.remediation_sets (user_id);

-- ------------------------------------------------------------
-- 4. Priorités d'un élève
-- ------------------------------------------------------------

create table if not exists public.remediation_assignments (
  assessment_id uuid not null references public.written_assessments(id) on delete cascade,
  student_id    uuid not null references public.students(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  -- 3 clés au plus, courtes, sans accent, sans vide ni doublon (« deux-reactions », « plus-loin »)
  soucis        text[] not null default '{}' check (
                  cardinality(soucis) <= 3
                  and array_position(soucis, null) is null
                  and array_position(soucis, '') is null
                  and array_to_string(soucis, ',') ~ '^([a-z0-9][a-z0-9-]{0,39}(,[a-z0-9][a-z0-9-]{0,39})*)?$'
                  and (cardinality(soucis) < 2 or soucis[1] <> soucis[2])
                  and (cardinality(soucis) < 3 or (soucis[1] <> soucis[3] and soucis[2] <> soucis[3]))
                ),
  source        text not null check (source in ('claude', 'regle', 'prof')),
  updated_at    timestamptz not null default now(),
  primary key (assessment_id, student_id)
);

comment on table public.remediation_assignments is
  'Priorités de remédiation d''un élève pour une éval : 3 clés de soucis au plus, dans l''ordre. Hors de assessment_grades.details.';
comment on column public.remediation_assignments.source is
  'claude = attribué pendant la correction ; regle = calculé par le déclencheur ; prof = retouché à la main.';

create index if not exists idx_remediation_assignments_user on public.remediation_assignments (user_id);
create index if not exists idx_remediation_assignments_student on public.remediation_assignments (student_id);

-- ------------------------------------------------------------
-- 5. Suivi minimal
-- ------------------------------------------------------------
create table if not exists public.remediation_progress (
  assessment_id uuid not null references public.written_assessments(id) on delete cascade,
  student_id    uuid not null references public.students(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  exercise_id   text not null check (exercise_id ~ '^[a-z0-9][a-z0-9-]{0,59}$'),
  done          boolean not null default false,
  best_score    numeric check (best_score is null or (best_score >= 0 and best_score <= 1)),
  updated_at    timestamptz not null default now(),
  primary key (assessment_id, student_id, exercise_id)
);

comment on table public.remediation_progress is
  'Exercice de remédiation fait ou non, meilleur score (0 à 1). Écrite seulement quand l''élève a saisi son code. Aucune réponse.';

create index if not exists idx_remediation_progress_user on public.remediation_progress (user_id);
create index if not exists idx_remediation_progress_student on public.remediation_progress (student_id);

-- ------------------------------------------------------------
-- Sécurité par ligne
-- ------------------------------------------------------------
alter table public.assessment_link_generations enable row level security;
alter table public.assessment_student_links enable row level security;
alter table public.remediation_sets enable row level security;
alter table public.remediation_assignments enable row level security;
alter table public.remediation_progress enable row level security;

-- Aucun accès sans compte : la page du QR passe par la fonction serveur eval-eleve
revoke all on public.assessment_link_generations from anon;
revoke all on public.assessment_student_links from anon;
revoke all on public.remediation_sets from anon;
revoke all on public.remediation_assignments from anon;
revoke all on public.remediation_progress from anon;

-- Liens, générations, suivi : écrits seulement par les fonctions serveur
revoke insert, update on public.assessment_link_generations from authenticated;
revoke insert, update, delete on public.assessment_student_links from authenticated;
revoke insert, update on public.remediation_progress from authenticated;

drop policy if exists "assessment_link_generations_select" on public.assessment_link_generations;
create policy "assessment_link_generations_select" on public.assessment_link_generations
  for select using (auth.uid() = user_id);

drop policy if exists "assessment_student_links_select" on public.assessment_student_links;
create policy "assessment_student_links_select" on public.assessment_student_links
  for select using (auth.uid() = user_id);

drop policy if exists "remediation_progress_select" on public.remediation_progress;
create policy "remediation_progress_select" on public.remediation_progress
  for select using (auth.uid() = user_id);

-- Fin d'année : le professeur peut effacer le suivi de ses élèves
drop policy if exists "remediation_progress_delete" on public.remediation_progress;
create policy "remediation_progress_delete" on public.remediation_progress
  for delete using (auth.uid() = user_id);

drop policy if exists "remediation_sets_select" on public.remediation_sets;
create policy "remediation_sets_select" on public.remediation_sets
  for select using (auth.uid() = user_id);

drop policy if exists "remediation_sets_insert" on public.remediation_sets;
create policy "remediation_sets_insert" on public.remediation_sets
  for insert with check (
    auth.uid() = user_id
    and public.is_real_account()
    and (
      exists (select 1 from public.written_assessments a where a.id = assessment_id and a.user_id = auth.uid())
      or exists (select 1 from public.assessment_series se where se.id = series_id and se.user_id = auth.uid())
    )
  );

drop policy if exists "remediation_sets_update" on public.remediation_sets;
create policy "remediation_sets_update" on public.remediation_sets
  for update using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and public.is_real_account()
    and (
      exists (select 1 from public.written_assessments a where a.id = assessment_id and a.user_id = auth.uid())
      or exists (select 1 from public.assessment_series se where se.id = series_id and se.user_id = auth.uid())
    )
  );

drop policy if exists "remediation_sets_delete" on public.remediation_sets;
create policy "remediation_sets_delete" on public.remediation_sets
  for delete using (auth.uid() = user_id);

drop policy if exists "remediation_assignments_select" on public.remediation_assignments;
create policy "remediation_assignments_select" on public.remediation_assignments
  for select using (auth.uid() = user_id);

drop policy if exists "remediation_assignments_insert" on public.remediation_assignments;
create policy "remediation_assignments_insert" on public.remediation_assignments
  for insert with check (
    auth.uid() = user_id
    and public.is_real_account()
    and exists (select 1 from public.written_assessments a where a.id = assessment_id and a.user_id = auth.uid())
    and exists (select 1 from public.students s where s.id = student_id and s.user_id = auth.uid())
  );

drop policy if exists "remediation_assignments_update" on public.remediation_assignments;
create policy "remediation_assignments_update" on public.remediation_assignments
  for update using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and public.is_real_account()
    and exists (select 1 from public.written_assessments a where a.id = assessment_id and a.user_id = auth.uid())
    and exists (select 1 from public.students s where s.id = student_id and s.user_id = auth.uid())
  );

drop policy if exists "remediation_assignments_delete" on public.remediation_assignments;
create policy "remediation_assignments_delete" on public.remediation_assignments
  for delete using (auth.uid() = user_id);

-- ------------------------------------------------------------
-- 6. Les verrous de l'espace élève, en un seul endroit lisible
-- ------------------------------------------------------------
-- Rend quatre booléens pour un élève et une éval :
--   listed              : l'éval apparaît dans son onglet Notes (get_student_grades la liste) ;
--   grade_visible       : sa note se voit (validée par le professeur, 053) ;
--   corrections_visible : le corrigé et la copie corrigée se voient (corrections non retenues, 064) ;
--   details_visible     : le commentaire et le détail par question se voient (les deux à la fois).
-- « Note visible » et « corrections visibles » ne s'emboîtent pas : le corrigé se voit dès que les
-- corrections sont libérées, même si la note de l'élève est encore en brouillon (comme aujourd'hui).
--
-- Mêmes conditions que get_student_grades après resolve_student_code : élève non supprimé, dans une
-- classe non supprimée, onglet Notes ouvert à sa classe (ou élève témoin), éval de cette classe,
-- non supprimée, publiée.
create or replace function public._assessment_release(
  p_assessment_id uuid,
  p_student_id uuid,
  out listed boolean,
  out grade_visible boolean,
  out corrections_visible boolean,
  out details_visible boolean
)
returns record
language plpgsql
stable
set search_path = public
as $$
declare
  v_withheld boolean;
  v_validated boolean;
begin
  listed := false;
  grade_visible := false;
  corrections_visible := false;
  details_visible := false;

  select a.corrections_withheld, coalesce(g.is_validated, false)
    into v_withheld, v_validated
  from students s
  join classes c
    on c.id = s.class_id and not coalesce(c.is_deleted, false)
  join written_assessments a
    on a.id = p_assessment_id
   and a.class_id = s.class_id
   and a.is_deleted = false
   and a.published_to_students = true
  left join class_student_tabs cst on cst.class_id = s.class_id
  left join assessment_grades g on g.assessment_id = a.id and g.student_id = s.id
  where s.id = p_student_id
    and not s.is_deleted
    and (coalesce(cst.show_grades, false) or coalesce(s.is_witness, false))
  limit 1;

  if not found then
    return;
  end if;

  listed := true;
  grade_visible := v_validated;
  corrections_visible := not v_withheld;
  details_visible := v_validated and not v_withheld;
end;
$$;

comment on function public._assessment_release(uuid, uuid) is
  'Verrous de l''espace élève pour une éval : listée, note visible, corrections visibles, détail visible. Même logique que get_student_grades (093).';

revoke all on function public._assessment_release(uuid, uuid) from public, anon, authenticated;
grant execute on function public._assessment_release(uuid, uuid) to service_role;

-- ------------------------------------------------------------
-- 7. Les opérations de la fonction serveur eval-eleve
-- ------------------------------------------------------------

-- Avant de créer les liens : l'éval est-elle au professeur, quelle est la génération en cours,
-- quels élèves de la classe (tous si p_student_ids est NULL) ? NULL si l'éval n'est pas à lui.
create or replace function public._eval_links_issue(p_user_id uuid, p_assessment_id uuid, p_student_ids uuid[])
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
  v_class_id uuid;
  v_generation integer;
  v_students uuid[];
begin
  select a.class_id into v_class_id
  from written_assessments a
  where a.id = p_assessment_id and a.user_id = p_user_id and a.is_deleted = false;
  if not found then
    return null;
  end if;

  insert into assessment_link_generations (assessment_id, user_id)
  values (p_assessment_id, p_user_id)
  on conflict (assessment_id) do nothing;

  select g.generation into v_generation
  from assessment_link_generations g
  where g.assessment_id = p_assessment_id;

  select coalesce(array_agg(s.id order by s.id), '{}') into v_students
  from students s
  where s.class_id = v_class_id
    and s.user_id = p_user_id
    and not s.is_deleted
    and (p_student_ids is null or s.id = any (p_student_ids));

  return jsonb_build_object('generation', v_generation, 'students', to_jsonb(v_students));
end;
$$;

-- Enregistre les empreintes calculées par la fonction serveur. Réimpression (même génération, même
-- empreinte) : le lien reste le même et son expiration est repoussée s'il le faut, jamais avancée.
-- NULL si l'éval n'est pas au professeur, ou si les liens ont été coupés entre-temps.
create or replace function public._eval_links_store(
  p_user_id uuid,
  p_assessment_id uuid,
  p_generation integer,
  p_links jsonb,
  p_days integer
)
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
  v_class_id uuid;
  v_generation integer;
  v_result jsonb;
begin
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'eval_links_store: durée hors limites (1 à 365 jours)';
  end if;
  if p_links is null or jsonb_typeof(p_links) <> 'array' then
    raise exception 'eval_links_store: liste de liens attendue';
  end if;

  select a.class_id into v_class_id
  from written_assessments a
  where a.id = p_assessment_id and a.user_id = p_user_id and a.is_deleted = false;
  if not found then
    return null;
  end if;

  -- Verrou : une coupure ne peut pas se glisser entre la lecture et l'écriture
  select g.generation into v_generation
  from assessment_link_generations g
  where g.assessment_id = p_assessment_id
  for update;
  if v_generation is distinct from p_generation then
    return null;
  end if;

  insert into assessment_student_links as l (user_id, assessment_id, student_id, token_hash, generation, expires_at)
  select p_user_id, p_assessment_id, s.id, x.token_hash, p_generation, now() + make_interval(days => p_days)
  from jsonb_to_recordset(p_links) as x(student_id uuid, token_hash text)
  join students s
    on s.id = x.student_id
   and s.user_id = p_user_id
   and s.class_id = v_class_id
   and not s.is_deleted
  on conflict (assessment_id, student_id) do update set
    expires_at = case
      when l.token_hash = excluded.token_hash and l.generation = excluded.generation
        then greatest(l.expires_at, excluded.expires_at)
      else excluded.expires_at
    end,
    created_at = case
      when l.token_hash = excluded.token_hash and l.generation = excluded.generation then l.created_at
      else now()
    end,
    token_hash = excluded.token_hash,
    generation = excluded.generation;

  select coalesce(jsonb_agg(jsonb_build_object('student_id', l.student_id, 'expires_at', l.expires_at) order by l.student_id), '[]'::jsonb)
    into v_result
  from assessment_student_links l
  where l.assessment_id = p_assessment_id
    and l.student_id in (select (e ->> 'student_id')::uuid from jsonb_array_elements(p_links) as e);

  return v_result;
end;
$$;

-- « Couper les liens » : nouvelle génération, liens supprimés. Rend la nouvelle génération, ou NULL
-- si l'éval n'est pas au professeur.
create or replace function public._eval_links_revoke(p_user_id uuid, p_assessment_id uuid)
returns integer
language plpgsql
volatile
set search_path = public
as $$
declare
  v_generation integer;
begin
  perform 1
  from written_assessments a
  where a.id = p_assessment_id and a.user_id = p_user_id and a.is_deleted = false;
  if not found then
    return null;
  end if;

  insert into assessment_link_generations as g (assessment_id, user_id, generation)
  values (p_assessment_id, p_user_id, 2)
  on conflict (assessment_id) do update set generation = g.generation + 1, updated_at = now()
  returning g.generation into v_generation;

  delete from assessment_student_links l where l.assessment_id = p_assessment_id;
  return v_generation;
end;
$$;

-- Ce que voit la page du QR. Trois réponses seulement :
--   {"state":"expired"} : jeton inconnu, mal formé, expiré, d'une ancienne génération, éval ou élève
--                         supprimé, élève changé de classe. Toutes identiques : rien à apprendre.
--   {"state":"pending"} : lien valable, mais l'éval n'est pas listée pour l'élève ou ses corrections
--                         sont retenues (rattrapages). « Pas encore disponible ».
--   {"state":"open", ...} : le prénom (premier mot du pseudo), le nom et la date de l'éval, la
--                         présence d'une correction, et, si le professeur les a ouverts, les soucis
--                         et les priorités de l'élève. Jamais la note ni le détail par question.
create or replace function public._eval_link_get(p_token_hash text)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  v_expired constant jsonb := '{"state":"expired"}'::jsonb;
  v_link assessment_student_links%rowtype;
  v_generation integer;
  v_assessment written_assessments%rowtype;
  v_pseudo text;
  v_release record;
  v_definition jsonb;
  v_open boolean;
  v_soucis text[];
  v_has_assignment boolean := false;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return v_expired;
  end if;

  select * into v_link from assessment_student_links l where l.token_hash = p_token_hash;
  if not found or v_link.expires_at <= now() then
    return v_expired;
  end if;

  select g.generation into v_generation
  from assessment_link_generations g
  where g.assessment_id = v_link.assessment_id;
  if v_generation is distinct from v_link.generation then
    return v_expired;
  end if;

  select * into v_assessment
  from written_assessments a
  where a.id = v_link.assessment_id and a.user_id = v_link.user_id and a.is_deleted = false;
  if not found then
    return v_expired;
  end if;

  select s.pseudo into v_pseudo
  from students s
  where s.id = v_link.student_id
    and s.user_id = v_link.user_id
    and s.class_id = v_assessment.class_id
    and not s.is_deleted;
  if not found then
    return v_expired;
  end if;

  select * into v_release from _assessment_release(v_assessment.id, v_link.student_id);
  if not (v_release.listed and v_release.corrections_visible) then
    return '{"state":"pending"}'::jsonb;
  end if;

  -- Définition : celle de l'éval l'emporte sur celle de sa série, une version de sujet précise sur
  -- « toutes versions »
  select rs.definition, rs.open_to_students into v_definition, v_open
  from remediation_sets rs
  left join assessment_grades g on g.assessment_id = v_assessment.id and g.student_id = v_link.student_id
  where rs.user_id = v_assessment.user_id
    and (rs.assessment_id = v_assessment.id
         or (v_assessment.series_id is not null and rs.series_id = v_assessment.series_id))
    and (rs.subject_version is null or rs.subject_version = g.subject_version)
  order by (rs.assessment_id is not null) desc, (rs.subject_version is not null) desc
  limit 1;

  if coalesce(v_open, false) then
    select ra.soucis into v_soucis
    from remediation_assignments ra
    where ra.assessment_id = v_assessment.id
      and ra.student_id = v_link.student_id
      and ra.user_id = v_assessment.user_id;
    v_has_assignment := found;
  end if;

  return jsonb_build_object(
    'state', 'open',
    'prenom', split_part(btrim(v_pseudo), ' ', 1),
    'assessment', jsonb_build_object('name', v_assessment.name, 'date', v_assessment.date),
    'has_correction', v_assessment.library_correction_board_id is not null,
    'remediation', case when coalesce(v_open, false) then jsonb_build_object(
      'definition', v_definition,
      'soucis', case when v_has_assignment then to_jsonb(v_soucis) else null end
    ) end
  );
end;
$$;

revoke all on function public._eval_links_issue(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public._eval_links_store(uuid, uuid, integer, jsonb, integer) from public, anon, authenticated;
revoke all on function public._eval_links_revoke(uuid, uuid) from public, anon, authenticated;
revoke all on function public._eval_link_get(text) from public, anon, authenticated;
grant execute on function public._eval_links_issue(uuid, uuid, uuid[]) to service_role;
grant execute on function public._eval_links_store(uuid, uuid, integer, jsonb, integer) to service_role;
grant execute on function public._eval_links_revoke(uuid, uuid) to service_role;
grant execute on function public._eval_link_get(text) to service_role;
