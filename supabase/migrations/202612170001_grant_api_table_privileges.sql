grant usage on schema public to anon, authenticated, service_role;

grant select on table public.document_types to anon;

grant select, insert, update, delete on table
  public.users,
  public.vehicles,
  public.document_types,
  public.deadlines,
  public.deadline_history,
  public.push_subscriptions,
  public.notification_log,
  public.drivers,
  public.vehicle_members
to authenticated, service_role;
