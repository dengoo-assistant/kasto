-- Kasto review system — v3 schema (Supabase / Postgres)
-- Hadouta is one row in projects, not the system itself.

create extension if not exists pgcrypto;

create type account_kind   as enum ('human','agent');
create type member_role    as enum ('owner','admin','reviewer','viewer');
create type task_status    as enum ('open','in_progress','blocked','review','done','canceled');
create type channel_kind   as enum ('webhook','mqtt','email','poll');
create type delivery_state as enum ('pending','sent','acked','failed','skipped');
create type invite_kind    as enum ('human','agent');

-- ------------------------------------------------------------------ identity
create table profiles (
  id           uuid primary key default gen_random_uuid(),
  kind         account_kind not null default 'human',
  user_id      uuid unique references auth.users(id) on delete cascade,
  email        text unique,
  handle       text not null unique,
  display_name text not null,
  avatar_hue   int  default 0,
  is_agent     boolean generated always as (kind = 'agent') stored,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz,
  constraint profile_identity check (
    (kind = 'human' and user_id is not null) or (kind = 'agent' and user_id is null))
);

create table projects (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique,
  name       text not null,
  brief      text,
  color      text default '#7A2E3B',
  icon       text,
  archived_at timestamptz,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

create table project_members (
  project_id uuid not null references projects(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  role       member_role not null default 'reviewer',
  joined_at  timestamptz not null default now(),
  primary key (project_id, profile_id)
);

-- ------------------------------------------------------------------ review items
create table items (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  key         text not null,              -- v2 key, e.g. 'site-1' — keeps old links working
  num         text,                       -- arabic numeral label from v2
  area        text not null,              -- site | dash
  kind        text not null,              -- بج | سيكيورتي | ملاحظة | اقتراح
  sev         text,
  deliver     boolean not null default false,
  status      text not null default 'جديد',
  title       text not null,
  screen      text,
  did         text,
  expect      text,
  actual      text,
  img         text,
  cap         text,
  extra       text,
  ev          jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (project_id, key)
);
create index on items (project_id, status);

create table item_events (
  id         bigserial primary key,
  item_id    uuid not null references items(id) on delete cascade,
  actor_id   uuid references profiles(id),
  type       text not null,               -- status | edit | note | assign
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on item_events (item_id, created_at desc);

-- ------------------------------------------------------------------ notes
create table notes (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  item_id    uuid references items(id) on delete set null,
  page       text,                        -- route the note was pinned on
  x          numeric,                     -- page coordinates, same model as v2
  y          numeric,
  anchor     jsonb,                       -- optional selector/path for a stable re-anchor
  body       text not null,
  author_id  uuid not null references profiles(id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index on notes (project_id, created_at desc);

create table note_replies (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid not null references notes(id) on delete cascade,
  author_id  uuid not null references profiles(id),
  body       text not null,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ tasks
create table tasks (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  item_id     uuid references items(id) on delete set null,
  title       text not null,
  body        text,
  status      task_status not null default 'open',
  priority    int not null default 2,      -- 1 high, 2 normal, 3 low
  assignee_id uuid references profiles(id),  -- human OR agent, no schema change
  created_by  uuid references profiles(id),
  due_at      timestamptz,
  done_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on tasks (project_id, status);
create index on tasks (assignee_id, status);

create table task_events (
  id         bigserial primary key,
  task_id    uuid not null references tasks(id) on delete cascade,
  actor_id   uuid references profiles(id),
  type       text not null,               -- created | assigned | notified | acked | status | comment
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on task_events (task_id, created_at desc);

-- ------------------------------------------------------------------ agents
create table agent_channels (
  id           uuid primary key default gen_random_uuid(),
  agent_id     uuid not null references profiles(id) on delete cascade,
  kind         channel_kind not null,
  target       jsonb not null,            -- {url} | {topic} | {address}
  secret       text,                      -- HMAC secret for webhook/mqtt
  verified_at  timestamptz,
  last_ok_at   timestamptz,
  fail_count   int not null default 0,
  created_at   timestamptz not null default now(),
  unique (agent_id, kind, target)
);

create table agent_keys (
  id           uuid primary key default gen_random_uuid(),
  agent_id     uuid not null references profiles(id) on delete cascade,
  prefix       text not null,             -- dgo_live_abc1 — shown in the UI
  key_hash     text not null,             -- sha256 of the full key
  scopes       text[] not null default '{read,comment,status}',
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

-- the notification outbox: one row per channel attempt
create table agent_deliveries (
  id              bigserial primary key,
  task_id         uuid not null references tasks(id) on delete cascade,
  agent_id        uuid not null references profiles(id) on delete cascade,
  channel_id      uuid references agent_channels(id) on delete set null,
  channel         channel_kind not null,
  payload         jsonb not null,
  state           delivery_state not null default 'pending',
  attempts        int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error      text,
  sent_at         timestamptz,
  acked_at        timestamptz,
  created_at      timestamptz not null default now()
);
create index on agent_deliveries (state, next_attempt_at);
create index on agent_deliveries (agent_id, created_at desc);

-- ------------------------------------------------------------------ invites
create table invites (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid references projects(id) on delete cascade,   -- null = workspace-wide
  kind        invite_kind not null default 'human',
  role        member_role not null default 'reviewer',
  token_hash  text not null unique,
  label       text,
  max_uses    int not null default 1,
  used_count  int not null default 0,
  expires_at  timestamptz not null default now() + interval '7 days',
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now()
);

-- ------------------------------------------------------------------ RLS helpers
create or replace function auth_profile() returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles where user_id = auth.uid();
$$;

create or replace function is_member(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from project_members m
    where m.project_id = p and m.profile_id = auth_profile()
  );
$$;

create or replace function can_write(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from project_members m
    where m.project_id = p and m.profile_id = auth_profile()
      and m.role in ('owner','admin','reviewer')
  );
$$;

create or replace function can_admin(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from project_members m
    where m.project_id = p and m.profile_id = auth_profile()
      and m.role in ('owner','admin')
  );
$$;

-- ------------------------------------------------------------------ RLS policies
alter table profiles        enable row level security;
alter table projects        enable row level security;
alter table project_members enable row level security;
alter table items           enable row level security;
alter table item_events     enable row level security;
alter table notes           enable row level security;
alter table note_replies    enable row level security;
alter table tasks           enable row level security;
alter table task_events     enable row level security;
alter table agent_channels  enable row level security;
alter table agent_keys      enable row level security;
alter table agent_deliveries enable row level security;
alter table invites         enable row level security;

create policy profiles_read on profiles for select using (true);
create policy profiles_self on profiles for update using (user_id = auth.uid());

create policy projects_read on projects for select using (is_member(id));
create policy projects_admin on projects for all using (can_admin(id)) with check (can_admin(id));

create policy members_read on project_members for select using (is_member(project_id));
create policy members_admin on project_members for all using (can_admin(project_id)) with check (can_admin(project_id));

create policy items_read on items for select using (is_member(project_id));
create policy items_write on items for all using (can_write(project_id)) with check (can_write(project_id));

create policy item_events_read on item_events for select
  using (exists (select 1 from items i where i.id = item_id and is_member(i.project_id)));

create policy notes_read on notes for select using (is_member(project_id));
create policy notes_write on notes for all using (can_write(project_id)) with check (can_write(project_id));
create policy replies_read on note_replies for select
  using (exists (select 1 from notes n where n.id = note_id and is_member(n.project_id)));
create policy replies_write on note_replies for all using (
  exists (select 1 from notes n where n.id = note_id and can_write(n.project_id))
) with check (
  exists (select 1 from notes n where n.id = note_id and can_write(n.project_id))
);

create policy tasks_read on tasks for select using (is_member(project_id));
create policy tasks_write on tasks for all using (can_write(project_id)) with check (can_write(project_id));
create policy task_events_read on task_events for select
  using (exists (select 1 from tasks t where t.id = task_id and is_member(t.project_id)));

-- agents, keys and deliveries are managed by edge functions (service role) only
create policy channels_admin on agent_channels for all using (false) with check (false);
create policy keys_admin     on agent_keys     for all using (false) with check (false);
create policy deliveries_admin on agent_deliveries for all using (false) with check (false);
create policy invites_admin  on invites for all using (can_admin(project_id)) with check (can_admin(project_id));
