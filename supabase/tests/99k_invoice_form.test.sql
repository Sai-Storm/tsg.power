-- The invoice form (admin, finance and staff): the invoice is saved with its
-- amounts, then the money received is saved as a payment; outstanding follows.
do $$
declare
  v_user text; v_id uuid; v_row record; v_customer uuid; v_job uuid;
begin
  select id into v_customer from public.customers where deleted_at is null limit 1;
  select id into v_job from public.jobs where deleted_at is null limit 1;
  foreach v_user in array array['a1', 'f1', 'b1'] loop
    perform tests.login(('00000000-0000-0000-0000-0000000000' || v_user)::uuid);
    set local role authenticated;
    insert into public.invoices (customer_id, job_id, date, items, subtotal, additional_charges, discount, total, status)
    values (v_customer, v_job, '2026-12-20', '[{"description":"Service charges","qty":1,"unit_price":100000}]', 100000, 5000, 5000, 100000, 'Issued')
    returning id into v_id;
    perform public.record_invoice_payment(v_id, '{"amount":40000,"date":"2026-12-20","method":"Cash"}');
    select outstanding_value, status into v_row from public.v_invoices where id = v_id;
    perform tests.eq(v_user || ': outstanding after the first payment', v_row.outstanding_value::text, '60000.00');
    perform tests.eq(v_user || ': status follows', v_row.status, 'Partially paid');
    perform public.record_invoice_payment(v_id, '{"amount":60000,"date":"2026-12-20","method":"Cash"}');
    select outstanding_value, status into v_row from public.v_invoices where id = v_id;
    perform tests.eq(v_user || ': paid in full', v_row.status || ' ' || v_row.outstanding_value, 'Paid 0.00');
    reset role;
  end loop;
end $$;
