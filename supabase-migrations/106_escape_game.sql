-- 106 — Journal complet des escape games
--
-- Un escape game web, hébergé hors de l'application, identifie 1 à 3 élèves par poste avec leur
-- code élève, comme l'Hôpital virtuel. Pour la connexion, la sauvegarde et le suivi en direct, il
-- passe par les fonctions student_work_* existantes. Cette migration ajoute seulement de quoi
-- garder le journal complet des actions de jeu, pour que l'enseignant puisse l'analyser.
--
-- Ce que fait cette migration :
--   * escape_runs : une partie par groupe d'élèves et par jeu (résumé, durée, poste titulaire) ;
--   * escape_run_students : les élèves de chaque partie ;
--   * escape_event_batches : le journal, par lots numérotés envoyés par le poste ;
--   * trois fonctions ouvertes aux élèves (escape_run_start, escape_log_events,
--     escape_run_finish), qui passent par _student_work_resolve, donc par le frein de la 094 ;
--   * une purge mensuelle : les lots d'une année scolaire disparaissent au 1er septembre
--     suivant. Les parties (escape_runs) et leur résumé restent.
--
-- Rien n'est écrit directement par les clients : l'enseignant lit ses propres lignes, les
-- élèves n'écrivent que par les fonctions. Aucun code élève n'est stocké : un groupe est
-- désigné par l'empreinte de ses identifiants d'élèves.
--
-- Plafonds : 500 événements et 64 Ko par lot, 5 Mo et 2 000 lots par partie ; par jour,
-- 20 parties et 15 Mo par élève, 300 Mo par enseignant ; résumé de 20 Ko. Une partie sans
-- nouvelles depuis 3 heures est close (« abandon ») au démarrage suivant d'un de ses élèves.
--
-- Rejouable.

-- ── Tables ──────────────────────────────────────────────────────────────────────────────────

create table if not exists public.escape_runs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  game          text not null check (game ~ '^[a-z0-9-]{3,40}$'),
  game_version  text check (char_length(game_version) <= 20),
  class_id      uuid references public.classes(id) on delete set null,
  students_key  text not null,
  device_id     uuid not null,
  started_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  ended_at      timestamptz,
  end_reason    text check (end_reason in ('sortie', 'temps', 'prof', 'abandon')),
  batches       integer not null default 0,
  bytes         integer not null default 0,
  summary       jsonb check (summary is null or (jsonb_typeof(summary) = 'object' and octet_length(summary::text) <= 20480))
);

comment on table public.escape_runs is
  'Partie d''escape game jouée par un groupe de 1 à 3 élèves. Écrite seulement par escape_run_start, escape_log_events et escape_run_finish.';
comment on column public.escape_runs.students_key is
  'md5 des identifiants des élèves du groupe, triés et joints par « + ». Jamais les codes.';
comment on column public.escape_runs.device_id is
  'Poste titulaire : seul ce poste peut écrire dans la partie. Change quand un autre poste la reprend.';
comment on column public.escape_runs.summary is
  'Résumé envoyé par le jeu à la fin de la partie (20 Ko au plus).';

-- Une seule partie ouverte par groupe et par jeu.
create unique index if not exists escape_runs_open_idx
  on public.escape_runs (user_id, game, students_key) where ended_at is null;
create index if not exists escape_runs_user_idx
  on public.escape_runs (user_id, started_at desc);

create table if not exists public.escape_run_students (
  run_id      uuid not null references public.escape_runs(id) on delete cascade,
  student_id  uuid not null references public.students(id) on delete cascade,
  primary key (run_id, student_id)
);

comment on table public.escape_run_students is 'Élèves d''une partie d''escape game.';

create index if not exists escape_run_students_student_idx
  on public.escape_run_students (student_id);

create table if not exists public.escape_event_batches (
  run_id       uuid not null references public.escape_runs(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  device_id    uuid not null,
  seq          integer not null check (seq >= 0),
  received_at  timestamptz not null default now(),
  n            smallint not null check (n between 0 and 500),
  events       jsonb not null check (jsonb_typeof(events) = 'array'),
  primary key (run_id, device_id, seq)
);

comment on table public.escape_event_batches is
  'Journal d''une partie, par lots numérotés (seq) propres à chaque poste. Purgé au 1er septembre suivant.';

-- ── Droits : lecture par l'enseignant propriétaire, aucune écriture directe ─────────────────

alter table public.escape_runs enable row level security;
alter table public.escape_run_students enable row level security;
alter table public.escape_event_batches enable row level security;

revoke all on public.escape_runs from anon, authenticated;
revoke all on public.escape_run_students from anon, authenticated;
revoke all on public.escape_event_batches from anon, authenticated;
grant select on public.escape_runs to authenticated;
grant select on public.escape_run_students to authenticated;
grant select on public.escape_event_batches to authenticated;

drop policy if exists escape_runs_read on public.escape_runs;
create policy escape_runs_read on public.escape_runs
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_real_account()));

