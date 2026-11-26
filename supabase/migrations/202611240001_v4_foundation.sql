create extension if not exists pgcrypto;

do $$ begin
  create type app_role as enum ('admin', 'pj', 'siswa', 'juri');
exception
  when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  role app_role not null default 'siswa'
    constraint profiles_role_allowed check (role::text in ('admin', 'pj', 'siswa', 'juri')),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  join_code text,
  created_at timestamptz not null default now()
);

create table if not exists public.class_members (
  class_id uuid not null references public.classes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role app_role not null default 'siswa',
  joined_at timestamptz not null default now(),
  primary key (class_id, user_id)
);

create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (char_length(code) between 1 and 80),
  description text not null
);

create table if not exists public.role_permissions (
  role app_role not null,
  permission_code text not null references public.permissions(code) on delete cascade,
  primary key (role, permission_code)
);

create table if not exists public.app_settings (
  key text primary key check (char_length(key) between 1 and 100),
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  message text not null check (char_length(message) between 1 and 500),
  type text not null default 'system',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  action text not null check (char_length(action) between 1 and 100),
  object_type text not null check (char_length(object_type) between 1 and 100),
  object_id text,
  changes jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_class_members_user on public.class_members(user_id);
create index if not exists idx_notifications_user_created on public.notifications(user_id, created_at desc);
create index if not exists idx_audit_logs_created on public.audit_logs(created_at desc);

create or replace function public.current_profile()
returns public.profiles
language sql
stable
security definer
set search_path = public
as $$ select p.* from public.profiles p where p.id = auth.uid() $$;

create or replace function public.has_role(required_role app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select coalesce(
  (select role = required_role and status = 'active'
   from public.profiles where id = auth.uid()),
  false
) $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce((select role = 'admin' and status = 'active' from public.profiles where id = auth.uid()), false) $$;

create or replace function public.is_class_member(required_class uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select coalesce(exists (
  select 1 from public.class_members cm
  join public.profiles p on p.id = cm.user_id
  where cm.class_id = required_class
    and cm.user_id = auth.uid()
    and p.status = 'active'
), false) $$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles(id, display_name, role, status)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', 'Pengguna Baru'), 'siswa', 'pending')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.class_members enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.app_settings enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

create policy "profiles owner or admin read"
on public.profiles for select
using (id = auth.uid() or public.is_admin());

create policy "profiles owner updates display name"
on public.profiles for update
using (id = auth.uid())
with check (id = auth.uid());

create policy "classes active members read"
on public.classes for select
using (public.is_admin() or exists (
  select 1 from public.class_members cm
  where cm.class_id = classes.id and cm.user_id = auth.uid()
));

create policy "class member read"
on public.class_members for select
using (public.is_admin() or user_id = auth.uid());

create policy "active admin manages app settings"
on public.app_settings for all
using (public.is_admin())
with check (public.is_admin());

create policy "user reads own notifications"
on public.notifications for select
using (user_id = auth.uid());

create policy "admin reads audit"
on public.audit_logs for select
using (public.is_admin());

create policy "append audit from active user"
on public.audit_logs for insert
with check (auth.uid() is not null);

create or replace function public.guard_profile_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role or new.status is distinct from old.status then
    if not public.is_admin() then
      raise exception 'role dan status hanya dapat diubah oleh admin aktif';
    end if;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists guard_profile_changes on public.profiles;
create trigger guard_profile_changes
before update on public.profiles
for each row execute function public.guard_profile_changes();

insert into public.permissions(code, description) values
  ('class.manage', 'Mengelola data kelas'),
  ('piket.manage', 'Mengelola E-Piket'),
  ('piket.approve', 'Menyetujui atau menolak tugas piket'),
  ('finance.manage', 'Mengelola keuangan kelas'),
  ('device.manage', 'Mengelola perangkat dan kalibrasi'),
  ('inventory.manage', 'Mengelola inventaris'),
  ('content.publish', 'Menerbitkan pengumuman')
on conflict(code) do nothing;

insert into public.role_permissions(role, permission_code) values
  ('admin', 'class.manage'),
  ('admin', 'piket.manage'),
  ('admin', 'piket.approve'),
  ('admin', 'finance.manage'),
  ('admin', 'device.manage'),
  ('admin', 'inventory.manage'),
  ('admin', 'content.publish'),
  ('pj', 'piket.manage'),
  ('pj', 'piket.approve'),
  ('pj', 'device.manage'),
  ('pj', 'content.publish')
on conflict do nothing;
