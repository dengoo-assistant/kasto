-- Kasto: deleting a comment (task_events) has to actually delete
-- Run in the Supabase SQL editor. Nothing here touches data; it only adds permissions.

-- 0) PREVIEW - who wrote the comments that are there now, and is RLS on?
select c.relname, c.relrowsecurity
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'task_events';

select id, task_id, actor_id, type, created_at, left(payload->>'body', 60) as body
from public.task_events
where type = 'comment'
order by created_at desc
limit 20;

-- 1) The author of a comment can delete it.
drop policy if exists "kasto comment author deletes" on public.task_events;
create policy "kasto comment author deletes" on public.task_events
  for delete to authenticated
  using (actor_id = auth.uid());

-- 2) The owner of the project can delete any comment on it.
drop policy if exists "kasto project owner deletes comments" on public.task_events;
create policy "kasto project owner deletes comments" on public.task_events
  for delete to authenticated
  using (exists (
    select 1
    from public.tasks t
    join public.project_members m on m.project_id = t.project_id
    where t.id = task_events.task_id
      and m.profile_id = auth.uid()
      and m.role = 'owner'
  ));

-- 3) VERIFY the policies exist
select polname, cmd
from pg_policy p join pg_class c on c.oid = p.polrelid
where c.relname = 'task_events';

-- 4) VERIFY a delete really removes the row (run after the client cleanup; expected: 0)
--    select count(*) from public.task_events
--    where type = 'comment' and created_at >= '2026-12-31T19:20:00Z';
