-- Payment Control: run this once in your Supabase project (SQL Editor → New query → paste → Run).
-- One table holds payees, clients, entries and settings. Row Level Security
-- lets each signed-in person read and change only their own rows.

create table if not exists public.pc_docs (
  owner      uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  coll       text        not null check (coll in ('payees','clients','moves','settings')),
  id         text        not null check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (owner, coll, id)
);

alter table public.pc_docs enable row level security;

drop policy if exists "own rows" on public.pc_docs;
create policy "own rows" on public.pc_docs
  for all to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()));

-- Live updates between your phone and computer.
do $$ begin
  alter publication supabase_realtime add table public.pc_docs;
exception when duplicate_object then null; end $$;
