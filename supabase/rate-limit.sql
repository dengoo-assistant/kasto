-- Kasto: per-key rate limits for the agent API
-- Run once in the Supabase SQL editor. Safe to re-run.

create table if not exists public.agent_rate (
  key_id  uuid    not null,
  window  text    not null,          -- 'minute' | 'hour'
  bucket  bigint  not null,
  count   int     not null default 0,
  primary key (key_id, window, bucket)
);

-- counters are written by the edge function with the service role; nobody else needs them
alter table public.agent_rate enable row level security;
revoke all on public.agent_rate from anon, authenticated;

create or replace function public.agent_rate_hit(
  p_key uuid, p_minute bigint, p_hour bigint, p_min_max int default 60, p_hour_max int default 600
) returns table (allowed boolean, retry_after int)
language plpgsql security definer set search_path = public as $$
declare m int; h int;
begin
  insert into public.agent_rate (key_id, window, bucket, count) values (p_key, 'minute', p_minute, 1)
    on conflict (key_id, window, bucket) do update set count = public.agent_rate.count + 1
    returning count into m;
  insert into public.agent_rate (key_id, window, bucket, count) values (p_key, 'hour', p_hour, 1)
    on conflict (key_id, window, bucket) do update set count = public.agent_rate.count + 1
    returning count into h;

  -- old buckets are worthless; clear them as we go so the table never grows
  delete from public.agent_rate where window = 'minute' and bucket < p_minute - 5;
  delete from public.agent_rate where window = 'hour'   and bucket < p_hour - 6;

  if m > p_min_max then return query select false, 60 - extract(second from now())::int; return; end if;
  if h > p_hour_max then return query select false, 3600 - (extract(minute from now())::int * 60 + extract(second from now())::int); return; end if;
  return query select true, 0;
end $$;

-- Idempotency that cannot lie: one comment per (task, agent, key).
-- The API also checks in code, but the index is what makes a double-post impossible.
create unique index if not exists task_events_agent_idem
  on public.task_events (task_id, actor_id, (payload->>'idempotency_key'))
  where type = 'comment' and payload->>'idempotency_key' is not null;

-- Revoke the throwaway key created during the end-to-end test (agent e2e-bot-8fte).
update public.agent_keys set revoked_at = now()
where agent_id in (select id from public.profiles where handle = 'e2e-bot-8fte')
  and revoked_at is null;
