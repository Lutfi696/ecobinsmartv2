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
