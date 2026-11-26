begin;

drop policy if exists "roster own or class staff read" on public.roster_members;
drop policy if exists "roster active class members read" on public.roster_members;
create policy "roster active class members read"
on public.roster_members for select to authenticated
using (
  public.is_class_member(class_id)
  or public.is_piket_staff(class_id)
);

drop policy if exists "schedule own or class staff read" on public.weekly_duty_schedule;
drop policy if exists "schedule active class members read" on public.weekly_duty_schedule;
create policy "schedule active class members read"
on public.weekly_duty_schedule for select to authenticated
using (
  public.is_class_member(class_id)
  or public.is_piket_staff(class_id)
);

commit;
