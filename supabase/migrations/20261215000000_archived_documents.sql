-- ============================================================================
-- Old-data archive: uploaded PDFs and imported Excel files
-- ============================================================================
-- Finance and Admin can upload old paper records (scanned PDFs) and the Excel
-- files they imported, so the original source stays in the ERP next to the
-- records created from it. Files live in the 'attachments' storage bucket;
-- this table keeps what each file is.
--   Finance / Admin  list, upload and edit
--   Admin            delete

create table if not exists public.archived_documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'Other',
  module text,
  document_date date,
  reference text,
  notes text,
  file_url text not null,
  file_name text,
  file_type text,
  file_size bigint,
  source text not null default 'Upload' check (source in ('Upload', 'Excel import')),
  import_summary jsonb,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists archived_documents_created_at_idx on public.archived_documents (created_at desc);
create index if not exists archived_documents_category_idx on public.archived_documents (category);

alter table public.archived_documents enable row level security;

drop policy if exists archived_documents_read on public.archived_documents;
create policy archived_documents_read on public.archived_documents
  for select to authenticated using (public.is_finance());

drop policy if exists archived_documents_insert on public.archived_documents;
create policy archived_documents_insert on public.archived_documents
  for insert to authenticated with check (public.is_finance() and created_by = auth.uid());

drop policy if exists archived_documents_update on public.archived_documents;
create policy archived_documents_update on public.archived_documents
  for update to authenticated using (public.is_finance()) with check (public.is_finance());

drop policy if exists archived_documents_delete on public.archived_documents;
create policy archived_documents_delete on public.archived_documents
  for delete to authenticated using (public.is_admin());

grant select, insert, update, delete on public.archived_documents to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261215000000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;
