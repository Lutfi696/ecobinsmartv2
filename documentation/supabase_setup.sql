-- ECOBINSMART standalone Supabase setup; safe to re-run without deleting application data.
-- Run in Supabase SQL Editor as the project owner. The browser only needs the publishable anon key.
-- Known project policies are replaced so policy definitions stay aligned with this script.
-- The seed class is X PPLG-3; edit the class seed and roster if deploying to a different class.

DO $policy_cleanup$
DECLARE
  policy_record record;
BEGIN
  FOR policy_record IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE (schemaname, tablename, policyname) IN (
      ('public', 'profiles', 'profiles owner or admin read'),
      ('public', 'profiles', 'profiles owner updates display name'),
      ('public', 'classes', 'classes active members read'),
      ('public', 'class_members', 'class member read'),
      ('public', 'app_settings', 'active admin manages app settings'),
      ('public', 'notifications', 'user reads own notifications'),
      ('public', 'audit_logs', 'admin reads audit'),
      ('public', 'audit_logs', 'append audit from active user'),
      ('public', 'roster_members', 'active class members read roster'),
      ('public', 'weekly_duty_schedule', 'active class members read schedule'),
      ('public', 'duty_substitutions', 'class members read substitutions'),
      ('public', 'piket_tasks', 'class members read piket tasks'),
      ('public', 'piket_task_claims', 'class members read task claims'),
      ('public', 'piket_submissions', 'task owner and approver read submissions'),
      ('public', 'piket_approvals', 'class members read approvals'),
      ('public', 'piket_debts', 'owner and class admin read debts'),
      ('public', 'profiles', 'active classmates read profile names'),
      ('public', 'piket_task_templates', 'class members read task templates'),
      ('storage', 'objects', 'piket owner uploads own evidence'),
      ('storage', 'objects', 'piket owner and pj read evidence'),
      ('storage', 'objects', 'piket owner deletes own unfinished evidence'),
      ('public', 'sensor_readings', 'public reads sensor telemetry'),
      ('public', 'profiles', 'profiles own admin or juri read'),
      ('public', 'profiles', 'profiles admin manage'),
      ('public', 'classes', 'classes member staff or juri read'),
      ('public', 'classes', 'classes admin manage'),
      ('public', 'class_members', 'class members own or staff read'),
      ('public', 'class_members', 'class members admin manage'),
      ('public', 'roster_members', 'roster own or class staff read'),
      ('public', 'roster_members', 'roster admin manage'),
      ('public', 'weekly_duty_schedule', 'schedule own or class staff read'),
      ('public', 'weekly_duty_schedule', 'schedule admin manage'),
      ('public', 'duty_substitutions', 'substitutions own or class staff read'),
      ('public', 'duty_substitutions', 'substitutions admin manage'),
      ('public', 'piket_tasks', 'piket task owner eligible or class staff read'),
      ('public', 'piket_tasks', 'piket tasks admin manage'),
      ('public', 'piket_task_claims', 'piket claim owner or class staff read'),
      ('public', 'piket_submissions', 'piket submission owner or class staff read'),
      ('public', 'piket_approvals', 'piket approvals owner or class staff read'),
      ('public', 'piket_debts', 'piket debt owner or class staff read'),
      ('public', 'piket_task_templates', 'piket template class read'),
      ('public', 'piket_task_templates', 'piket templates admin manage'),
      ('public', 'piket_checklist_templates', 'piket checklist class read'),
      ('public', 'piket_checklist_templates', 'piket checklist admin manage'),
      ('public', 'audit_logs', 'admin and juri read audit'),
      ('public', 'notifications', 'notification owner admin or juri read'),
      ('public', 'notifications', 'notifications admin manage'),
      ('public', 'app_settings', 'app settings juri read'),
      ('storage', 'objects', 'piket owner class staff or juri read evidence'),
      ('storage', 'objects', 'piket admin deletes evidence')
    )
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', policy_record.policyname, policy_record.schemaname, policy_record.tablename);
  END LOOP;
END
$policy_cleanup$;

-- Supabase Storage owns this table and enables RLS; define policies below without altering it.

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

do $$ begin
  create type public.piket_task_status as enum (
    'AVAILABLE',
    'CLAIMED',
    'IN_PROGRESS',
    'WAITING_APPROVAL',
    'REVISION_REQUIRED',
    'APPROVED',
    'OVERDUE'
  );
exception when duplicate_object then null;
end $$;

create table if not exists public.roster_members (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique(class_id, display_name),
  unique(class_id, id)
);

alter table public.profiles
  add column if not exists roster_member_id uuid unique
  references public.roster_members(id) on delete restrict;

create table if not exists public.weekly_duty_schedule (
  class_id uuid not null references public.classes(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 5),
  roster_member_id uuid not null references public.roster_members(id) on delete restrict,
  primary key (class_id, weekday, roster_member_id)
);

create table if not exists public.duty_substitutions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  duty_date date not null,
  original_roster_id uuid not null references public.roster_members(id),
  substitute_roster_id uuid not null references public.roster_members(id),
  requested_by uuid not null references public.profiles(id),
  reason text not null check (char_length(reason) between 1 and 300),
  status text not null default 'PENDING'
    check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (original_roster_id <> substitute_roster_id)
);

create table if not exists public.piket_tasks (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  duty_date date not null,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  status public.piket_task_status not null default 'AVAILABLE',
  created_by uuid not null references public.profiles(id),
  claimed_by uuid references public.profiles(id),
  claimed_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(class_id, duty_date, title),
  check ((claimed_by is null) = (claimed_at is null))
);

create table if not exists public.piket_task_claims (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references public.piket_tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  claimed_at timestamptz not null default now()
);

create table if not exists public.piket_submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.piket_tasks(id) on delete cascade,
  submitted_by uuid not null references public.profiles(id),
  revision integer not null default 1 check (revision between 1 and 20),
  before_photo_path text not null check (char_length(before_photo_path) <= 500),
  after_photo_path text not null check (char_length(after_photo_path) <= 500),
  submitted_at timestamptz not null default now(),
  unique(task_id, revision)
);

create table if not exists public.piket_approvals (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.piket_tasks(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id),
  decision text not null check (decision in ('APPROVED', 'REVISION_REQUIRED')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create table if not exists public.piket_debts (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references public.piket_tasks(id) on delete cascade,
  responsible_user_id uuid not null references public.profiles(id),
  original_date date not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'SETTLED')),
  settled_by uuid references public.profiles(id),
  settled_at timestamptz,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  check ((status = 'SETTLED') = (settled_at is not null))
);

create index if not exists idx_piket_tasks_class_date
  on public.piket_tasks(class_id, duty_date, status);
create index if not exists idx_piket_tasks_claimed
  on public.piket_tasks(claimed_by, duty_date);
create index if not exists idx_piket_submissions_task_date
  on public.piket_submissions(task_id, submitted_at desc);
create index if not exists idx_piket_debts_responsible
  on public.piket_debts(responsible_user_id, status);

alter table public.roster_members enable row level security;
alter table public.weekly_duty_schedule enable row level security;
alter table public.duty_substitutions enable row level security;
alter table public.piket_tasks enable row level security;
alter table public.piket_task_claims enable row level security;
alter table public.piket_submissions enable row level security;
alter table public.piket_approvals enable row level security;
alter table public.piket_debts enable row level security;

create policy "active class members read roster"
on public.roster_members for select
using (public.is_admin() or exists (
  select 1 from public.class_members cm
  where cm.class_id = roster_members.class_id
    and cm.user_id = auth.uid()
));

create policy "active class members read schedule"
on public.weekly_duty_schedule for select
using (public.is_admin() or exists (
  select 1 from public.class_members cm
  where cm.class_id = weekly_duty_schedule.class_id
    and cm.user_id = auth.uid()
));

create policy "class members read substitutions"
on public.duty_substitutions for select
using (public.is_admin() or requested_by = auth.uid() or exists (
  select 1 from public.class_members cm
  where cm.class_id = duty_substitutions.class_id
    and cm.user_id = auth.uid()
));

