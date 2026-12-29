-- Homevy Control: notifications for Tasks. Run this once in Supabase (SQL Editor → New query → paste → Run),
-- after setup.sql and setup-team.sql.

-- 1. Which phones and computers want notifications (one row per device).
create table if not exists public.pc_push (
  endpoint   text        primary key,
  owner      uuid        not null references auth.users(id) on delete cascade,
  email      text        not null check (email = lower(email)),
  sub        jsonb       not null,
  created_at timestamptz not null default now()
);
alter table public.pc_push enable row level security;

drop policy if exists "own devices" on public.pc_push;
create policy "own devices" on public.pc_push
  for all to authenticated
  using (email = lower((select auth.jwt() ->> 'email')))
  with check (email = lower((select auth.jwt() ->> 'email')) and public.pc_can(owner, false));

-- 2. The notification keys. Made by the pc-push function the first time; no one can read them from the app.
create table if not exists public.pc_push_keys (
  id   int  primary key check (id = 1),
  pub  text not null,
  priv text not null
);
alter table public.pc_push_keys enable row level security;
-- (No policies on purpose: only the pc-push function, which runs inside Supabase, can use this table.)
