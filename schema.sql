-- Nemu 3 database. Run once in Supabase > SQL Editor.
create table if not exists public.tasks(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) <= 120),
  brief text check (char_length(brief) <= 240),
  link text,
  due timestamptz,
  due_has_time boolean not null default false,
  small boolean not null default false,
  done boolean not null default false,
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists tasks_user_updated on public.tasks(user_id, updated_at);

create table if not exists public.wellbeing_days(
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  water int not null default 0,
  meals text[] not null default '{}',
  move_minutes int not null default 0,
  primary key (user_id, day)
);

alter table public.tasks enable row level security;
alter table public.wellbeing_days enable row level security;
create policy own_tasks on public.tasks for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_wellbeing on public.wellbeing_days for all using (user_id = auth.uid()) with check (user_id = auth.uid());