create policy "class members read piket tasks"
on public.piket_tasks for select
using (public.is_admin() or exists (
  select 1 from public.class_members cm
  join public.profiles p on p.id = cm.user_id
  where cm.class_id = piket_tasks.class_id
    and cm.user_id = auth.uid()
    and p.status = 'active'
));

create policy "class members read task claims"
on public.piket_task_claims for select
using (public.is_admin() or user_id = auth.uid() or exists (
  select 1 from public.piket_tasks t
  join public.class_members cm on cm.class_id = t.class_id
  where t.id = piket_task_claims.task_id and cm.user_id = auth.uid()
));

create policy "task owner and approver read submissions"
on public.piket_submissions for select
using (
  public.is_admin()
  or public.has_role('pj')
  or submitted_by = auth.uid()
  or exists (
    select 1 from public.piket_tasks t
    where t.id = piket_submissions.task_id
      and t.claimed_by = auth.uid()
  )
);

create policy "class members read approvals"
on public.piket_approvals for select
using (public.is_admin() or reviewer_id = auth.uid() or exists (
  select 1 from public.piket_tasks t
  join public.class_members cm on cm.class_id = t.class_id
  where t.id = piket_approvals.task_id and cm.user_id = auth.uid()
));

create policy "owner and class admin read debts"
on public.piket_debts for select
using (public.is_admin() or responsible_user_id = auth.uid() or exists (
  select 1 from public.piket_tasks t
  join public.class_members cm on cm.class_id = t.class_id
  where t.id = piket_debts.task_id and cm.user_id = auth.uid()
));

revoke insert, update, delete on public.piket_tasks from anon, authenticated;
revoke insert, update, delete on public.piket_task_claims from anon, authenticated;
revoke insert, update, delete on public.piket_submissions from anon, authenticated;
revoke insert, update, delete on public.piket_approvals from anon, authenticated;
revoke insert, update, delete on public.piket_debts from anon, authenticated;
revoke insert, update, delete on public.roster_members from anon, authenticated;
revoke insert, update, delete on public.weekly_duty_schedule from anon, authenticated;
revoke insert, update, delete on public.duty_substitutions from anon, authenticated;

create or replace function public.claim_piket_task(task_id uuid)
returns public.piket_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  task_row public.piket_tasks;
  roster_id uuid;
  local_today date := (now() at time zone 'Asia/Jakarta')::date;
  local_weekday smallint := extract(isodow from (now() at time zone 'Asia/Jakarta'))::smallint;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active' and role = 'siswa'
  ) then
    raise exception 'ACTIVE_STUDENT_REQUIRED';
  end if;

  select p.roster_member_id into roster_id
  from public.profiles p
  where p.id = auth.uid();
  if roster_id is null then
    raise exception 'ROSTER_NOT_LINKED';
  end if;

  select * into task_row
  from public.piket_tasks
  where id = task_id and duty_date = local_today
  for update;
  if not found then
    raise exception 'TASK_NOT_AVAILABLE_TODAY';
  end if;
  if not exists (
    select 1 from public.class_members cm
    where cm.class_id = task_row.class_id and cm.user_id = auth.uid()
  ) then
    raise exception 'NOT_CLASS_MEMBER';
  end if;
  if not (
    exists (
      select 1 from public.weekly_duty_schedule s
      where s.class_id = task_row.class_id
        and s.weekday = local_weekday
        and s.roster_member_id = roster_id
    )
    or exists (
      select 1 from public.duty_substitutions d
      where d.class_id = task_row.class_id
        and d.duty_date = local_today
        and d.substitute_roster_id = roster_id
        and d.status = 'APPROVED'
    )
  ) then
    raise exception 'NOT_SCHEDULED_TODAY';
  end if;
  if task_row.status <> 'AVAILABLE' or task_row.claimed_by is not null then
    raise exception 'TASK_ALREADY_CLAIMED';
  end if;

  update public.piket_tasks
  set claimed_by = auth.uid(), claimed_at = now(), status = 'CLAIMED', updated_at = now()
  where id = task_id and status = 'AVAILABLE' and claimed_by is null
  returning * into task_row;
  if not found then
    raise exception 'TASK_ALREADY_CLAIMED';
  end if;

  insert into public.piket_task_claims(task_id, user_id)
  values(task_id, auth.uid());
  insert into public.audit_logs(actor_id, action, object_type, object_id)
  values(auth.uid(), 'piket.task.claimed', 'piket_task', task_id::text);
  return task_row;
end;
$$;

create or replace function public.create_piket_task(
  p_class_id uuid,
  p_task_title text,
  p_task_description text default ''
)
returns public.piket_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Asia/Jakarta')::date;
  created_task public.piket_tasks;
begin
  if auth.uid() is null or not (
    public.is_admin() or public.has_role('pj')
  ) then
    raise exception 'PJ_REQUIRED';
  end if;
  if char_length(trim(p_task_title)) not between 1 and 120
    or char_length(p_task_description) > 500 then
    raise exception 'INVALID_TASK_INPUT';
  end if;
  if not exists (
    select 1 from public.class_members cm
    where cm.class_id = p_class_id and cm.user_id = auth.uid()
  ) and not public.is_admin() then
    raise exception 'NOT_CLASS_MEMBER';
  end if;
  insert into public.piket_tasks(class_id, duty_date, title, description, created_by)
  values(p_class_id, today, trim(p_task_title), p_task_description, auth.uid())
  returning * into created_task;
  insert into public.audit_logs(actor_id, action, object_type, object_id)
  values(auth.uid(), 'piket.task.created', 'piket_task', created_task.id::text);
  return created_task;
end;
$$;

create or replace function public.settle_piket_task(task_id uuid, note text default '')
returns public.piket_debts
language plpgsql
security definer
set search_path = public
as $$
declare
  task_row public.piket_tasks;
  debt_row public.piket_debts;
begin
  if auth.uid() is null or not (
    public.is_admin() or public.has_role('pj')
  ) then
    raise exception 'PJ_REQUIRED';
  end if;
  select * into task_row from public.piket_tasks where id = task_id for update;
  if not found or task_row.claimed_by is null then
    raise exception 'TASK_OR_OWNER_NOT_FOUND';
  end if;
  insert into public.piket_debts(task_id, responsible_user_id, original_date, status, settled_by, settled_at, note)
  values(task_row.id, task_row.claimed_by, task_row.duty_date, 'SETTLED', auth.uid(), now(), left(note, 500))
  on conflict (task_id) do update
  set status = 'SETTLED', settled_by = auth.uid(), settled_at = now(), note = left(excluded.note, 500)
  returning * into debt_row;
  update public.piket_tasks set status = 'APPROVED', updated_at = now() where id = task_id;
  insert into public.audit_logs(actor_id, action, object_type, object_id)
  values(auth.uid(), 'piket.debt.settled', 'piket_task', task_id::text);
  return debt_row;
end;
$$;

grant execute on function public.claim_piket_task(uuid) to authenticated;
grant execute on function public.create_piket_task(uuid, text, text) to authenticated;
grant execute on function public.settle_piket_task(uuid, text) to authenticated;

insert into public.classes(id, name)
values ('c0000000-0000-4000-8000-000000000003', 'X PPLG-3')
on conflict (id) do update set name = excluded.name;

insert into public.roster_members(class_id, display_name)
select 'c0000000-0000-4000-8000-000000000003'::uuid, roster.display_name
from (values
  ('Excel'), ('M. Albarik'), ('Hamilton'), ('Gabriel'), ('Redian'), ('Rifan Rizky'), ('Resya'), ('Pena Andini'),
  ('Syadam'), ('M. Jibril'), ('Deridwan'), ('Risman'), ('Ilyas'), ('M. Fajar'), ('Naqiyaa'), ('Dinda'),
  ('Nizar'), ('Naufal Arifin'), ('M. Fadhil'), ('Chaerul'), ('Moch. Tristan'), ('Elfan'), ('Ladysha'), ('Nazwa'),
  ('Aditya'), ('Noval Satya'), ('M. Fahreza'), ('Nauval Nabil'), ('M. Fayadh'), ('Zanki'), ('Ayumi'),
  ('Dyas'), ('Dziqra'), ('Manda'), ('Daffa'), ('M. Adillah'), ('Mureino'), ('M. Adila')
) as roster(display_name)
on conflict (class_id, display_name) do nothing;

