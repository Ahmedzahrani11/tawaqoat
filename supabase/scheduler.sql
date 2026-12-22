-- Run after schema.sql and after deploying functions/sync. Replace the project ref if the project changes.
create extension if not exists pg_net;
create extension if not exists pg_cron;

create function private.call_sync(p_mode text) returns bigint
language sql set search_path = '' as $$
  select net.http_post(
    url := 'https://qcmvssvzpkockrvwsluu.supabase.co/functions/v1/sync',
    body := jsonb_build_object('mode', p_mode),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-sync-secret', (select value from private.config where key = 'sync_secret')),
    timeout_milliseconds := 50000)
$$;

-- every minute: full refresh when the last one is over 3 hours old, otherwise only when a match is on
create function private.tick() returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from private.matches where state in ('pre', 'in') and not excluded
      and kickoff between now() - interval '6 hours' and now() + interval '5 minutes') then
    perform private.call_sync('live');
  end if;
  if coalesce((select value::timestamptz from private.config where key = 'last_full'), '-infinity') < now() - interval '3 hours'
     and extract(minute from now())::int % 5 = 0 then
    perform private.call_sync('full');
  end if;
end $$;
revoke execute on function private.call_sync, private.tick from public, anon, authenticated;

select cron.schedule('sync-matches', '* * * * *', 'select private.tick()');
select cron.schedule('clean-cron-log', '17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$);
