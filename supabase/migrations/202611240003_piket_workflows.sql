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
