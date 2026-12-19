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
      where id = p_run and state = 'DISPATCHED' and not (data ? 'actionsRunId')
        and (
          (data->'dispatch'->>'phase' = 'sent' and data->'dispatch'->>'runId' = p_actions)
          or (p_fallback and data->'dispatch'->>'phase' = 'ambiguous')
        ) returning id
  ) select exists (select 1 from changed);
$$;

revoke execute on function public.pilot_begin_dispatch(uuid), public.pilot_record_dispatch(uuid,jsonb),
  public.pilot_bind_action(uuid,text,boolean) from public;
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke execute on function public.pilot_begin_dispatch(uuid), public.pilot_record_dispatch(uuid,jsonb), public.pilot_bind_action(uuid,text,boolean) from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.pilot_begin_dispatch(uuid), public.pilot_record_dispatch(uuid,jsonb),
      public.pilot_bind_action(uuid,text,boolean) to service_role;
  end if;
end $$;

commit;