drop policy if exists escape_run_students_read on public.escape_run_students;
create policy escape_run_students_read on public.escape_run_students
  for select to authenticated
  using (
    (select public.is_real_account())
    and exists (select 1 from public.escape_runs r
                 where r.id = escape_run_students.run_id and r.user_id = (select auth.uid()))
  );

drop policy if exists escape_event_batches_read on public.escape_event_batches;
create policy escape_event_batches_read on public.escape_event_batches
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_real_account()));

-- ── Début ou reprise d'une partie ───────────────────────────────────────────────────────────
-- Reprend la partie ouverte du même groupe pour ce jeu (le poste qui reprend devient titulaire),
-- sinon en crée une. Les appels simultanés pour des élèves communs sont mis en file (verrou par
-- élève, pris dans un ordre fixe), ce qui tient aussi le plafond de 20 parties par jour.

create or replace function public.escape_run_start(p_codes text[], p_game text, p_device uuid, p_version text default null)
 returns json
 language plpgsql
 volatile
 security definer
 set search_path = public, pg_temp
as $function$
declare
  v_err text;
  v_user uuid;
  v_students uuid[];
  v_classes uuid[];
  v_class uuid;
  v_key text;
  v_lock int;
  v_locks int[];
  v_day_start timestamptz;
  v_run record;
  v_resumed boolean := false;
  v_other boolean;
begin
  select min(r.err), min(r.user_id::text)::uuid,
         array_agg(r.student_id order by r.student_id) filter (where r.student_id is not null),
         array_agg(distinct r.class_id) filter (where r.class_id is not null)
    into v_err, v_user, v_students, v_classes
    from public._student_work_resolve(p_codes) r;
  if v_err is not null then return json_build_object('error', v_err); end if;
  if v_user is null or v_students is null then return json_build_object('error', 'invalid_code'); end if;

  if p_game is null or p_game !~ '^[a-z0-9-]{3,40}$' then
    return json_build_object('error', 'invalid_game');
  end if;
  if p_version is not null and p_version !~ '^[A-Za-z0-9._+-]{1,20}$' then
    return json_build_object('error', 'invalid_version');
  end if;
  if p_device is null then return json_build_object('error', 'invalid_device'); end if;

  v_key := md5(array_to_string(v_students, '+'));
  v_class := case when cardinality(v_classes) = 1 then v_classes[1] end;

  select array_agg(distinct k order by k) into v_locks
    from (select hashtext(s::text) as k from unnest(v_students) s) t;
  foreach v_lock in array v_locks loop
    perform pg_advisory_xact_lock(106, v_lock);
  end loop;

  -- Parties de ces élèves restées ouvertes sans nouvelles depuis 3 heures (navigateur fermé sans
  -- fin de partie) : closes à leur dernier signe de vie. Lignes verrouillées dans l'ordre des id.
  update escape_runs r
     set ended_at = r.last_seen_at, end_reason = 'abandon'
   where r.id in (
     select x.id
       from escape_runs x
       join escape_run_students rs on rs.run_id = x.id
      where rs.student_id = any (v_students)
        and x.ended_at is null and x.last_seen_at < now() - interval '3 hours'
      order by x.id
        for update of x
   );

  select r.id, r.started_at into v_run
    from escape_runs r
   where r.user_id = v_user and r.game = p_game and r.students_key = v_key and r.ended_at is null
   for update;

  if found then
    update escape_runs set device_id = p_device, last_seen_at = now() where id = v_run.id;
    v_resumed := true;
  else
    v_day_start := date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris';
    if exists (
      select 1
        from escape_run_students rs
        join escape_runs r on r.id = rs.run_id
       where rs.student_id = any (v_students) and r.started_at >= v_day_start
       group by rs.student_id
      having count(*) >= 20
    ) then
      return json_build_object('error', 'too_many_runs');
    end if;

    insert into escape_runs (user_id, game, game_version, class_id, students_key, device_id)
    values (v_user, p_game, p_version, v_class, v_key, p_device)
    returning id, started_at into v_run;

    insert into escape_run_students (run_id, student_id)
    select v_run.id, s from unnest(v_students) s;
  end if;

  -- Un de ces élèves a-t-il une partie ouverte du même jeu avec un autre groupe ?
  select exists (
    select 1
      from escape_run_students rs
      join escape_runs r on r.id = rs.run_id
     where rs.student_id = any (v_students)
       and r.user_id = v_user and r.game = p_game
       and r.ended_at is null and r.students_key <> v_key
  ) into v_other;

  return json_build_object(
    'run_id', v_run.id,
    'started_at', v_run.started_at,
    'server_now', now(),
    'resumed', v_resumed,
    'other_group_open', v_other
  );
