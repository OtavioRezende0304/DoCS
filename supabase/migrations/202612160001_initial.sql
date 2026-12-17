create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text,
  timezone text not null default 'America/Sao_Paulo',
  send_time time not null default '08:00',
  global_milestones integer[] not null default '{30,15,7,1,0}',
  channels text[] not null default '{push}',
  quiet_hours jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  nickname text not null,
  plate text,
  type text not null check (type in ('carro','moto','caminhao','outro')),
  brand text,
  model text,
  year integer,
  current_km integer,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.document_types (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  name text not null,
  icon text,
  default_milestones integer[] not null,
  expires_by_km boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.deadlines (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  type_id uuid not null references public.document_types(id),
  title text,
  due_date date,
  due_km integer,
  value numeric(12,2),
  observation text,
  own_milestones integer[],
  snoozed_until date,
  status text not null default 'ativo' check (status in ('ativo','renovado','arquivado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.deadline_history (
  id uuid primary key default gen_random_uuid(),
  deadline_id uuid not null references public.deadlines(id) on delete cascade,
  previous_due_date date,
  renewed_at date not null,
  value_paid numeric(12,2),
  attachment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  device_name text,
  last_success_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, endpoint)
);

create table if not exists public.notification_log (
  id uuid primary key default gen_random_uuid(),
  deadline_id uuid not null references public.deadlines(id) on delete cascade,
  milestone integer not null,
  channel text not null,
  sent_at timestamptz not null default now(),
  due_date date not null,
  result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (deadline_id, due_date, milestone, channel)
);

alter table public.users enable row level security;
alter table public.vehicles enable row level security;
alter table public.document_types enable row level security;
alter table public.deadlines enable row level security;
alter table public.deadline_history enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_log enable row level security;

create policy "users own profile" on public.users for all using (id = auth.uid()) with check (id = auth.uid());
create policy "vehicles belong to user" on public.vehicles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "document types visible" on public.document_types for all using (user_id is null or user_id = auth.uid()) with check (user_id = auth.uid());
create policy "deadlines belong to user" on public.deadlines for all using (
  exists (select 1 from public.vehicles v where v.id = vehicle_id and v.user_id = auth.uid())
) with check (
  exists (select 1 from public.vehicles v where v.id = vehicle_id and v.user_id = auth.uid())
);
create policy "history belongs to user" on public.deadline_history for all using (
  exists (
    select 1 from public.deadlines d join public.vehicles v on v.id = d.vehicle_id
    where d.id = deadline_id and v.user_id = auth.uid()
  )
) with check (
  exists (
    select 1 from public.deadlines d join public.vehicles v on v.id = d.vehicle_id
    where d.id = deadline_id and v.user_id = auth.uid()
  )
);
create policy "subscriptions belong to user" on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "logs belong to user" on public.notification_log for all using (
  exists (
    select 1 from public.deadlines d join public.vehicles v on v.id = d.vehicle_id
    where d.id = deadline_id and v.user_id = auth.uid()
  )
) with check (
  exists (
    select 1 from public.deadlines d join public.vehicles v on v.id = d.vehicle_id
    where d.id = deadline_id and v.user_id = auth.uid()
  )
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.users (id, email, name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', new.email))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

insert into public.document_types (name, icon, default_milestones)
values
  ('Licenciamento', 'calendar', '{30,15,7,1,0}'),
  ('IPVA', 'receipt', '{30,15,7,1,0}'),
  ('Seguro', 'shield', '{30,15,7,1,0}'),
  ('Tag de pedágio', 'tag', '{30,7,0}'),
  ('CNH', 'id-card', '{90,60,30,7}'),
  ('Exame toxicológico', 'flask', '{90,60,30,7}'),
  ('Revisão e óleo', 'wrench', '{15,7}'),
  ('Extintor', 'fire', '{30,7}'),
  ('Multa', 'gavel', '{10,3,1,0}'),
  ('Outros', 'dots', '{30,7,0}')
on conflict do nothing;

insert into storage.buckets (id, name, public, file_size_limit)
values ('deadline-attachments', 'deadline-attachments', false, 10485760)
on conflict (id) do nothing;

create policy "users manage own deadline attachments"
on storage.objects for all
using (
  bucket_id = 'deadline-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'deadline-attachments'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create table if not exists public.drivers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  cnh_category text,
  cnh_expiry date,
  toxicology_expiry date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.vehicle_members (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('dono','gestor','motorista')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (vehicle_id, user_id)
);

alter table public.drivers enable row level security;
alter table public.vehicle_members enable row level security;

create policy "drivers belong to user" on public.drivers for all
using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "vehicle members visible to members" on public.vehicle_members for select
using (user_id = auth.uid());

create policy "vehicles shared with members" on public.vehicles for select
using (
  exists (
    select 1 from public.vehicle_members member
    where member.vehicle_id = vehicles.id
      and member.user_id = auth.uid()
  )
);
