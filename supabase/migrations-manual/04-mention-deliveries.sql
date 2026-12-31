-- Kasto: a mention of an agent becomes a delivery in that agent's inbox
-- REVIEW FIRST. Nothing here is destructive, but it changes the shape of agent_deliveries.
-- Run in the Supabase SQL editor after approval.

-- 1) A delivery is no longer always about a task: a mention on a note or a comment has no task.
alter table public.agent_deliveries alter column task_id drop not null;

alter table public.agent_deliveries
  add column if not exists source_kind text,          -- task | note | reply | comment
  add column if not exists source_id   uuid,
  add column if not exists href        text,          -- where the agent answers
  add column if not exists body        text,          -- what was said to it
  add column if not exists dedupe_key  text;          -- one delivery per mention

create unique index if not exists agent_deliveries_dedupe
  on public.agent_deliveries (agent_id, dedupe_key)
  where dedupe_key is not null;

-- 2) Every mention of an agent profile becomes one pending delivery.
--    Idempotent: the unique index above plus on conflict do nothing.
create or replace function public.agent_mention_delivery() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  target_kind text;
  msg         text;
  src_kind    text;
begin
  -- a mention must never break a write on the board: if anything here fails, the mention is
  -- saved and only the delivery is lost
  begin
    select kind into target_kind from public.profiles where id = new.target_id;
    if target_kind is distinct from 'agent' then return new; end if;

    -- the real columns are: id, project_id, source_kind, source_id, target_id, actor_id, href, created_at
    -- for both 'note' and 'reply' the source_id is the note id, so the text comes from the note
    -- (or from the newest reply when the mention was written in a reply)
    if new.source_kind = 'note' then
      select body into msg from public.notes where id = new.source_id;
      src_kind := 'note';
    elsif new.source_kind = 'reply' then
      select body into msg from public.note_replies
        where note_id = new.source_id order by created_at desc limit 1;
      if msg is null then select body into msg from public.notes where id = new.source_id; end if;
      src_kind := 'reply';
    elsif new.source_kind = 'task' then
      select payload->>'body' into msg from public.task_events
        where task_id = new.source_id and type = 'comment' order by created_at desc limit 1;
      src_kind := 'comment';
    else
      src_kind := new.source_kind;
    end if;

    insert into public.agent_deliveries
      (agent_id, channel, payload, state, source_kind, source_id, href, body, dedupe_key)
    values
      (new.target_id, 'poll',
       jsonb_build_object('event', 'mention', 'mention_id', new.id, 'source_kind', src_kind,
                          'source_id', new.source_id,
                          'href', coalesce(new.href, '#/p/' || (select slug from public.projects where id = new.project_id)),
                          'body', coalesce(msg, ''), 'from', new.actor_id),
       'pending', src_kind, new.source_id,
       coalesce(new.href, '#/p/' || (select slug from public.projects where id = new.project_id)),
       coalesce(msg, ''), 'mention:' || new.id)
    -- plain `on conflict do nothing`: the unique index is partial (where dedupe_key is not null),
    -- and Postgres cannot infer a partial index from a bare column list here. Naming the columns
    -- made every mention raise, and the guard below swallowed it, so no delivery was ever written.
    on conflict do nothing;
  exception when others then
    return new;
  end;

  return new;
end $$;

drop trigger if exists agent_mention_delivery on public.mentions;
create trigger agent_mention_delivery
  after insert on public.mentions
  for each row execute function public.agent_mention_delivery();

-- 3) Verify: mention an agent, then read the delivery that appears
--    select id, agent_id, channel, state, source_kind, href, left(body, 60) from public.agent_deliveries
--    where source_kind is not null order by id desc limit 5;
