-- Homevy Control: Petty cash section. Run this once in Supabase (SQL Editor → New query → paste → Run),
-- after setup.sql and setup-team.sql. It is safe to run again.
-- Petty cash data lives in its own table. The database itself only lets the owner, and people
-- the owner gave petty cash access to, read or change it. Everyone starts with no access.

-- 1. Petty cash access per team member: 'none' (default), 'view' or 'edit'.
alter table public.pc_members add column if not exists pc text not null default 'none';
do $$ begin
  alter table public.pc_members add constraint pc_members_pc_check check (pc in ('none','view','edit'));
exception when duplicate_object then null; end $$;

-- 2. The petty cash table: entries (ent), closed weeks (wk), settings and activity (set).
create table if not exists public.pc_petty (
  owner      uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  coll       text        not null check (coll in ('ent','wk','set')),
  id         text        not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (owner, coll, id)
);
alter table public.pc_petty enable row level security;

-- 3. May the signed-in person read (need_edit = false) or change (need_edit = true) this owner's petty cash?
create or replace function public.pc_can_pc(o uuid, need_edit boolean)
returns boolean language sql stable set search_path = public as $$
  select o = auth.uid() or exists (
    select 1 from public.pc_members m
    where m.owner = o
      and m.email = lower(auth.jwt() ->> 'email')
      and (m.pc = 'edit' or (not need_edit and m.pc = 'view')))
$$;

drop policy if exists "pc read" on public.pc_petty;
drop policy if exists "pc add" on public.pc_petty;
drop policy if exists "pc change" on public.pc_petty;
drop policy if exists "pc delete" on public.pc_petty;
create policy "pc read" on public.pc_petty
  for select to authenticated using (public.pc_can_pc(owner, false));
create policy "pc add" on public.pc_petty
  for insert to authenticated with check (public.pc_can_pc(owner, true));
create policy "pc change" on public.pc_petty
  for update to authenticated using (public.pc_can_pc(owner, true)) with check (public.pc_can_pc(owner, true));
create policy "pc delete" on public.pc_petty
  for delete to authenticated using (public.pc_can_pc(owner, true));

-- 4. Live updates between devices.
do $$ begin
  alter publication supabase_realtime add table public.pc_petty;
exception when duplicate_object then null; end $$;