insert into public.weekly_duty_schedule(class_id, weekday, roster_member_id)
select 'c0000000-0000-4000-8000-000000000003'::uuid, days.weekday, roster.id
from (values
  (1, 'Excel'), (1, 'M. Albarik'), (1, 'Hamilton'), (1, 'Gabriel'), (1, 'Redian'), (1, 'Rifan Rizky'), (1, 'Resya'), (1, 'Pena Andini'),
  (2, 'Syadam'), (2, 'M. Jibril'), (2, 'Deridwan'), (2, 'Risman'), (2, 'Ilyas'), (2, 'M. Fajar'), (2, 'Naqiyaa'), (2, 'Dinda'),
  (3, 'Nizar'), (3, 'Naufal Arifin'), (3, 'M. Fadhil'), (3, 'Chaerul'), (3, 'Moch. Tristan'), (3, 'Elfan'), (3, 'Ladysha'), (3, 'Nazwa'),
  (4, 'Aditya'), (4, 'Noval Satya'), (4, 'M. Fahreza'), (4, 'Nauval Nabil'), (4, 'M. Fayadh'), (4, 'Zanki'), (4, 'Ayumi'),
  (5, 'Dyas'), (5, 'Dziqra'), (5, 'Manda'), (5, 'Daffa'), (5, 'M. Adillah'), (5, 'Mureino'), (5, 'M. Adila')
) as days(weekday, display_name)
join public.roster_members roster
  on roster.class_id = 'c0000000-0000-4000-8000-000000000003'::uuid
  and roster.display_name = days.display_name
on conflict do nothing;

drop policy if exists "classes active members read" on public.classes;
create policy "classes active members read"
on public.classes for select
using (
  public.is_admin()
  or exists (
    select 1 from public.class_members cm
    join public.profiles p on p.id = cm.user_id
    where cm.class_id = classes.id and cm.user_id = auth.uid() and p.status = 'active'
  )
);

drop policy if exists "class member read" on public.class_members;
create policy "class member read"
on public.class_members for select
using (
  public.is_admin()
  or (
    user_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
  )
);

drop policy if exists "append audit from active user" on public.audit_logs;

grant select on public.profiles, public.classes, public.class_members,
  public.permissions, public.role_permissions, public.app_settings,
  public.notifications, public.audit_logs, public.roster_members,
  public.weekly_duty_schedule, public.duty_substitutions,
  public.piket_tasks, public.piket_task_claims, public.piket_submissions,
  public.piket_approvals, public.piket_debts
to authenticated;
revoke all on public.profiles, public.classes, public.class_members,
  public.permissions, public.role_permissions, public.app_settings,
  public.notifications, public.audit_logs, public.roster_members,
  public.weekly_duty_schedule, public.duty_substitutions,
  public.piket_tasks, public.piket_task_claims, public.piket_submissions,
  public.piket_approvals, public.piket_debts
from anon;
revoke insert, update, delete on public.classes, public.class_members,
  public.permissions, public.role_permissions, public.app_settings,
  public.notifications, public.audit_logs, public.roster_members,
  public.weekly_duty_schedule, public.duty_substitutions,
  public.piket_tasks, public.piket_task_claims, public.piket_submissions,
  public.piket_approvals, public.piket_debts
from anon, authenticated;
revoke update on public.profiles from anon, authenticated;
grant update (display_name) on public.profiles to authenticated;

drop policy if exists "profiles owner updates display name" on public.profiles;
create policy "profiles owner updates display name"
on public.profiles for update
using (id = auth.uid() or public.is_admin())
with check (id = auth.uid() or public.is_admin());

create or replace function public.can_read_classmate_profile(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.class_members mine
    join public.class_members peer on peer.class_id = mine.class_id
    join public.profiles target on target.id = peer.user_id
    where mine.user_id = auth.uid()
      and peer.user_id = target_user
      and target.status = 'active'
      and public.is_class_member(mine.class_id)
  )
$$;

create policy "active classmates read profile names"
on public.profiles for select
using (
  id = auth.uid()
  or public.is_admin()
  or public.can_read_classmate_profile(id)
);
revoke all on function public.can_read_classmate_profile(uuid) from public, anon;
grant execute on function public.can_read_classmate_profile(uuid) to authenticated;

create or replace function public.is_class_pj(required_class uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.class_members cm
    join public.profiles p on p.id = cm.user_id
    where cm.class_id = required_class
      and cm.user_id = auth.uid()
      and cm.role = 'pj'
      and p.status = 'active'
  )
$$;
revoke all on function public.is_class_pj(uuid) from public, anon;
grant execute on function public.is_class_pj(uuid) to authenticated;

drop policy if exists "active class members read roster" on public.roster_members;
create policy "active class members read roster"
on public.roster_members for select
using (public.is_admin() or public.is_class_member(class_id));

drop policy if exists "active class members read schedule" on public.weekly_duty_schedule;
create policy "active class members read schedule"
on public.weekly_duty_schedule for select
using (public.is_admin() or public.is_class_member(class_id));

drop policy if exists "class members read substitutions" on public.duty_substitutions;
create policy "class members read substitutions"
on public.duty_substitutions for select
using (public.is_admin() or public.is_class_member(class_id));

drop policy if exists "class members read piket tasks" on public.piket_tasks;
create policy "class members read piket tasks"
on public.piket_tasks for select
using (public.is_admin() or public.is_class_member(class_id));

drop policy if exists "class members read task claims" on public.piket_task_claims;
create policy "class members read task claims"
on public.piket_task_claims for select
using (
  public.is_admin()
  or public.is_class_member((select t.class_id from public.piket_tasks t where t.id = task_id))
);

drop policy if exists "task owner and approver read submissions" on public.piket_submissions;
create policy "task owner and approver read submissions"
on public.piket_submissions for select
using (
  public.is_admin()
  or (
    submitted_by = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
  )
  or exists (
    select 1 from public.piket_tasks t
    where t.id = piket_submissions.task_id
      and (t.claimed_by = auth.uid() or public.is_class_pj(t.class_id))
  )
);

drop policy if exists "class members read approvals" on public.piket_approvals;
create policy "class members read approvals"
on public.piket_approvals for select
using (
  public.is_admin()
  or (
    reviewer_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
  )
  or exists (
    select 1 from public.piket_tasks t
    where t.id = piket_approvals.task_id
      and public.is_class_member(t.class_id)
  )
);

drop policy if exists "owner and class admin read debts" on public.piket_debts;
create policy "owner and class admin read debts"
on public.piket_debts for select
using (
  public.is_admin()
  or (
    responsible_user_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
  )
  or exists (
    select 1 from public.piket_tasks t
    where t.id = piket_debts.task_id
      and public.is_class_pj(t.class_id)
  )
);

