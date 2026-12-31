-- Kasto: numbers typed on an Arabic keyboard
-- Run in the Supabase SQL editor, in this order. Steps 1-3 change nothing; step 4 is the only
-- statement that rewrites stored data.

-- 1) The normalizer. One function, used by both the cleanup and the trigger, so the two can
--    never drift apart.
--      * Arabic-Indic ٠-٩ and Persian ۰-۹ digits become 0-9
--      * the Arabic decimal separator ٫ becomes a real dot FIRST, before any separator is
--        stripped (otherwise ١٢٣٤٫٥ turns into 12345)
--      * thousands separators (comma, ٬) and spaces are removed
--      * anything that is not a digit, a dot or a minus is dropped: ١٢ك -> 12
create or replace function public.kasto_num(txt text) returns text
language sql immutable as $$
  select btrim(
    regexp_replace(
      regexp_replace(
        translate(coalesce(txt, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫', '01234567890123456789.'),
        '[,٬\s]', '', 'g'),
      '[^0-9.-]', '', 'g')
  );
$$;

-- 2) TEST the normalizer. Expected, in order: 1234.5 / 12 / 1234.5 / 500 / -12.25
select public.kasto_num('١٢٣٤٫٥') as decimal_kept,
       public.kasto_num('١٢ك')     as letters_dropped,
       public.kasto_num('1,234.5') as thousands_dropped,
       public.kasto_num('٥٠٠')     as plain_digits,
       public.kasto_num('-١٢٫٢٥')  as negative_decimal;

-- 3) PREVIEW — what step 4 will touch. Nothing changes here.
select id, project_id, key, num, public.kasto_num(num) as num_after, title
from public.items
where num is distinct from public.kasto_num(num)
order by key;

-- 4) CLEANUP — rewrite only the rows whose number is not already plain digits.
update public.items
set num = public.kasto_num(num)
where num is distinct from public.kasto_num(num);

-- 5) GUARD — every future write of items.num goes through the same normalizer, so a value
--    typed on an Arabic keyboard cannot come back whichever client writes it.
create or replace function public.items_num_clean() returns trigger
language plpgsql as $$
begin
  if new.num is not null then
    new.num := nullif(public.kasto_num(new.num), '');
  end if;
  return new;
end $$;

drop trigger if exists items_num_clean on public.items;
create trigger items_num_clean
  before insert or update of num on public.items
  for each row execute function public.items_num_clean();

-- 6) OPTIONAL — only if you also want the share link to survive a bad number in any table.
--    This replaces public_project, so read the current body first:
--      select prosrc from pg_proc where proname = 'public_project';
--    Then uncomment and run:
--
-- create or replace function public.public_project(p_token text)
-- returns jsonb language sql security definer set search_path = public as $$
--   select jsonb_build_object(
--     'project', to_jsonb(p),
--     'items', coalesce((
--       select jsonb_agg(to_jsonb(i) order by
--         nullif(public.kasto_num(i.num), '')::numeric nulls last, i.key)
--       from public.items i where i.project_id = p.id), '[]'::jsonb))
--   from public.projects p where p.share_token = p_token and p.share_on = true;
-- $$;
