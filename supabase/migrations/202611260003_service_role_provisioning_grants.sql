begin;

grant select on public.classes to service_role;

grant select, insert, update on
  public.profiles,
  public.roster_members,
  public.student_accounts,
  public.class_members
to service_role;

commit;