create or replace function public.guard_profile_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null and current_user in ('postgres', 'supabase_admin') then
    new.updated_at = now();
    return new;
  end if;
  if (new.role is distinct from old.role
      or new.status is distinct from old.status
      or new.roster_member_id is distinct from old.roster_member_id)
     and not public.is_admin() then
    raise exception 'role, status, dan roster hanya dapat diubah admin aktif';
  end if;
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.approve_class_student(target_user_id uuid, target_roster_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  student public.profiles;
  target_class uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;
  select id into target_class from public.roster_members where id = target_roster_id;
  if target_class is null then
    raise exception 'ROSTER_MEMBER_NOT_FOUND';
  end if;
  select * into student from public.profiles where id = target_user_id for update;
  if not found or student.status <> 'pending' then
    raise exception 'PENDING_PROFILE_REQUIRED';
  end if;
  update public.profiles
  set role = 'siswa', status = 'active', roster_member_id = target_roster_id
  where id = target_user_id
  returning * into student;
  insert into public.class_members(class_id, user_id, role)
  select rm.class_id, target_user_id, 'siswa'
  from public.roster_members rm
  where rm.id = target_roster_id
  on conflict (class_id, user_id) do update set role = excluded.role;
  insert into public.audit_logs(actor_id, action, object_type, object_id)
  values(auth.uid(), 'account.student.approved', 'profile', target_user_id::text);
  return student;
end;
$$;

grant execute on function public.approve_class_student(uuid, uuid) to authenticated;

create or replace function public.admin_set_member_role(
  target_user_id uuid,
  target_class_id uuid,
  target_role public.app_role
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  target_profile public.profiles;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;
  if target_role::text not in ('admin', 'pj', 'juri', 'siswa') then
    raise exception 'INVALID_MEMBER_ROLE';
  end if;
  if not exists (
    select 1 from public.class_members
    where class_id = target_class_id and user_id = target_user_id
  ) then raise exception 'CLASS_MEMBER_NOT_FOUND'; end if;
  update public.profiles set role = target_role
  where id = target_user_id and status = 'active'
  returning * into target_profile;
  if not found then raise exception 'ACTIVE_PROFILE_REQUIRED'; end if;
  update public.class_members set role = target_role
  where class_id = target_class_id and user_id = target_user_id;
  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values(auth.uid(), 'account.member.role_changed', 'profile', target_user_id::text,
    jsonb_build_object('role', target_role, 'class_id', target_class_id));
  return target_profile;
end;
$$;

grant execute on function public.admin_set_member_role(uuid, uuid, public.app_role) to authenticated;

create or replace function public.create_piket_task(
  p_class_id uuid,
  p_task_title text,
  p_task_description text default ''
)
returns public.piket_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  local_today date := (now() at time zone 'Asia/Jakarta')::date;
  created_task public.piket_tasks;
begin
  if auth.uid() is null or not public.is_class_pj(p_class_id) then
    raise exception 'PJ_REQUIRED';
  end if;
  if char_length(trim(p_task_title)) not between 1 and 120
    or char_length(p_task_description) > 500 then
    raise exception 'INVALID_TASK_INPUT';
  end if;
  insert into public.piket_tasks(class_id, duty_date, title, description, created_by)
  values(p_class_id, local_today, trim(p_task_title), p_task_description, auth.uid())
  returning * into created_task;
  insert into public.audit_logs(actor_id, action, object_type, object_id)
  values(auth.uid(), 'piket.task.created', 'piket_task', created_task.id::text);
  return created_task;
end;
$$;

create table if not exists public.piket_task_templates (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  unique(class_id, title)
);

alter table public.piket_task_templates enable row level security;
create policy "class members read task templates"
on public.piket_task_templates for select
using (public.is_admin() or exists (
  select 1 from public.class_members cm
  join public.profiles p on p.id = cm.user_id
  where cm.class_id = piket_task_templates.class_id
    and cm.user_id = auth.uid() and p.status = 'active'
));
revoke insert, update, delete on public.piket_task_templates from anon, authenticated;
grant select on public.piket_task_templates to authenticated;
revoke all on public.piket_task_templates from anon;

insert into public.piket_task_templates(class_id, title)
values
  ('c0000000-0000-4000-8000-000000000003', 'Menyapu lantai'),
  ('c0000000-0000-4000-8000-000000000003', 'Mengepel lantai'),
  ('c0000000-0000-4000-8000-000000000003', 'Merapikan meja dan kursi'),
  ('c0000000-0000-4000-8000-000000000003', 'Mengangkat kursi'),
  ('c0000000-0000-4000-8000-000000000003', 'Menghapus papan tulis'),
  ('c0000000-0000-4000-8000-000000000003', 'Membersihkan tempat sampah')
on conflict (class_id, title) do nothing;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('piket-photos', 'piket-photos', false, 1572864, array['image/jpeg'])
on conflict (id) do update
set public = false, file_size_limit = 1572864, allowed_mime_types = array['image/jpeg'];

drop policy if exists "piket owner uploads own evidence" on storage.objects;
create policy "piket owner uploads own evidence"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'piket-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.piket_tasks t
    join public.profiles p on p.id = t.claimed_by
    where t.id::text = (storage.foldername(name))[2]
      and t.claimed_by = auth.uid()
      and p.status = 'active'
      and t.status in ('CLAIMED', 'IN_PROGRESS', 'REVISION_REQUIRED')
  )
);

drop policy if exists "piket owner and pj read evidence" on storage.objects;
create policy "piket owner and pj read evidence"
on storage.objects for select to authenticated
using (
  bucket_id = 'piket-photos'
  and exists (
    select 1 from public.piket_tasks t
    where t.id::text = (storage.foldername(name))[2]
      and (
        (
          t.claimed_by = auth.uid()
          and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
        )
        or public.is_admin()
        or public.is_class_pj(t.class_id)
      )
  )
);

drop policy if exists "piket owner deletes own unfinished evidence" on storage.objects;
create policy "piket owner deletes own unfinished evidence"
on storage.objects for delete to authenticated
using (
  bucket_id = 'piket-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.piket_tasks t
    where t.id::text = (storage.foldername(name))[2]
      and t.claimed_by = auth.uid()
      and t.status in ('CLAIMED', 'IN_PROGRESS', 'REVISION_REQUIRED')
      and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
  )
);

create or replace function public.submit_piket_task(
  target_task_id uuid,
  before_path text,
  after_path text
)
returns public.piket_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  task_row public.piket_tasks;
  next_revision integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active'
  ) then raise exception 'ACTIVE_PROFILE_REQUIRED'; end if;
  select * into task_row
  from public.piket_tasks
  where id = target_task_id and claimed_by = auth.uid()
  for update;
  if not found or task_row.status not in ('CLAIMED', 'IN_PROGRESS', 'REVISION_REQUIRED') then
    raise exception 'TASK_NOT_SUBMITTABLE';
  end if;
  if before_path !~ ('^' || auth.uid()::text || '/' || target_task_id::text || '/[A-Za-z0-9_-]+-before\.jpg$')
     or after_path !~ ('^' || auth.uid()::text || '/' || target_task_id::text || '/[A-Za-z0-9_-]+-after\.jpg$') then
    raise exception 'INVALID_EVIDENCE_PATH';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'piket-photos' and name = before_path)
     or not exists (select 1 from storage.objects where bucket_id = 'piket-photos' and name = after_path) then
    raise exception 'EVIDENCE_NOT_UPLOADED';
  end if;
  select coalesce(max(revision), 0) + 1 into next_revision
  from public.piket_submissions where task_id = target_task_id;
  insert into public.piket_submissions(task_id, submitted_by, revision, before_photo_path, after_photo_path)
  values(target_task_id, auth.uid(), next_revision, before_path, after_path);
  update public.piket_tasks
  set status = 'WAITING_APPROVAL', updated_at = now()
  where id = target_task_id
  returning * into task_row;
  insert into public.audit_logs(actor_id, action, object_type, object_id)
  values(auth.uid(), 'piket.task.submitted', 'piket_task', target_task_id::text);
  return task_row;
end;
$$;

