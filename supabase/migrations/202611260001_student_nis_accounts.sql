-- ECOBINSMART V2: NIS-based student identities and admin-controlled names.
-- Apply AFTER migrations 001..005. Does not alter ESP32/Firebase telemetry.

begin;

alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

create table if not exists public.student_accounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  nis text not null unique check (nis ~ '^[0-9]{6,20}$'),
  gender text not null check (gender in ('L', 'P')),
  class_id uuid not null references public.classes(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_student_accounts_class on public.student_accounts(class_id);

alter table public.student_accounts enable row level security;

revoke all on public.student_accounts from public, anon, authenticated;
grant select on public.student_accounts to authenticated;

drop policy if exists "student reads own account identity" on public.student_accounts;
create policy "student reads own account identity"
on public.student_accounts for select
to authenticated
using (user_id = auth.uid() or public.is_admin());

-- Student names are immutable to the account owner. Admin changes go through RPC.
revoke update on public.profiles from anon, authenticated;
revoke update (display_name) on public.profiles from anon, authenticated;

drop policy if exists "profiles owner updates display name" on public.profiles;

create or replace function public.admin_update_student_name(
  target_user_id uuid,
  target_display_name text
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  target_profile public.profiles;
  clean_name text := btrim(target_display_name);
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;
  if clean_name is null or char_length(clean_name) not between 1 and 80 then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;

  select * into target_profile
  from public.profiles
  where id = target_user_id
  for update;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  if target_profile.roster_member_id is not null then
    update public.roster_members
    set display_name = clean_name
    where id = target_profile.roster_member_id;
  end if;

  update public.profiles
  set display_name = clean_name
  where id = target_user_id
  returning * into target_profile;

  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values (
    auth.uid(),
    'account.student_name_changed',
    'profile',
    target_user_id::text,
    jsonb_build_object('display_name', clean_name)
  );

  return target_profile;
end;
$$;

revoke all on function public.admin_update_student_name(uuid, text) from public, anon;
grant execute on function public.admin_update_student_name(uuid, text) to authenticated;

-- First-login password update is handled by the trusted Supabase Edge Function
-- `change-initial-password`. Do not expose a client-callable RPC that can clear
-- this flag without actually updating the Auth password.

create or replace function public.admin_require_password_change(target_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'ADMIN_REQUIRED';
  end if;

  update public.profiles
  set must_change_password = true,
      updated_at = now()
  where id = target_user_id;

  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  insert into public.audit_logs(actor_id, action, object_type, object_id)
  values(auth.uid(), 'account.password_change_required', 'profile', target_user_id::text);

  return true;
end;
$$;

revoke all on function public.admin_require_password_change(uuid) from public, anon;
grant execute on function public.admin_require_password_change(uuid) to authenticated;

comment on table public.student_accounts is
  'Identitas siswa privat. NIS hanya dapat dibaca pemilik akun dan admin; jangan diekspor ke bundle publik.';
comment on column public.profiles.must_change_password is
  'True untuk akun yang masih memakai password awal bersama; wajib diganti saat login pertama.';

commit;
