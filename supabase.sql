-- Jalankan sekali dalam Supabase SQL Editor (selamat dijalankan semula)
create table if not exists nemu_snapshots (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

-- Satu baris per pengguna (diperlukan untuk upsert on_conflict=user_id)
create unique index if not exists nemu_snapshots_user_idx on nemu_snapshots(user_id);

-- RLS: pengguna hanya nampak dan ubah data sendiri
alter table nemu_snapshots enable row level security;

drop policy if exists "own_read"   on nemu_snapshots;
drop policy if exists "own_write"  on nemu_snapshots;
drop policy if exists "own_update" on nemu_snapshots;
drop policy if exists "own_del"    on nemu_snapshots;

create policy "own_read"   on nemu_snapshots for select using (auth.uid() = user_id);
create policy "own_write"  on nemu_snapshots for insert with check (auth.uid() = user_id);
create policy "own_update" on nemu_snapshots for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own_del"    on nemu_snapshots for delete using (auth.uid() = user_id);