create or replace function public.initialize_piket_day(target_class_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  local_today date := (now() at time zone 'Asia/Jakarta')::date;
  created_count integer;
begin
  if auth.uid() is null or not public.is_class_pj(target_class_id) then
    raise exception 'PJ_REQUIRED';
  end if;
  insert into public.piket_tasks(class_id, duty_date, title, description, created_by)
  select target_class_id, local_today, template.title, template.description, auth.uid()
  from public.piket_task_templates template
  where template.class_id = target_class_id and template.active
  on conflict (class_id, duty_date, title) do nothing;
  get diagnostics created_count = row_count;
  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values(auth.uid(), 'piket.day.initialized', 'class', target_class_id::text,
    jsonb_build_object('date', local_today, 'created_count', created_count));
  return created_count;
end;
$$;

create or replace function public.review_piket_task(
  target_task_id uuid,
  decision text,
  review_note text default ''
)
returns public.piket_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  task_row public.piket_tasks;
begin
  if auth.uid() is null then
    raise exception 'PJ_REQUIRED';
  end if;
  select * into task_row from public.piket_tasks where id = target_task_id for update;
  if not found or task_row.status <> 'WAITING_APPROVAL' then
    raise exception 'TASK_NOT_WAITING_APPROVAL';
  end if;
  if not public.is_class_pj(task_row.class_id) then
    raise exception 'PJ_REQUIRED';
  end if;
  if task_row.claimed_by = auth.uid() then
    raise exception 'SELF_APPROVAL_FORBIDDEN';
  end if;
  if decision not in ('APPROVED', 'REVISION_REQUIRED')
     or char_length(review_note) > 500
     or (decision = 'REVISION_REQUIRED' and char_length(trim(review_note)) < 1) then
    raise exception 'INVALID_REVIEW';
  end if;
  insert into public.piket_approvals(task_id, reviewer_id, decision, note)
  values(target_task_id, auth.uid(), decision, review_note);
  update public.piket_tasks
  set status = decision::public.piket_task_status, updated_at = now()
  where id = target_task_id
  returning * into task_row;
  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values(auth.uid(), 'piket.task.reviewed', 'piket_task', target_task_id::text,
    jsonb_build_object('decision', decision));
  return task_row;
end;
$$;

drop function if exists public.settle_piket_task(uuid, text);
create function public.settle_piket_task(
  target_task_id uuid,
  settlement_note text default ''
)
returns public.piket_debts
language plpgsql
security definer
set search_path = public
as $$
declare
  task_row public.piket_tasks;
  debt_row public.piket_debts;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into task_row
  from public.piket_tasks
  where id = target_task_id
  for update;
  if not found or not public.is_class_pj(task_row.class_id) then
    raise exception 'PJ_REQUIRED';
  end if;
  if task_row.status <> 'OVERDUE' or task_row.claimed_by is null
     or char_length(settlement_note) > 500 then
    raise exception 'TASK_NOT_OVERDUE';
  end if;
  update public.piket_debts
  set status = 'SETTLED', settled_by = auth.uid(), settled_at = now(), note = settlement_note
  where task_id = target_task_id and status = 'OPEN'
  returning * into debt_row;
  if not found then raise exception 'OPEN_DEBT_NOT_FOUND'; end if;
  insert into public.audit_logs(actor_id, action, object_type, object_id)
  values(auth.uid(), 'piket.debt.settled', 'piket_task', target_task_id::text);
  return debt_row;
end;
$$;

create or replace function public.sweep_piket_overdue(target_class_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
  local_now timestamp := now() at time zone 'Asia/Jakarta';
begin
  if auth.uid() is null or not public.is_class_pj(target_class_id) then
    raise exception 'PJ_REQUIRED';
  end if;
  with overdue_tasks as (
    update public.piket_tasks
    set status = 'OVERDUE', updated_at = now()
    where class_id = target_class_id
      and duty_date < local_now::date
      and status in ('CLAIMED', 'IN_PROGRESS', 'REVISION_REQUIRED')
      and claimed_by is not null
    returning id, claimed_by, duty_date
  ), debts as (
    insert into public.piket_debts(task_id, responsible_user_id, original_date)
    select id, claimed_by, duty_date from overdue_tasks
    on conflict (task_id) do nothing
    returning task_id
  )
  select count(*) into affected from overdue_tasks;
  return affected;
end;
$$;

grant execute on function public.submit_piket_task(uuid, text, text) to authenticated;
grant execute on function public.initialize_piket_day(uuid) to authenticated;
grant execute on function public.review_piket_task(uuid, text, text) to authenticated;
grant execute on function public.settle_piket_task(uuid, text) to authenticated;
grant execute on function public.sweep_piket_overdue(uuid) to authenticated;
revoke all on function public.approve_class_student(uuid, uuid) from public, anon;
revoke all on function public.admin_set_member_role(uuid, uuid, public.app_role) from public, anon;
revoke all on function public.claim_piket_task(uuid) from public, anon;
revoke all on function public.create_piket_task(uuid, text, text) from public, anon;
revoke all on function public.submit_piket_task(uuid, text, text) from public, anon;
revoke all on function public.initialize_piket_day(uuid) from public, anon;
revoke all on function public.review_piket_task(uuid, text, text) from public, anon;
revoke all on function public.settle_piket_task(uuid, text) from public, anon;
revoke all on function public.sweep_piket_overdue(uuid) from public, anon;
grant execute on function public.claim_piket_task(uuid) to authenticated;
grant execute on function public.create_piket_task(uuid, text, text) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.piket_tasks;
exception
  when duplicate_object then null;
  when undefined_object then
    raise notice 'supabase_realtime publication tidak tersedia; aktifkan Realtime manual.';
end $$;

alter type public.app_role add value if not exists 'juri';

create extension if not exists pgcrypto;

do $$
begin
  if exists (
    select 1 from public.profiles
    where role::text not in ('admin', 'pj', 'siswa', 'juri')
  ) then
    raise exception 'Legacy profile roles exist. Map them to admin, pj, siswa, or juri before rerunning this setup.';
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_role_allowed'
  ) then
    alter table public.profiles
      add constraint profiles_role_allowed
      check (role::text in ('admin', 'pj', 'siswa', 'juri'));
  end if;
end
$$;

create or replace function public.is_juri()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.role::text = 'juri' and p.status = 'active'
    from public.profiles p
    where p.id = auth.uid()
  ), false)
$$;

create or replace function public.is_active_profile()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'active'
    from public.profiles p
    where p.id = auth.uid()
  ), false)
$$;

