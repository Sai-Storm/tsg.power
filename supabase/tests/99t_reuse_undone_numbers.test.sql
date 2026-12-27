-- ============================================================================
-- A number in the recycle bin can be used again; one in use cannot.
-- Runs after 10_ - 99s_.
-- ============================================================================
insert into public.jobs (number, title) values ('OLD-JOB-1', 'First');
update public.jobs set deleted_at = now() where number = 'OLD-JOB-1';
insert into public.jobs (number, title) values ('OLD-JOB-1', 'Again');
select tests.eq('a deleted job number can be entered again', (select count(*) from public.jobs where number = 'OLD-JOB-1'), 2::bigint);
do $$ begin
  insert into public.jobs (number, title) values ('OLD-JOB-1', 'Twice');
  raise exception 'a number in use was accepted twice';
exception when unique_violation then null; end $$;
do $$ begin
  update public.jobs set deleted_at = null where number = 'OLD-JOB-1' and title = 'First';
  raise exception 'a restore made a double number';
exception when unique_violation then null; end $$;

insert into public.invoices (number, date, total) values ('OLD-INV-1', '2024-01-05', 10);
select tests.eq('an old invoice keeps its number', (select number || ' ' || status from public.invoices where number = 'OLD-INV-1'), 'OLD-INV-1 Draft');

-- the next employee ID is already taken by an old record
do $$
declare v_next text;
begin
  insert into public.staff (name) values ('Id Test One') returning employee_id into v_next;
  insert into public.staff (name, employee_id) values ('Id Test Old', 'ST-' || lpad((substr(v_next, 4)::int + 1)::text, 4, '0'));
  insert into public.staff (name) values ('Id Test Two');
end $$;
select tests.eq('new staff get a free employee ID', (select count(distinct employee_id) from public.staff where name like 'Id Test %'), 3::bigint);
