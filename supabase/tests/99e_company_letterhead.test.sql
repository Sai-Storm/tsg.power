-- ============================================================================
-- Letterhead / company details for printed documents (admin a1, staff b1).
-- ============================================================================
select tests.eq('letterhead name is filled with what the documents showed',
  (select value from public.settings where key = 'company_header_name'), 'TSG POWER');
select tests.eq('empty address is filled with the printed address',
  (select value from public.settings where key = 'company_address'), 'No(1956B), Aung Thukha St, 14/Na Gyi Qtr, Shwe Pyi Thar Tsp, Yangon.');
select tests.eq('empty phone is filled with the printed numbers',
  (select value from public.settings where key = 'company_phone'), '09 420164696, 09 448001713, 09 457187767, 09 760999972');
select tests.eq('an existing company name is kept',
  (select value from public.settings where key = 'company_name'), 'TSG Power Engineering Co., Ltd.');
select tests.eq('three bank accounts are stored',
  (select jsonb_array_length(value::jsonb) from public.settings where key = 'company_bank_accounts'), 3);

-- Everyone can read them (needed to print); only the admin can change them
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff can read the letterhead', (select value from public.settings where key = 'company_email'), 'tsgpower3@gmail.com');
select tests.throws('staff cannot change the letterhead',
  $q$do $d$ begin update public.settings set value = 'x' where key = 'company_phone'; if not found then raise exception 'permission denied (no rows)'; end if; end $d$$q$, 'permission denied');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
update public.settings set value = '09 111 222' where key = 'company_phone';
reset role;
select tests.eq('the admin can change the phone numbers', (select value from public.settings where key = 'company_phone'), '09 111 222');

select tests.ok('schema version', public.schema_version() >= '20261229000000');