create or replace function public.is_piket_staff(target_class uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or public.is_juri() or public.is_class_pj(target_class)
$$;

revoke all on function public.is_juri() from public, anon;
grant execute on function public.is_juri() to authenticated;
revoke all on function public.is_active_profile() from public, anon;
grant execute on function public.is_active_profile() to authenticated;
revoke all on function public.is_piket_staff(uuid) from public, anon;
grant execute on function public.is_piket_staff(uuid) to authenticated;

create or replace function public.is_scheduled_for_class(target_class uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join public.weekly_duty_schedule s
      on s.roster_member_id = p.roster_member_id
    where p.id = auth.uid()
      and p.status = 'active'
      and s.class_id = target_class
      and s.weekday = extract(isodow from (now() at time zone 'Asia/Jakarta'))::smallint
      and public.is_class_member(target_class)
  ) or exists (
    select 1
    from public.profiles p
    join public.duty_substitutions d
      on d.substitute_roster_id = p.roster_member_id
    where p.id = auth.uid()
      and p.status = 'active'
      and d.class_id = target_class
      and d.duty_date = (now() at time zone 'Asia/Jakarta')::date
      and d.status = 'APPROVED'
      and public.is_class_member(target_class)
  )
$$;

revoke all on function public.is_scheduled_for_class(uuid) from public, anon;
grant execute on function public.is_scheduled_for_class(uuid) to authenticated;

create table if not exists public.piket_checklist_templates (
  class_id uuid not null references public.classes(id) on delete cascade,
  item_key text not null check (item_key ~ '^[a-z0-9_-]{1,40}$'),
  label text not null check (char_length(label) between 1 and 120),
  active boolean not null default true,
  sort_order smallint not null default 0 check (sort_order between 0 and 1000),
  created_at timestamptz not null default now(),
  primary key (class_id, item_key)
);

insert into public.piket_checklist_templates(class_id, item_key, label, sort_order)
values
  ('c0000000-0000-4000-8000-000000000003', 'sapu-depan', 'Sapu area depan', 10),
  ('c0000000-0000-4000-8000-000000000003', 'sapu-belakang', 'Sapu area belakang', 20),
  ('c0000000-0000-4000-8000-000000000003', 'pel-lantai', 'Pel lantai', 30),
  ('c0000000-0000-4000-8000-000000000003', 'angkat-kursi-kiri', 'Naikkan bangku bagian kiri', 40),
  ('c0000000-0000-4000-8000-000000000003', 'angkat-kursi-kanan', 'Naikkan bangku bagian kanan', 50),
  ('c0000000-0000-4000-8000-000000000003', 'hapus-papan', 'Hapus papan tulis', 60),
  ('c0000000-0000-4000-8000-000000000003', 'rapikan-meja', 'Rapikan meja dan kursi', 70),
  ('c0000000-0000-4000-8000-000000000003', 'pilah-sampah', 'Buang sampah sesuai kategorinya', 80)
on conflict (class_id, item_key) do nothing;

alter table public.piket_submissions
  add column if not exists duty_date date,
  add column if not exists checklist_keys text[] not null default '{}';

update public.piket_submissions s
set duty_date = t.duty_date
from public.piket_tasks t
where t.id = s.task_id and s.duty_date is null;

alter table public.piket_submissions
  alter column duty_date set not null;

create index if not exists idx_piket_submissions_student_date
  on public.piket_submissions(submitted_by, duty_date, revision);

create table if not exists public.piket_qr_tokens (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  token_hash bytea not null unique,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.profiles(id),
  check (expires_at > created_at),
  check ((used_at is null) = (used_by is null))
);

create index if not exists idx_piket_qr_class_expiry
  on public.piket_qr_tokens(class_id, expires_at desc);

alter table public.piket_qr_tokens enable row level security;
revoke all on public.piket_qr_tokens from anon, authenticated;

create table if not exists public.sensor_device_credentials (
  id uuid primary key default gen_random_uuid(),
  device_name text not null check (char_length(device_name) between 1 and 80),
  token_hash bytea not null unique,
  enabled boolean not null default true,
  last_published_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.sensor_device_credentials enable row level security;
revoke all on public.sensor_device_credentials from public, anon, authenticated;

create table if not exists public.sensor_readings (
  id bigint generated always as identity primary key,
  distance_cm real not null check (distance_cm between 2 and 400),
  fill_percent smallint not null check (fill_percent between 0 and 100),
  is_full boolean not null,
  device_uptime_seconds bigint not null check (device_uptime_seconds >= 0),
  rssi smallint not null check (rssi between -120 and 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_sensor_readings_created
  on public.sensor_readings(created_at desc, id desc);
alter table public.sensor_readings enable row level security;
drop policy if exists "public reads sensor telemetry" on public.sensor_readings;
create policy "public reads sensor telemetry"
on public.sensor_readings for select to anon, authenticated
using (true);
revoke all on public.sensor_readings from public, anon, authenticated;
grant select on public.sensor_readings to anon, authenticated;

create or replace function public.publish_sensor_reading(
  p_device_token text,
  p_distance_cm real,
  p_fill_percent integer,
  p_device_uptime_seconds bigint,
  p_rssi integer
)
returns bigint
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  credential_id uuid;
  reading_id bigint;
begin
  if p_device_token is null or char_length(p_device_token) not between 32 and 128
     or p_distance_cm is null or p_distance_cm not between 2 and 400
     or p_fill_percent is null or p_fill_percent not between 0 and 100
     or p_device_uptime_seconds is null or p_device_uptime_seconds < 0
     or p_rssi is null or p_rssi not between -120 and 0 then
    raise exception 'INVALID_SENSOR_PAYLOAD';
  end if;

  select id into credential_id
  from public.sensor_device_credentials
  where token_hash = digest(p_device_token, 'sha256')
    and enabled
  for update;
  if not found then raise exception 'INVALID_DEVICE_CREDENTIAL'; end if;
  if exists (
    select 1 from public.sensor_device_credentials
    where id = credential_id
      and last_published_at > clock_timestamp() - interval '800 milliseconds'
  ) then
    raise exception 'SENSOR_RATE_LIMITED';
  end if;

  update public.sensor_device_credentials
  set last_published_at = clock_timestamp()
  where id = credential_id;

  insert into public.sensor_readings(
    distance_cm, fill_percent, is_full, device_uptime_seconds, rssi
  ) values (
    p_distance_cm, p_fill_percent, p_fill_percent >= 89,
    p_device_uptime_seconds, p_rssi
  )
  returning id into reading_id;

  delete from public.sensor_readings
  where id in (
    select id from public.sensor_readings
    order by created_at desc, id desc
    offset 5000
  );
  return reading_id;
end;
$$;

revoke all on function public.publish_sensor_reading(text, real, integer, bigint, integer) from public;
grant execute on function public.publish_sensor_reading(text, real, integer, bigint, integer) to anon, authenticated;

create or replace function public.create_piket_qr_token(target_class_id uuid)
returns table(token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  raw_token text;
  expiry timestamptz := clock_timestamp() + interval '40 seconds';
begin
  if auth.uid() is null or not public.is_class_pj(target_class_id) then
    raise exception 'PJ_REQUIRED';
  end if;
  raw_token := encode(gen_random_bytes(32), 'hex');
  update public.piket_qr_tokens q
  set expires_at = clock_timestamp()
  where q.class_id = target_class_id and q.used_at is null
    and q.expires_at > clock_timestamp();
  insert into public.piket_qr_tokens(class_id, token_hash, created_by, expires_at)
  values(target_class_id, digest(raw_token, 'sha256'), auth.uid(), expiry);
  insert into public.audit_logs(actor_id, action, object_type, changes)
  values(auth.uid(), 'piket.qr.created', 'piket_qr_token',
    jsonb_build_object('class_id', target_class_id, 'expires_at', expiry));
  return query select raw_token, expiry;
end;
$$;

drop function if exists public.submit_piket_task(uuid, text, text);
create or replace function public.submit_piket_task(
  target_task_id uuid,
  before_path text,
  after_path text,
  qr_token text,
  checklist_item_keys text[]
)
returns public.piket_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  task_row public.piket_tasks;
  token_row public.piket_qr_tokens;
  next_revision integer;
  required_count integer;
  local_today date := (now() at time zone 'Asia/Jakarta')::date;
  expected_prefix text;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.status = 'active' and p.role = 'siswa'
  ) then raise exception 'ACTIVE_STUDENT_REQUIRED'; end if;

  select * into task_row
  from public.piket_tasks t
  where t.id = target_task_id and t.claimed_by = auth.uid()
  for update;
  if not found or task_row.status not in ('CLAIMED', 'IN_PROGRESS', 'REVISION_REQUIRED')
     or task_row.duty_date <> local_today then
    raise exception 'TASK_NOT_SUBMITTABLE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':' || task_row.duty_date::text, 0));
  if exists (
    select 1 from public.piket_submissions s
    where s.submitted_by = auth.uid()
      and s.duty_date = task_row.duty_date
      and s.revision = 1
      and s.task_id <> target_task_id
  ) then
    raise exception 'DAILY_SUBMISSION_ALREADY_EXISTS';
  end if;

  select count(*) into required_count
  from public.piket_checklist_templates c
  where c.class_id = task_row.class_id and c.active;
  if required_count = 0 or checklist_item_keys is null
     or cardinality(checklist_item_keys) <> required_count
     or exists (
       select 1 from public.piket_checklist_templates c
       where c.class_id = task_row.class_id and c.active
         and not (c.item_key = any(checklist_item_keys))
     ) then
    raise exception 'CHECKLIST_INCOMPLETE';
  end if;

  if qr_token is null or qr_token !~ '^[0-9a-f]{64}$' then
    raise exception 'QR_INVALID';
  end if;
  select * into token_row
  from public.piket_qr_tokens q
  where q.token_hash = digest(qr_token, 'sha256')
    and q.class_id = task_row.class_id
  for update;
  if not found then raise exception 'QR_INVALID'; end if;
  if token_row.expires_at <= clock_timestamp() then raise exception 'QR_EXPIRED'; end if;
  if token_row.used_at is not null then raise exception 'QR_ALREADY_USED'; end if;

  expected_prefix := auth.uid()::text || '/' || task_row.duty_date::text || '/' || target_task_id::text || '/';
  if before_path !~ ('^' || expected_prefix || '[A-Za-z0-9_-]+-before\.jpg$')
     or after_path !~ ('^' || expected_prefix || '[A-Za-z0-9_-]+-after\.jpg$')
     or before_path = after_path then
    raise exception 'INVALID_EVIDENCE_PATH';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'piket-photos' and o.name = before_path
      and o.metadata->>'mimetype' = 'image/jpeg'
      and coalesce((o.metadata->>'size')::bigint, 0) between 1 and 1572864
  ) or not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'piket-photos' and o.name = after_path
      and o.metadata->>'mimetype' = 'image/jpeg'
      and coalesce((o.metadata->>'size')::bigint, 0) between 1 and 1572864
  ) then
    raise exception 'EVIDENCE_NOT_UPLOADED_OR_INVALID';
  end if;

  select coalesce(max(s.revision), 0) + 1 into next_revision
  from public.piket_submissions s
  where s.task_id = target_task_id;
  if next_revision > 20 then raise exception 'REVISION_LIMIT_REACHED'; end if;
  insert into public.piket_submissions(
    task_id, submitted_by, revision, duty_date, before_photo_path, after_photo_path, checklist_keys
  ) values (
    target_task_id, auth.uid(), next_revision, task_row.duty_date,
    before_path, after_path, checklist_item_keys
  );

  update public.piket_qr_tokens
  set used_at = clock_timestamp(), used_by = auth.uid()
  where id = token_row.id and used_at is null and expires_at > clock_timestamp();
  if not found then raise exception 'QR_ALREADY_USED'; end if;

  update public.piket_tasks
  set status = 'WAITING_APPROVAL', updated_at = now()
  where id = target_task_id
  returning * into task_row;
  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values(auth.uid(), 'piket.task.submitted', 'piket_task', target_task_id::text,
    jsonb_build_object('revision', next_revision, 'duty_date', task_row.duty_date));
  return task_row;
end;
$$;

create or replace function public.admin_set_member_role(
  target_user_id uuid,
  target_class_id uuid,
  target_role public.app_role
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  target_profile public.profiles;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  if target_role::text not in ('admin', 'pj', 'juri', 'siswa') then
    raise exception 'INVALID_MEMBER_ROLE';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'ADMIN_SELF_ROLE_CHANGE_FORBIDDEN';
  end if;
  if not exists (
    select 1 from public.class_members cm
    where cm.class_id = target_class_id and cm.user_id = target_user_id
  ) then raise exception 'CLASS_MEMBER_NOT_FOUND'; end if;
  update public.profiles
  set role = target_role
  where id = target_user_id and status = 'active'
  returning * into target_profile;
  if not found then raise exception 'ACTIVE_PROFILE_REQUIRED'; end if;
  update public.class_members set role = target_role
  where class_id = target_class_id and user_id = target_user_id;
  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values(auth.uid(), 'account.member.role_changed', 'profile', target_user_id::text,
    jsonb_build_object('role', target_role, 'class_id', target_class_id));
  return target_profile;
end;
$$;

create or replace function public.admin_set_profile_status(target_user_id uuid, target_status text)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  target_profile public.profiles;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  if target_status not in ('active', 'disabled') then raise exception 'INVALID_PROFILE_STATUS'; end if;
  update public.profiles set status = target_status
  where id = target_user_id and id <> auth.uid()
  returning * into target_profile;
  if not found then raise exception 'PROFILE_NOT_FOUND_OR_SELF'; end if;
  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values(auth.uid(), 'account.profile.status_changed', 'profile', target_user_id::text,
    jsonb_build_object('status', target_status));
  return target_profile;
end;
$$;

create or replace function public.admin_set_weekly_duty(
  target_class_id uuid,
  target_weekday smallint,
  target_roster_id uuid,
  enabled boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'ADMIN_REQUIRED'; end if;
  if target_weekday not between 1 and 5 or not exists (
    select 1 from public.roster_members rm
    where rm.id = target_roster_id and rm.class_id = target_class_id
  ) then raise exception 'INVALID_SCHEDULE_ENTRY'; end if;
  if enabled then
    insert into public.weekly_duty_schedule(class_id, weekday, roster_member_id)
    values(target_class_id, target_weekday, target_roster_id)
    on conflict do nothing;
  else
    delete from public.weekly_duty_schedule
    where class_id = target_class_id and weekday = target_weekday
      and roster_member_id = target_roster_id;
  end if;
end;
$$;

drop policy if exists "profiles owner or admin read" on public.profiles;
drop policy if exists "profiles owner updates display name" on public.profiles;
drop policy if exists "active classmates read profile names" on public.profiles;
drop policy if exists "profiles own admin or juri read" on public.profiles;
create policy "profiles own admin or juri read"
on public.profiles for select to authenticated
using (id = auth.uid() or public.is_admin() or public.is_juri() or
  (role in ('admin', 'pj') and public.can_read_classmate_profile(id)));
drop policy if exists "profiles admin manage" on public.profiles;
create policy "profiles admin manage"
on public.profiles for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "classes active members read" on public.classes;
drop policy if exists "classes member staff or juri read" on public.classes;
drop policy if exists "classes admin manage" on public.classes;
create policy "classes member staff or juri read"
on public.classes for select to authenticated
using (public.is_class_member(id) or public.is_admin() or public.is_juri());
create policy "classes admin manage"
on public.classes for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "class member read" on public.class_members;
drop policy if exists "class members own or staff read" on public.class_members;
drop policy if exists "class members admin manage" on public.class_members;
create policy "class members own or staff read"
on public.class_members for select to authenticated
using ((user_id = auth.uid() and public.is_active_profile())
  or public.is_admin() or public.is_juri() or public.is_class_pj(class_id));
create policy "class members admin manage"
on public.class_members for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "active class members read roster" on public.roster_members;
drop policy if exists "roster own or class staff read" on public.roster_members;
drop policy if exists "roster active class members read" on public.roster_members;
drop policy if exists "roster admin manage" on public.roster_members;
create policy "roster active class members read"
on public.roster_members for select to authenticated
using (
  public.is_class_member(class_id)
  or public.is_piket_staff(class_id)
);
create policy "roster admin manage"
on public.roster_members for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "active class members read schedule" on public.weekly_duty_schedule;
drop policy if exists "schedule own or class staff read" on public.weekly_duty_schedule;
drop policy if exists "schedule active class members read" on public.weekly_duty_schedule;
drop policy if exists "schedule admin manage" on public.weekly_duty_schedule;
create policy "schedule active class members read"
on public.weekly_duty_schedule for select to authenticated
using (
  public.is_class_member(class_id)
  or public.is_piket_staff(class_id)
);
create policy "schedule admin manage"
on public.weekly_duty_schedule for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "class members read substitutions" on public.duty_substitutions;
drop policy if exists "substitutions own or class staff read" on public.duty_substitutions;
drop policy if exists "substitutions admin manage" on public.duty_substitutions;
create policy "substitutions own or class staff read"
on public.duty_substitutions for select to authenticated
using (
  public.is_piket_staff(class_id)
  or (public.is_active_profile() and (
    requested_by = auth.uid()
    or substitute_roster_id = (select p.roster_member_id from public.profiles p where p.id = auth.uid())
  ))
);
create policy "substitutions admin manage"
on public.duty_substitutions for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "class members read piket tasks" on public.piket_tasks;
drop policy if exists "piket task owner eligible or class staff read" on public.piket_tasks;
drop policy if exists "piket tasks admin manage" on public.piket_tasks;
create policy "piket task owner eligible or class staff read"
on public.piket_tasks for select to authenticated
using (
  public.is_piket_staff(class_id)
  or (claimed_by = auth.uid() and public.is_active_profile())
  or (status = 'AVAILABLE' and public.is_scheduled_for_class(class_id))
);
create policy "piket tasks admin manage"
on public.piket_tasks for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "class members read task claims" on public.piket_task_claims;
drop policy if exists "piket claim owner or class staff read" on public.piket_task_claims;
create policy "piket claim owner or class staff read"
on public.piket_task_claims for select to authenticated
using (
  (user_id = auth.uid() and public.is_active_profile())
  or exists (
    select 1 from public.piket_tasks t
    where t.id = task_id and public.is_piket_staff(t.class_id)
  )
);

drop policy if exists "task owner and approver read submissions" on public.piket_submissions;
drop policy if exists "piket submission owner or class staff read" on public.piket_submissions;
create policy "piket submission owner or class staff read"
on public.piket_submissions for select to authenticated
using (
  (submitted_by = auth.uid() and public.is_active_profile())
  or exists (
    select 1 from public.piket_tasks t
    where t.id = task_id and public.is_piket_staff(t.class_id)
  )
);

drop policy if exists "class members read approvals" on public.piket_approvals;
drop policy if exists "piket approvals owner or class staff read" on public.piket_approvals;
create policy "piket approvals owner or class staff read"
on public.piket_approvals for select to authenticated
using (
  (reviewer_id = auth.uid() and public.is_active_profile())
  or exists (
    select 1 from public.piket_tasks t
    where t.id = task_id and (t.claimed_by = auth.uid() or public.is_piket_staff(t.class_id))
  )
);

drop policy if exists "owner and class admin read debts" on public.piket_debts;
drop policy if exists "piket debt owner or class staff read" on public.piket_debts;
create policy "piket debt owner or class staff read"
on public.piket_debts for select to authenticated
using (
  (responsible_user_id = auth.uid() and public.is_active_profile())
  or exists (
    select 1 from public.piket_tasks t
    where t.id = task_id and public.is_piket_staff(t.class_id)
  )
);

drop policy if exists "class members read task templates" on public.piket_task_templates;
drop policy if exists "piket template class read" on public.piket_task_templates;
drop policy if exists "piket templates admin manage" on public.piket_task_templates;
create policy "piket template class read"
on public.piket_task_templates for select to authenticated
using (public.is_class_member(class_id) or public.is_admin() or public.is_juri());
create policy "piket templates admin manage"
on public.piket_task_templates for all to authenticated
using (public.is_admin()) with check (public.is_admin());

alter table public.piket_checklist_templates enable row level security;
drop policy if exists "piket checklist class read" on public.piket_checklist_templates;
drop policy if exists "piket checklist admin manage" on public.piket_checklist_templates;
create policy "piket checklist class read"
on public.piket_checklist_templates for select to authenticated
using (public.is_class_member(class_id) or public.is_admin() or public.is_juri());
create policy "piket checklist admin manage"
on public.piket_checklist_templates for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin reads audit" on public.audit_logs;
drop policy if exists "append audit from active user" on public.audit_logs;
drop policy if exists "admin and juri read audit" on public.audit_logs;
create policy "admin and juri read audit"
on public.audit_logs for select to authenticated
using (public.is_admin() or public.is_juri());

drop policy if exists "user reads own notifications" on public.notifications;
drop policy if exists "notification owner admin or juri read" on public.notifications;
drop policy if exists "notifications admin manage" on public.notifications;
create policy "notification owner admin or juri read"
on public.notifications for select to authenticated
using (user_id = auth.uid() or public.is_admin() or public.is_juri());
create policy "notifications admin manage"
on public.notifications for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "app settings juri read" on public.app_settings;
create policy "app settings juri read"
on public.app_settings for select to authenticated
using (public.is_juri());

drop policy if exists "piket owner uploads own evidence" on storage.objects;
create policy "piket owner uploads own evidence"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'piket-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.piket_tasks t
    join public.profiles p on p.id = t.claimed_by
    where t.id::text = (storage.foldername(name))[3]
      and t.duty_date::text = (storage.foldername(name))[2]
      and t.claimed_by = auth.uid()
      and p.status = 'active' and p.role = 'siswa'
      and t.status in ('CLAIMED', 'IN_PROGRESS', 'REVISION_REQUIRED')
  )
);

drop policy if exists "piket owner and pj read evidence" on storage.objects;
drop policy if exists "piket owner class staff or juri read evidence" on storage.objects;
create policy "piket owner class staff or juri read evidence"
on storage.objects for select to authenticated
using (
  bucket_id = 'piket-photos'
  and (storage.foldername(name))[1] is not null
  and exists (
    select 1 from public.piket_tasks t
    where t.id::text = (storage.foldername(name))[3]
      and t.duty_date::text = (storage.foldername(name))[2]
      and (
        (t.claimed_by = auth.uid() and public.is_active_profile())
        or public.is_piket_staff(t.class_id)
      )
  )
);

drop policy if exists "piket owner deletes own unfinished evidence" on storage.objects;
create policy "piket owner deletes own unfinished evidence"
on storage.objects for delete to authenticated
using (
  bucket_id = 'piket-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.piket_tasks t
    where t.id::text = (storage.foldername(name))[3]
      and t.duty_date::text = (storage.foldername(name))[2]
      and t.claimed_by = auth.uid()
      and public.is_active_profile()
      and (select p.role = 'siswa' from public.profiles p where p.id = auth.uid())
      and t.status in ('CLAIMED', 'IN_PROGRESS', 'REVISION_REQUIRED')
  )
);

drop policy if exists "piket admin deletes evidence" on storage.objects;
create policy "piket admin deletes evidence"
on storage.objects for delete to authenticated
using (bucket_id = 'piket-photos' and public.is_admin());

create or replace function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  before_row jsonb;
  after_row jsonb;
  row_id text;
begin
  if TG_OP <> 'INSERT' then before_row := to_jsonb(OLD); end if;
  if TG_OP <> 'DELETE' then after_row := to_jsonb(NEW); end if;
  row_id := coalesce(after_row->>'id', before_row->>'id');
  if TG_TABLE_NAME = 'weekly_duty_schedule' then
    row_id := coalesce(after_row->>'class_id', before_row->>'class_id') || ':' ||
      coalesce(after_row->>'weekday', before_row->>'weekday') || ':' ||
      coalesce(after_row->>'roster_member_id', before_row->>'roster_member_id');
  end if;
  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values(
    auth.uid(),
    lower(TG_TABLE_NAME) || '.' || lower(TG_OP),
    TG_TABLE_NAME,
    row_id,
    jsonb_build_object('before', before_row, 'after', after_row)
  );
  if TG_OP = 'DELETE' then return OLD; end if;
  return NEW;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'classes', 'class_members', 'roster_members',
    'weekly_duty_schedule', 'duty_substitutions', 'piket_tasks',
    'piket_task_templates', 'piket_checklist_templates'
  ] loop
    execute format('drop trigger if exists audit_%I on public.%I', table_name, table_name);
    execute format(
      'create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.write_audit_log()',
      table_name, table_name
    );
  end loop;
