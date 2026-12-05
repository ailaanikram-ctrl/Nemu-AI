-- Nemu Teams: DRAFT, not run in the offline build environment. Tenant isolation is enforced by Row Level Security,
-- not only by application code. Team tables hold NO wellbeing, recovery or personal planning data.
create table if not exists public.workspaces(id uuid primary key, name text not null, owner_id uuid not null references auth.users(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz);
create table if not exists public.memberships(id uuid primary key, workspace_id uuid not null references public.workspaces(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','project_manager','contributor','viewer','guest')),
  availability text check (availability in ('available','limited_availability','unavailable')), availability_updated_at timestamptz,   -- an approved STATE; there is deliberately no reason column
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), removed_at timestamptz, unique (workspace_id, user_id));
create table if not exists public.projects(id uuid primary key, workspace_id uuid not null references public.workspaces(id) on delete cascade, title text not null, outcome text not null default '',
  status text not null check (status in ('active','on_hold','completed','archived')), owner_id uuid not null references auth.users(id), privacy_policy text not null check (privacy_policy in ('members','managers_only')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.shared_commitments(id uuid primary key, project_id uuid not null references public.projects(id) on delete cascade, workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null, assignee_id uuid references auth.users(id), status text not null check (status in ('open','completed','archived')), deadline_date date, deadline_at timestamptz,
  deadline_has_explicit_time boolean not null default false, dependency_ids uuid[] not null default '{}',
  shared_progress text not null check (shared_progress in ('not_accepted','accepted','in_progress','at_risk','completed')), version int not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (deadline_has_explicit_time = (deadline_at is not null)));
create table if not exists public.audit_events(id uuid primary key, workspace_id uuid references public.workspaces(id) on delete cascade, actor_id uuid not null, action text not null, entity_type text not null, entity_id uuid not null,
  before_snapshot jsonb, after_snapshot jsonb, source text not null, approval_id uuid, result text not null check (result in ('success','denied','failed')), created_at timestamptz not null default now());

create or replace function public.member_role(ws uuid) returns text language sql stable security definer set search_path = public as
$$ select role from public.memberships where workspace_id = ws and user_id = auth.uid() and removed_at is null $$;
alter table public.workspaces enable row level security; alter table public.memberships enable row level security; alter table public.projects enable row level security;
alter table public.shared_commitments enable row level security; alter table public.audit_events enable row level security;
create policy ws_read on public.workspaces for select using (public.member_role(id) is not null);
create policy mem_read on public.memberships for select using (public.member_role(workspace_id) in ('owner','project_manager','contributor','viewer') or user_id = auth.uid());
create policy proj_read on public.projects for select using (public.member_role(workspace_id) is not null);
-- members read shared commitments; guests (and managers-only projects) only see what is assigned to them
create policy sc_read on public.shared_commitments for select using (
  public.member_role(workspace_id) in ('owner','project_manager')
  or (public.member_role(workspace_id) in ('contributor','viewer') and exists (select 1 from public.projects p where p.id = project_id and p.privacy_policy = 'members'))
  or assignee_id = auth.uid());
create policy audit_read on public.audit_events for select using (public.member_role(workspace_id) in ('owner','project_manager'));
-- No insert/update/delete policies for clients: every write goes through the team function, which checks permissions and writes the audit event in the same transaction.
-- audit_events has no update or delete path at all (append-only).