end;
$function$;

-- ── Envoi d'un lot du journal ───────────────────────────────────────────────────────────────
-- Un lot renvoyé après une coupure (même poste, même numéro) est ignoré : duplicate = true.
-- La ligne de la partie est verrouillée le temps de l'appel : les plafonds par partie tiennent
-- même si deux lots arrivent en même temps, et une reprise par un autre poste passe avant ou
-- après. Les plafonds par jour (élève, enseignant) peuvent être dépassés d'un lot ou deux.
-- La taille est mesurée sur le JSON réécrit par PostgreSQL, plus long que celui envoyé : le jeu
-- vise 48 Ko par lot pour rester sous 64 Ko.

create or replace function public.escape_log_events(p_codes text[], p_run_id uuid, p_device uuid, p_seq int, p_events jsonb)
 returns json
 language plpgsql
 volatile
 security definer
 set search_path = public, pg_temp
as $function$
declare
  v_err text;
  v_user uuid;
  v_students uuid[];
  v_key text;
  v_run record;
  v_n int;
  v_size int;
  v_inserted int;
  v_day_start timestamptz;
begin
  select min(r.err), min(r.user_id::text)::uuid,
         array_agg(r.student_id order by r.student_id) filter (where r.student_id is not null)
    into v_err, v_user, v_students
    from public._student_work_resolve(p_codes) r;
  if v_err is not null then return json_build_object('error', v_err); end if;
  if v_user is null or v_students is null then return json_build_object('error', 'invalid_code'); end if;

  if p_run_id is null or p_device is null then return json_build_object('error', 'unknown_run'); end if;
  if p_seq is null or p_seq < 0 then return json_build_object('error', 'invalid_seq'); end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    return json_build_object('error', 'invalid_events');
  end if;
  v_n := jsonb_array_length(p_events);
  v_size := octet_length(p_events::text);
  if v_n > 500 or v_size > 65536 then return json_build_object('error', 'batch_too_large'); end if;

  v_key := md5(array_to_string(v_students, '+'));

  select r.id, r.device_id, r.ended_at, r.batches, r.bytes into v_run
    from escape_runs r
   where r.id = p_run_id and r.user_id = v_user and r.students_key = v_key
   for update;
  if not found then return json_build_object('error', 'unknown_run'); end if;

  if v_run.ended_at is not null and v_run.ended_at < now() - interval '10 minutes' then
    return json_build_object('error', 'closed');
  end if;
  if v_run.device_id <> p_device then return json_build_object('error', 'taken_over'); end if;

  -- Lot déjà reçu : on répond oui sans rien compter, avant de regarder les plafonds.
  if exists (select 1 from escape_event_batches b
              where b.run_id = p_run_id and b.device_id = p_device and b.seq = p_seq) then
    return json_build_object('ok', true, 'duplicate', true, 'server_now', now());
  end if;

  if v_run.bytes + v_size > 5242880 or v_run.batches >= 2000 then
    return json_build_object('error', 'run_full');
  end if;

  -- Volume du jour : 15 Mo par élève, 300 Mo par enseignant (parties actives depuis minuit).
  v_day_start := date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris';
  if exists (
    select 1
      from escape_run_students rs
      join escape_runs r on r.id = rs.run_id
     where rs.student_id = any (v_students) and r.last_seen_at >= v_day_start
     group by rs.student_id
    having sum(r.bytes) + v_size > 15728640
  ) or (
    select coalesce(sum(r.bytes), 0) from escape_runs r
     where r.user_id = v_user and r.last_seen_at >= v_day_start
  ) + v_size > 314572800 then
    return json_build_object('error', 'daily_quota');
  end if;

  insert into escape_event_batches (run_id, user_id, device_id, seq, n, events)
  values (p_run_id, v_user, p_device, p_seq, v_n, p_events)
  on conflict (run_id, device_id, seq) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    return json_build_object('ok', true, 'duplicate', true, 'server_now', now());
  end if;

  update escape_runs
     set last_seen_at = now(), batches = batches + 1, bytes = bytes + v_size
   where id = p_run_id;

  return json_build_object('ok', true, 'duplicate', false, 'server_now', now());
