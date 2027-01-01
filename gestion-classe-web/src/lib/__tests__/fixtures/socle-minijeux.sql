-- Socle de la base pour essayer la migration 117 (mini-jeux) dans une base en mémoire (PGlite,
-- src/lib/__tests__/minijeuxDb.test.ts). Colonnes, contraintes, politiques et déclencheurs relevés en
-- production le 01/01/2027 (structure seulement). Les fonctions ne sont pas recopiées : le test les lit
-- dans leurs fichiers de migration, identiques à la production à cette date.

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
-- Comme chez Supabase : tout est donné aux trois rôles, les migrations referment.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create table public.error_logs (
  id uuid primary key default gen_random_uuid(), user_id uuid, user_email text, error_message text not null,
  error_stack text, page_url text, created_at timestamptz not null default now()
);
create table public.student_code_failures (
  id bigint generated always as identity primary key, ip text not null, code_hash text not null, created_at timestamptz not null default now()
);
create table public.schools (
  id uuid primary key default gen_random_uuid(), name text not null, city text, uai varchar(8) unique,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now(), verified_at timestamptz
);
create table public.school_members (
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null, subject text, role text not null default 'member', joined_at timestamptz not null default now(),
  status text not null default 'active', promoted_at timestamptz, primary key (school_id, user_id)
);
create table public.school_classes (
  id uuid primary key default gen_random_uuid(), school_id uuid not null references public.schools(id) on delete cascade,
  school_year varchar(9) not null, name text not null, name_key text not null, created_at timestamptz not null default now(),
  unique (school_id, school_year, name_key)
);
create table public.classes (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, name text not null,
  created_at timestamptz not null default now(), updated_at timestamptz, is_deleted boolean default false,
  school_class_id uuid references public.school_classes(id) on delete set null
);
create table public.student_identities (
  id uuid primary key default gen_random_uuid(), student_code varchar(6) not null unique, created_at timestamptz not null default now()
);
create table public.retired_student_codes (student_code varchar(6) primary key, retired_at timestamptz not null default now());
create table public.students (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, pseudo text not null,
  class_id uuid references public.classes(id) on delete set null, created_at timestamptz not null default now(), updated_at timestamptz,
  is_deleted boolean default false, photo_path text, gender varchar(1) default 'M', student_code varchar(6),
  is_witness boolean not null default false, has_pap boolean not null default false, has_ppre boolean not null default false,
  has_pai boolean not null default false, identity_id uuid not null references public.student_identities(id)
);
create unique index students_one_per_teacher on public.students (user_id, identity_id);
create table public.student_code_changes (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade, old_code varchar(6) not null, new_code varchar(6) not null,
  reason text not null, changed_at timestamptz not null default now()
);
create table public.student_work_held (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, codes_key text not null, codes text[] not null
);

alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.student_identities enable row level security;
create policy "Users can view own classes" on public.classes for select using (auth.uid() = user_id);
create policy "Users can insert own classes" on public.classes for insert with check (auth.uid() = user_id);
create policy "Users can update own classes" on public.classes for update using (auth.uid() = user_id);
create policy "Users can delete own classes" on public.classes for delete using (auth.uid() = user_id);
create policy "Users can view own students" on public.students for select using (auth.uid() = user_id);
create policy "Users can insert own students" on public.students for insert with check (auth.uid() = user_id);
create policy "Users can update own students" on public.students for update using (auth.uid() = user_id);
create policy "Users can delete own students" on public.students for delete using (auth.uid() = user_id);
