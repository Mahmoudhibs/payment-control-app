-- Homevy Control: HR section. Run this once in Supabase (SQL Editor → New query → paste → Run),
-- after setup.sql and setup-team.sql. It is safe to run again.
-- HR data (employees, payroll, leave, advances) lives in its own table. The database itself
-- only lets the owner, and people the owner gave HR access to, read or change it.

-- 1. HR access per team member: 'none' (default), 'view' or 'edit'.
alter table public.pc_members add column if not exists hr text not null default 'none';
do $$ begin
  alter table public.pc_members add constraint pc_members_hr_check check (hr in ('none','view','edit'));
exception when duplicate_object then null; end $$;

-- 2. The HR table.
create table if not exists public.pc_hr (
  owner      uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  coll       text        not null check (coll in ('emp','pay','leave','adv','set')),
  id         text        not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (owner, coll, id)
);
alter table public.pc_hr enable row level security;

-- 3. May the signed-in person read (need_edit = false) or change (need_edit = true) this owner's HR data?
create or replace function public.pc_can_hr(o uuid, need_edit boolean)
returns boolean language sql stable set search_path = public as $$
  select o = auth.uid() or exists (
    select 1 from public.pc_members m
    where m.owner = o
      and m.email = lower(auth.jwt() ->> 'email')
      and (m.hr = 'edit' or (not need_edit and m.hr = 'view')))
$$;

drop policy if exists "hr read" on public.pc_hr;
drop policy if exists "hr add" on public.pc_hr;
drop policy if exists "hr change" on public.pc_hr;
drop policy if exists "hr delete" on public.pc_hr;
create policy "hr read" on public.pc_hr
  for select to authenticated using (public.pc_can_hr(owner, false));
create policy "hr add" on public.pc_hr
  for insert to authenticated with check (public.pc_can_hr(owner, true));
create policy "hr change" on public.pc_hr
  for update to authenticated using (public.pc_can_hr(owner, true)) with check (public.pc_can_hr(owner, true));
create policy "hr delete" on public.pc_hr
  for delete to authenticated using (public.pc_can_hr(owner, true));

-- 4. Live updates between devices.
do $$ begin
  alter publication supabase_realtime add table public.pc_hr;
exception when duplicate_object then null; end $$;
