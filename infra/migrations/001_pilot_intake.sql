begin;

create table public.pilot_projects (
  board_id text primary key check (board_id <> '103'),
  project jsonb not null
);

create table public.pilot_tickets (
  task_id text primary key,
  board_id text not null references public.pilot_projects(board_id),
  plan_version integer not null default 0,
  architecture_returns integer not null default 0 check (architecture_returns between 0 and 3)
);

create table public.pilot_runs (
  id uuid primary key default gen_random_uuid(),
  task_id text not null references public.pilot_tickets(task_id),
  board_id text not null references public.pilot_projects(board_id),
  state text not null check (state in ('CLAIMED','DISPATCHED','CODE_GEN','DYNAMIC_ENV','TEST','HOLDOUT','CODE_REVIEW','VERIFY','PUBLISH','ESCALATED','ARCHITECTURE','CANCELLED','PR_OPEN')),
  fence uuid not null default gen_random_uuid(),
  lease_until timestamptz not null default (now() + interval '2 minutes'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data jsonb not null default '{"executionRetries":0}'::jsonb
);

create unique index pilot_one_active_run on public.pilot_runs(task_id)
  where state in ('CLAIMED','DISPATCHED','CODE_GEN','DYNAMIC_ENV','TEST','HOLDOUT','CODE_REVIEW','VERIFY','PUBLISH');

alter table public.pilot_projects enable row level security;
alter table public.pilot_tickets enable row level security;
alter table public.pilot_runs enable row level security;

create function public.pilot_try_claim(p_task text, p_board text) returns jsonb
language plpgsql set search_path = '' as $$
declare result public.pilot_runs;
begin
  if not exists (select 1 from public.pilot_projects where board_id = p_board) then return null; end if;
  insert into public.pilot_tickets(task_id, board_id) values (p_task, p_board) on conflict do nothing;
  if not exists (select 1 from public.pilot_tickets where task_id = p_task and board_id = p_board) then return null; end if;
  insert into public.pilot_runs(task_id, board_id, state) values (p_task, p_board, 'CLAIMED')
    on conflict do nothing returning * into result;
  if not found then return null; end if;
  return to_jsonb(result);
end $$;

create function public.pilot_take_lease(p_run uuid) returns jsonb
language sql set search_path = '' as $$
  update public.pilot_runs
    set fence = gen_random_uuid(), lease_until = now() + interval '2 minutes', updated_at = now()
    where id = p_run and lease_until <= now()
      and state in ('CLAIMED','DISPATCHED','CODE_GEN','DYNAMIC_ENV','TEST','HOLDOUT','CODE_REVIEW','VERIFY','PUBLISH')
    returning to_jsonb(pilot_runs);
$$;

create function public.pilot_advance(p_run uuid, p_fence uuid, p_expected text, p_state text, p_patch jsonb) returns boolean
language sql set search_path = '' as $$
  with changed as (
    update public.pilot_runs
      set state = p_state, data = data || p_patch, updated_at = now()
      where id = p_run and fence = p_fence and state = p_expected and lease_until > now()
      returning id
  ) select exists (select 1 from changed);
$$;

create function public.pilot_release(p_run uuid, p_fence uuid, p_expected text) returns boolean
language sql set search_path = '' as $$
  with changed as (
    delete from public.pilot_runs
      where id = p_run and fence = p_fence and state = p_expected and lease_until > now()
        and state = 'CLAIMED' and not (data ? 'statusIntent' or data ? 'dispatchIntent')
      returning id
  ) select exists (select 1 from changed);
$$;

create function public.pilot_reserve_snapshot(p_run uuid, p_fence uuid, p_reservation jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  held public.pilot_runs;
  version integer;
begin
  select * into held from public.pilot_runs
    where id = p_run and fence = p_fence and state = 'CLAIMED' and lease_until > now() for update;
  if not found then return null; end if;
  if held.data ? 'snapshotReservation' then return held.data->'snapshotReservation'; end if;
  if p_reservation is null then return null; end if;
  update public.pilot_tickets set plan_version = plan_version + 1
    where task_id = held.task_id returning plan_version into version;
  p_reservation := p_reservation || jsonb_build_object('version', version);
  update public.pilot_runs set data = data || jsonb_build_object('snapshotReservation', p_reservation), updated_at = now()
    where id = p_run;
  return p_reservation;
end $$;

revoke all on public.pilot_projects, public.pilot_tickets, public.pilot_runs from public;
revoke execute on function public.pilot_try_claim(text,text), public.pilot_take_lease(uuid),
  public.pilot_advance(uuid,uuid,text,text,jsonb), public.pilot_release(uuid,uuid,text),
  public.pilot_reserve_snapshot(uuid,uuid,jsonb) from public;
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.pilot_projects, public.pilot_tickets, public.pilot_runs from %I', r);
      execute format('revoke execute on function public.pilot_try_claim(text,text), public.pilot_take_lease(uuid), public.pilot_advance(uuid,uuid,text,text,jsonb), public.pilot_release(uuid,uuid,text), public.pilot_reserve_snapshot(uuid,uuid,jsonb) from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.pilot_projects, public.pilot_tickets, public.pilot_runs to service_role;
    grant execute on function public.pilot_try_claim(text,text), public.pilot_take_lease(uuid),
      public.pilot_advance(uuid,uuid,text,text,jsonb), public.pilot_release(uuid,uuid,text),
      public.pilot_reserve_snapshot(uuid,uuid,jsonb) to service_role;
  end if;
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id, name, public) values ('dcf-pilot', 'dcf-pilot', false)
      on conflict (id) do update set public = false;
  end if;
end $$;

commit;
