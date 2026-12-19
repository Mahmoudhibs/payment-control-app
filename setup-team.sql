-- Payment Control: team access. Run this once in Supabase (SQL Editor → New query → paste → Run),
-- after setup.sql. It lets the owner of the data invite other people by email,
-- each as "view" (read only) or "edit" (can add and change entries).

-- 1. Who is invited to whose data.
create table if not exists public.pc_members (
  owner       uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  owner_email text        not null default '',
  email       text        not null check (email = lower(email) and email like '%_@_%'),
  role        text        not null check (role in ('view','edit')),
  created_at  timestamptz not null default now(),
  primary key (owner, email)
);
alter table public.pc_members enable row level security;

drop policy if exists "owner manages members" on public.pc_members;
create policy "owner manages members" on public.pc_members
  for all to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()));

drop policy if exists "member sees own invites" on public.pc_members;
create policy "member sees own invites" on public.pc_members
  for select to authenticated
  using (email = lower((select auth.jwt() ->> 'email')));

-- 2. May the signed-in person read (need_edit = false) or change (need_edit = true) this owner's data?
create or replace function public.pc_can(o uuid, need_edit boolean)
returns boolean language sql stable set search_path = public as $$
  select o = auth.uid() or exists (
    select 1 from public.pc_members m
    where m.owner = o
      and m.email = lower(auth.jwt() ->> 'email')
      and (not need_edit or m.role = 'edit'))
$$;

-- 3. Replace the "own rows only" rule on the data with owner-or-invited rules.
drop policy if exists "own rows" on public.pc_docs;
drop policy if exists "read own or shared" on public.pc_docs;
drop policy if exists "add if allowed" on public.pc_docs;
drop policy if exists "change if allowed" on public.pc_docs;
drop policy if exists "delete if allowed" on public.pc_docs;

create policy "read own or shared" on public.pc_docs
  for select to authenticated using (public.pc_can(owner, false));
create policy "add if allowed" on public.pc_docs
  for insert to authenticated with check (public.pc_can(owner, true));
create policy "change if allowed" on public.pc_docs
  for update to authenticated using (public.pc_can(owner, true)) with check (public.pc_can(owner, true));
create policy "delete if allowed" on public.pc_docs
  for delete to authenticated using (public.pc_can(owner, true));
