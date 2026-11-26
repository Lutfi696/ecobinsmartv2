create table if not exists public.school_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 2000),
  category text not null default 'Umum'
    check (char_length(category) between 1 and 40),
  status text not null default 'active'
    check (status in ('active', 'archived')),
  published_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_school_announcements_active
  on public.school_announcements(status, published_at desc);

alter table public.school_announcements enable row level security;

drop policy if exists "announcements active read" on public.school_announcements;
create policy "announcements active read"
on public.school_announcements for select to authenticated
using (
  status = 'active'
  or exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.status = 'active'
      and p.role = 'admin'
  )
);

drop policy if exists "announcement publishers manage" on public.school_announcements;
create policy "announcement publishers manage"
on public.school_announcements for all to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.status = 'active'
      and p.role in ('admin', 'pj')
      and exists (
        select 1 from public.role_permissions rp
        where rp.role = p.role
          and rp.permission_code = 'content.publish'
      )
  )
)
with check (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.status = 'active'
      and p.role in ('admin', 'pj')
      and exists (
        select 1 from public.role_permissions rp
        where rp.role = p.role
          and rp.permission_code = 'content.publish'
      )
  )
);

drop policy if exists "notification owner updates read status" on public.notifications;
create policy "notification owner updates read status"
on public.notifications for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create or replace function public.publish_school_announcement(
  p_title text,
  p_body text,
  p_category text default 'Umum'
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.status = 'active'
      and p.role in ('admin', 'pj')
  ) then
    raise exception 'TIDAK_BERHAK_MEMBUAT_PENGUMUMAN';
  end if;

  if char_length(coalesce(p_title, '')) not between 1 and 120
    or char_length(coalesce(p_body, '')) not between 1 and 2000 then
    raise exception 'Judul atau isi pengumuman tidak valid';
  end if;

  insert into public.school_announcements(title, body, category, status, published_at, created_by)
  values (btrim(p_title), btrim(p_body), coalesce(nullif(btrim(p_category), ''), 'Umum'), 'active', now(), auth.uid())
  returning id into v_id;

  insert into public.notifications(user_id, title, message, type)
  select p.id,
         btrim(p_title),
         btrim(p_body),
         'announcement'
  from public.profiles p
  where p.status = 'active';

  insert into public.audit_logs(actor_id, action, object_type, object_id, changes)
  values (auth.uid(), 'announcement.publish', 'school_announcement', v_id::text,
          jsonb_build_object('title', p_title, 'category', p_category));

  return v_id;
end;
$$;

revoke all on function public.publish_school_announcement(text, text, text) from public;
grant execute on function public.publish_school_announcement(text, text, text) to authenticated;