end
$$;

revoke all on public.profiles, public.classes, public.class_members,
  public.roster_members, public.weekly_duty_schedule, public.duty_substitutions,
  public.piket_tasks, public.piket_task_claims, public.piket_submissions,
  public.piket_approvals, public.piket_debts, public.piket_task_templates,
  public.piket_checklist_templates, public.audit_logs, public.notifications,
  public.app_settings
from anon;

grant select on public.profiles, public.classes, public.class_members,
  public.roster_members, public.weekly_duty_schedule, public.duty_substitutions,
  public.piket_tasks, public.piket_task_claims, public.piket_submissions,
  public.piket_approvals, public.piket_debts, public.piket_task_templates,
  public.piket_checklist_templates, public.audit_logs, public.notifications,
  public.app_settings to authenticated;

grant insert, update on public.classes, public.class_members,
  public.roster_members, public.weekly_duty_schedule, public.duty_substitutions,
  public.piket_tasks, public.piket_task_templates, public.piket_checklist_templates
to authenticated;
grant delete on public.weekly_duty_schedule, public.duty_substitutions,
  public.piket_task_templates, public.piket_checklist_templates to authenticated;
grant select, update on public.profiles to authenticated;

revoke insert, update, delete on public.audit_logs, public.piket_task_claims,
  public.piket_submissions, public.piket_approvals, public.piket_debts,
  public.piket_qr_tokens, public.sensor_device_credentials, public.sensor_readings
from anon, authenticated;

revoke all on function public.create_piket_qr_token(uuid) from public, anon;
grant execute on function public.create_piket_qr_token(uuid) to authenticated;
revoke all on function public.submit_piket_task(uuid, text, text, text, text[]) from public, anon;
grant execute on function public.submit_piket_task(uuid, text, text, text, text[]) to authenticated;
revoke all on function public.admin_set_member_role(uuid, uuid, public.app_role) from public, anon;
grant execute on function public.admin_set_member_role(uuid, uuid, public.app_role) to authenticated;
revoke all on function public.admin_set_profile_status(uuid, text) from public, anon;
grant execute on function public.admin_set_profile_status(uuid, text) to authenticated;
revoke all on function public.admin_set_weekly_duty(uuid, smallint, uuid, boolean) from public, anon;
grant execute on function public.admin_set_weekly_duty(uuid, smallint, uuid, boolean) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.sensor_readings;
exception
  when duplicate_object then null;
  when undefined_object then
    raise notice 'Aktifkan Realtime pada tabel sensor_readings dari dashboard Supabase.';
end
$$;
