begin;

create function public.pilot_begin_dispatch(p_run uuid) returns boolean
language sql set search_path = '' as $$
  with changed as (
    update public.pilot_runs set data = data || jsonb_build_object('dispatch', jsonb_build_object('phase','sending'), 'sentAt', now())
      where id = p_run and state = 'DISPATCHED' and data ? 'dispatchIntent'
        and not (data ? 'dispatch') returning id
  ) select exists (select 1 from changed);
$$;

create function public.pilot_record_dispatch(p_run uuid, p_result jsonb) returns boolean
language sql set search_path = '' as $$
  with changed as (
    update public.pilot_runs set data = data || jsonb_build_object('dispatch', p_result), updated_at = now()
      where id = p_run and state = 'DISPATCHED' and data->'dispatch'->>'phase' = 'sending'
        and p_result->>'phase' in ('sent','ambiguous','rejected') returning id
  ) select exists (select 1 from changed);
$$;

create function public.pilot_bind_action(p_run uuid, p_actions text, p_fallback boolean) returns boolean
language sql set search_path = '' as $$
  with changed as (
    update public.pilot_runs
      set data = data || jsonb_build_object('actionsRunId', p_actions, 'heartbeat', now()),
        state = 'CODE_GEN', updated_at = now()
      where id = p_run and state = 'DISPATCHED' and not (data ? 'actionsRunId' or data ? 'finishing')
        and (
          (data->'dispatch'->>'phase' = 'sent' and data->'dispatch'->>'runId' = p_actions)
          or (p_fallback and data->'dispatch'->>'phase' = 'ambiguous')
        ) returning id
  ) select exists (select 1 from changed);
$$;

create table public.pilot_job_tokens (
  run_id uuid not null references public.pilot_runs(id),
  token text not null,
  expires_at timestamptz not null,
  primary key (run_id, token)
);
alter table public.pilot_job_tokens enable row level security;
revoke all on public.pilot_job_tokens from public;

create function public.pilot_job_update(p_run uuid, p_actions text, p_expected text, p_seq integer, p_state text, p_patch jsonb)
returns boolean language sql set search_path = '' as $$
  with changed as (
    update public.pilot_runs
      set data = data || p_patch || jsonb_build_object('seq', p_seq + 1), state = p_state, updated_at = now()
      where id = p_run and state = p_expected and data->>'actionsRunId' = p_actions
        and coalesce((data->>'seq')::integer, 0) = p_seq and not (data ? 'stop' or data ? 'finishing')
      returning id
  ) select exists (select 1 from changed);
$$;

create function public.pilot_job_token(p_run uuid, p_actions text, p_state text, p_token text, p_expires timestamptz)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform 1 from public.pilot_runs where id = p_run and state = p_state
    and data->>'actionsRunId' = p_actions and not (data ? 'stop' or data ? 'finishing') for update;
  if not found then return false; end if;
  insert into public.pilot_job_tokens(run_id, token, expires_at) values (p_run, p_token, p_expires) on conflict do nothing;
  return true;
end $$;

create function public.pilot_hold_finishing(p_run uuid, p_fence uuid, p_expected text, p_seq integer)
returns boolean language sql set search_path = '' as $$
  with changed as (
    update public.pilot_runs set data = data || '{"finishing":true}', updated_at = now()
      where id = p_run and fence = p_fence and state = p_expected and lease_until > now()
        and coalesce((data->>'seq')::integer, 0) = p_seq returning id
  ) select exists (select 1 from changed);
$$;

create function public.pilot_architecture_return(p_run uuid, p_fence uuid, p_category text)
returns boolean language plpgsql set search_path = '' as $$
declare held public.pilot_runs;
begin
  select * into held from public.pilot_runs
    where id = p_run and fence = p_fence and state = 'CODE_REVIEW' and lease_until > now()
      and data->>'stop' = 'architecture_return' and data->>'category' = p_category for update;
  if not found then return false; end if;
  if held.data ? 'architectureReturnRecorded' then return true; end if;
  update public.pilot_tickets set architecture_returns = architecture_returns + 1
    where task_id = held.task_id and architecture_returns < 3;
  if not found then return false; end if;
  update public.pilot_runs set data = data || jsonb_build_object('architectureReturnRecorded',true,
    'lesson', jsonb_build_object('stage','CODE_REVIEW','signature',p_category)), updated_at = now() where id = p_run;
  return true;
end $$;

revoke execute on function public.pilot_begin_dispatch(uuid), public.pilot_record_dispatch(uuid,jsonb),
  public.pilot_bind_action(uuid,text,boolean), public.pilot_job_update(uuid,text,text,integer,text,jsonb),
  public.pilot_job_token(uuid,text,text,text,timestamptz), public.pilot_hold_finishing(uuid,uuid,text,integer),
  public.pilot_architecture_return(uuid,uuid,text) from public;
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.pilot_job_tokens from %I', r);
      execute format('revoke execute on function public.pilot_begin_dispatch(uuid), public.pilot_record_dispatch(uuid,jsonb), public.pilot_bind_action(uuid,text,boolean), public.pilot_job_update(uuid,text,text,integer,text,jsonb), public.pilot_job_token(uuid,text,text,text,timestamptz), public.pilot_hold_finishing(uuid,uuid,text,integer), public.pilot_architecture_return(uuid,uuid,text) from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, delete on public.pilot_job_tokens to service_role;
    grant execute on function public.pilot_begin_dispatch(uuid), public.pilot_record_dispatch(uuid,jsonb),
      public.pilot_bind_action(uuid,text,boolean), public.pilot_job_update(uuid,text,text,integer,text,jsonb),
      public.pilot_job_token(uuid,text,text,text,timestamptz), public.pilot_hold_finishing(uuid,uuid,text,integer),
      public.pilot_architecture_return(uuid,uuid,text) to service_role;
  end if;
end $$;

commit;
