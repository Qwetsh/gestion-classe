-- Socle minimal de la base de production, pour essayer une migration dans une base en mémoire
-- (PGlite, src/lib/__tests__/remediationDb.test.ts). Seulement les colonnes que lisent
-- get_student_grades (093), resolve_student_code (094), is_real_account (096) et la migration 108.
-- Ces trois fonctions ne sont pas recopiées ici : le test les lit dans leurs fichiers de migration
-- (identiques à la production, vérifié le 03/12/2026).

-- Rôles et schéma auth à la manière de Supabase
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
create function auth.role() returns text language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

-- Supabase donne tout aux trois rôles sur ce qui se crée dans public ; la sécurité par ligne et
-- les revoke des migrations font le reste
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null default 'Classe',
  is_deleted boolean default false
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  pseudo text not null,
  class_id uuid references public.classes(id),
  is_deleted boolean default false,
  student_code varchar,
  is_witness boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.assessment_series (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null default 'Série',
  subject_path text,
  correction_path text
);

create table public.written_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  class_id uuid not null references public.classes(id),
  name text not null default 'Évaluation',
  subject text,
  date date,
  period smallint,
  kind text not null default 'ecrit',
  coefficient numeric not null default 1,
  bareme_total numeric default 20,
  counts_in_average boolean not null default true,
  only_if_raises_average boolean not null default false,
  is_deleted boolean default false,
  published_to_students boolean not null default false,
  corrections_withheld boolean not null default false,
  subject_path text,
  correction_path text,
  series_id uuid references public.assessment_series(id),
  library_correction_board_id uuid
);

create table public.assessment_grades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  assessment_id uuid not null references public.written_assessments(id),
  student_id uuid not null references public.students(id),
  grade numeric,
  grade_raw numeric,
  comment text,
  details jsonb,
  is_validated boolean not null default false,
  status text not null default 'noted',
  subject_version text,
  unique (assessment_id, student_id)
);

create table public.class_student_tabs (
  class_id uuid primary key,
  user_id uuid not null,
  show_grades boolean not null default false
);

create table public.activity_assessments (
  activity_id uuid not null,
  class_id uuid not null,
  assessment_id uuid not null,
  user_id uuid not null
);

create table public.student_works (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null,
  student_id uuid not null,
  is_deleted boolean not null default false,
  correction jsonb,
  status text not null default 'draft'
);

-- Le frein sur les essais de codes (094) ne s'essaie pas ici : il laisse tout passer
create function public._student_code_gate(p_codes text[], p_ip text default null)
returns boolean language sql volatile as $$ select false $$;
