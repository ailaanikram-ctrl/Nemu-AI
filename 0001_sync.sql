-- Nemu sync tables. Row Level Security makes cross-user access impossible even if the function has a bug.
create table if not exists public.sync_entities(
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null, entity_id uuid not null,
  version int not null, deleted boolean not null default false, record jsonb, seq bigint not null,
  primary key (user_id, entity_type, entity_id));
create index if not exists sync_entities_cursor on public.sync_entities(user_id, seq);
create table if not exists public.sync_ops(
  user_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null, result jsonb not null, created_at timestamptz not null default now(),
  primary key (user_id, operation_id));
create table if not exists public.sync_counters(user_id uuid primary key references auth.users(id) on delete cascade, seq bigint not null default 0);
alter table public.sync_entities enable row level security; alter table public.sync_ops enable row level security; alter table public.sync_counters enable row level security;
create policy own_entities on public.sync_entities for select using (user_id = auth.uid());   -- clients may READ their own rows; writes go through the function only
create policy own_ops on public.sync_ops for select using (user_id = auth.uid());
-- Monotonic per-user cursor. Atomic: one statement.
create or replace function public.next_sync_seq(uid uuid) returns bigint language sql security definer set search_path = public as $$
  insert into public.sync_counters(user_id, seq) values (uid, 1) on conflict (user_id) do update set seq = public.sync_counters.seq + 1 returning seq $$;
revoke all on function public.next_sync_seq(uuid) from public, anon, authenticated;
