-- ============================================================================
-- Letterhead and company details for printed documents, editable by the admin
-- ============================================================================
-- Every PDF (invoices, quotations, service reports, statements, table exports,
-- ID cards) used fixed company details. They are now settings the admin edits
-- in Settings > Company & lists. This fills them with the details printed until
-- now, so nothing changes until the admin edits them. An empty value leaves
-- that line off the documents.
-- ============================================================================

insert into public.settings (key, label, value) values
  ('company_header_name', 'Letterhead: company name', 'TSG POWER'),
  ('company_header_subtitle', 'Letterhead: second line', 'Engineering Co.,Ltd.'),
  ('company_signatory_name', 'Signatory name', 'Tin San'),
  ('company_signatory_title', 'Signatory title', 'Service Manager'),
  ('company_bank_accounts', 'Bank accounts on invoices',
   '[{"bank":"AYA","type":"Special","account":"40041890909","name":"TSG Power Engineering Co.,Ltd."},'
   '{"bank":"KBZ","type":"Special","account":"219 511 999 020 13501","name":"Daw Aye Nandar Tun"},'
   '{"bank":"KBZ","type":"K PAY","account":"09 420164696","name":"U Ngwe Phyo"}]')
on conflict (key) do nothing;

-- The general company settings existed but were never printed: fill the empty ones
-- with what the documents showed.
insert into public.settings (key, label, value) values
  ('company_name', 'Company legal name', 'TSG Power Engineering Co.,Ltd.'),
  ('company_address', 'Company address', 'No(1956B), Aung Thukha St, 14/Na Gyi Qtr, Shwe Pyi Thar Tsp, Yangon.'),
  ('company_phone', 'Company phone numbers', '09 420164696, 09 448001713, 09 457187767, 09 760999972'),
  ('company_email', 'Company email', 'tsgpower3@gmail.com')
on conflict (key) do update set value = excluded.value, label = excluded.label
  where coalesce(trim(public.settings.value), '') = '';

update public.settings set label = 'Company legal name' where key = 'company_name';
update public.settings set label = 'Company phone numbers' where key = 'company_phone';

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261229000000'::text $$;
