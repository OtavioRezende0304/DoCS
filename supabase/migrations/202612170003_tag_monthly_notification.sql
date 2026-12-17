update public.document_types
set default_milestones = '{30}',
    updated_at = now()
where name = 'Tag de pedágio';

update public.deadlines deadline
set own_milestones = '{30}',
    updated_at = now()
where exists (
  select 1
  from public.document_types document_type
  where document_type.id = deadline.type_id
    and document_type.name = 'Tag de pedágio'
);
