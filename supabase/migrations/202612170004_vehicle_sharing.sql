create policy "owners manage vehicle members" on public.vehicle_members
for all
using (
  exists (
    select 1
    from public.vehicles vehicle
    where vehicle.id = vehicle_members.vehicle_id
      and vehicle.user_id = auth.uid()
  )
)
with check (
  exists (
    select 1
    from public.vehicles vehicle
    where vehicle.id = vehicle_members.vehicle_id
      and vehicle.user_id = auth.uid()
  )
);

create policy "shared deadlines visible" on public.deadlines
for select
using (
  exists (
    select 1
    from public.vehicles vehicle
    join public.vehicle_members member on member.vehicle_id = vehicle.id
    where vehicle.id = deadlines.vehicle_id
      and member.user_id = auth.uid()
  )
);

create policy "shared deadlines editable" on public.deadlines
for all
using (
  exists (
    select 1
    from public.vehicles vehicle
    join public.vehicle_members member on member.vehicle_id = vehicle.id
    where vehicle.id = deadlines.vehicle_id
      and member.user_id = auth.uid()
      and member.role in ('dono', 'gestor')
  )
)
with check (
  exists (
    select 1
    from public.vehicles vehicle
    join public.vehicle_members member on member.vehicle_id = vehicle.id
    where vehicle.id = deadlines.vehicle_id
      and member.user_id = auth.uid()
      and member.role in ('dono', 'gestor')
  )
);

create policy "shared history visible" on public.deadline_history
for select
using (
  exists (
    select 1
    from public.deadlines deadline
    join public.vehicles vehicle on vehicle.id = deadline.vehicle_id
    join public.vehicle_members member on member.vehicle_id = vehicle.id
    where deadline.id = deadline_history.deadline_id
      and member.user_id = auth.uid()
  )
);

create or replace function public.share_vehicle_by_email(
  p_vehicle_id uuid,
  p_email text,
  p_role text default 'gestor'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_user uuid;
  v_member uuid;
begin
  if p_role not in ('dono', 'gestor', 'motorista') then
    raise exception 'Função de acesso inválida';
  end if;

  select user_id into v_owner
  from public.vehicles
  where id = p_vehicle_id;

  if v_owner is null or v_owner <> auth.uid() then
    raise exception 'Somente o responsável pelo veículo pode compartilhar';
  end if;

  select id into v_user
  from public.users
  where lower(email) = lower(trim(p_email));

  if v_user is null then
    raise exception 'A pessoa ainda não possui conta no app';
  end if;

  insert into public.vehicle_members (vehicle_id, user_id, role)
  values (p_vehicle_id, v_user, p_role)
  on conflict (vehicle_id, user_id)
  do update set role = excluded.role, updated_at = now()
  returning id into v_member;

  return v_member;
end;
$$;

revoke all on function public.share_vehicle_by_email(uuid, text, text) from public;
grant execute on function public.share_vehicle_by_email(uuid, text, text) to authenticated;

grant select, insert, update, delete on table public.vehicle_members to authenticated;

do $$
begin
  begin
    alter publication supabase_realtime add table public.vehicles;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.deadlines;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.drivers;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.vehicle_documents;
  exception when duplicate_object then null;
  end;
end;
$$;
