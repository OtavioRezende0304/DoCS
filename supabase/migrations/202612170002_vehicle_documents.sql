create table if not exists public.vehicle_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  name text not null,
  category text not null default 'outros',
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null default 0,
  created_at timestamptz not null default now()
);

alter table public.vehicle_documents enable row level security;

create policy "vehicle documents belong to owner" on public.vehicle_documents
for all
using (
  user_id = auth.uid()
  or exists (
    select 1
    from public.vehicle_members member
    where member.vehicle_id = vehicle_documents.vehicle_id
      and member.user_id = auth.uid()
  )
)
with check (user_id = auth.uid());

grant select, insert, update, delete on table public.vehicle_documents
to authenticated, service_role;
