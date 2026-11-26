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