end;
$function$;

-- ── Fin de partie ───────────────────────────────────────────────────────────────────────────
-- Idempotente : la première fin compte (heure et raison). Dans les 10 minutes qui suivent, un
-- nouvel appel peut encore remplacer le résumé ; ensuite, il ne change plus rien.

create or replace function public.escape_run_finish(p_codes text[], p_run_id uuid, p_device uuid, p_reason text, p_summary jsonb default null)
 returns json
 language plpgsql
 volatile
 security definer
 set search_path = public, pg_temp
as $function$
declare
  v_err text;
  v_user uuid;
  v_students uuid[];
  v_key text;
  v_run record;
  v_ended timestamptz;
begin
  select min(r.err), min(r.user_id::text)::uuid,
         array_agg(r.student_id order by r.student_id) filter (where r.student_id is not null)
    into v_err, v_user, v_students
    from public._student_work_resolve(p_codes) r;
  if v_err is not null then return json_build_object('error', v_err); end if;
  if v_user is null or v_students is null then return json_build_object('error', 'invalid_code'); end if;

  if p_run_id is null or p_device is null then return json_build_object('error', 'unknown_run'); end if;
  if p_reason is null or p_reason not in ('sortie', 'temps', 'prof', 'abandon') then
    return json_build_object('error', 'invalid_reason');
  end if;
  if p_summary is not null and (jsonb_typeof(p_summary) <> 'object' or octet_length(p_summary::text) > 20480) then
    return json_build_object('error', 'invalid_summary');
  end if;

  v_key := md5(array_to_string(v_students, '+'));

  select r.id, r.device_id, r.ended_at into v_run
    from escape_runs r
   where r.id = p_run_id and r.user_id = v_user and r.students_key = v_key
   for update;
  if not found then return json_build_object('error', 'unknown_run'); end if;
  if v_run.device_id <> p_device then return json_build_object('error', 'taken_over'); end if;

  if v_run.ended_at is not null and v_run.ended_at < now() - interval '10 minutes' then
    return json_build_object('ok', true, 'ended_at', v_run.ended_at, 'server_now', now());
  end if;

  update escape_runs
     set ended_at = coalesce(ended_at, now()),
         end_reason = coalesce(end_reason, p_reason),
         summary = coalesce(p_summary, summary),
         last_seen_at = now()
   where id = p_run_id
  returning ended_at into v_ended;

  return json_build_object('ok', true, 'ended_at', v_ended, 'server_now', now());
end;
$function$;

revoke all on function public.escape_run_start(text[], text, uuid, text) from public;
revoke all on function public.escape_log_events(text[], uuid, uuid, int, jsonb) from public;
revoke all on function public.escape_run_finish(text[], uuid, uuid, text, jsonb) from public;
grant execute on function public.escape_run_start(text[], text, uuid, text) to anon, authenticated;
grant execute on function public.escape_log_events(text[], uuid, uuid, int, jsonb) to anon, authenticated;
grant execute on function public.escape_run_finish(text[], uuid, uuid, text, jsonb) to anon, authenticated;

comment on function public.escape_run_start(text[], text, uuid, text) is
  'Escape game : début ou reprise de la partie d''un groupe (1 à 3 codes élèves, même enseignant). Le poste appelant devient titulaire.';
comment on function public.escape_log_events(text[], uuid, uuid, int, jsonb) is
  'Escape game : un lot du journal (500 événements et 64 Ko au plus). Un lot déjà reçu est ignoré.';
comment on function public.escape_run_finish(text[], uuid, uuid, text, jsonb) is
  'Escape game : fin de partie, avec sa raison et son résumé. Idempotente.';

-- ── Purge : les lots d'une année scolaire partent au 1er septembre suivant ─────────────────
-- Tâche mensuelle plutôt qu'annuelle : un passage manqué est rattrapé le mois suivant.

do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'purge-escape-event-batches',
      '20 4 1 * *',
      $cron$delete from public.escape_event_batches
             where received_at < (make_date(extract(year from (now() at time zone 'Europe/Paris') - interval '8 months')::int, 9, 1)::timestamp
                                  at time zone 'Europe/Paris')$cron$
    );
  else
    raise notice 'pg_cron absent : la purge des lots d''escape game n''est pas planifiée.';
  end if;
end;
$do$;

notify pgrst, 'reload schema';
