-- ============================================================================
-- Petty cash: the administrator can check their own claims, and claim vouchers
-- are private files (only the owner and admin/finance open them).
-- ============================================================================

-- 1. Checking a claim --------------------------------------------------------------
create or replace function public.review_petty_cash_claim(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_row public.petty_cash_claims;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_finance() then raise exception 'Only the administrator or finance checks claims' using errcode = '42501'; end if;
  select * into v_row from public.petty_cash_claims where id = p_id for update;
  if not found then raise exception 'Claim not found'; end if;
  if v_row.status <> 'Submitted' then raise exception 'This claim is already %', lower(v_row.status); end if;
  -- A second person checks a claim. Finance cannot check their own claims; the
  -- administrator can (in a small company there may be no one else to do it).
  if not public.is_admin() and v_row.staff_id in (select public.my_staff_ids()) then
    raise exception 'You cannot approve your own claim: the administrator checks it' using errcode = '42501';
  end if;
  if not p_approve and v_note is null then raise exception 'Write why the claim is rejected'; end if;
  update public.petty_cash_claims set status = case when p_approve then 'Approved' else 'Rejected' end,
    review_note = v_note, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where id = p_id returning * into v_row;
  perform public.notify_staff(v_row.staff_id,
    'Petty cash claim ' || case when p_approve then 'approved' else 'rejected' end || ' · ' || v_row.number,
    'MMK ' || to_char(v_row.amount, 'FM999,999,999,990') || coalesce(' – ' || v_note, '')
      || case when p_approve then '. It will be repaid to you.' else '' end, 'Petty cash');
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.review_petty_cash_claim(uuid, boolean, text) from public, anon;
grant execute on function public.review_petty_cash_claim(uuid, boolean, text) to authenticated;

-- 2. Petty cash vouchers are private, like expense receipts -----------------------------
create or replace function public.is_private_attachment(p_name text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.expenses e
                 where strpos(coalesce(e.receipt_file, ''), p_name) > 0
                    or exists (select 1 from unnest(coalesce(e.receipt_files, '{}')) f where strpos(f, p_name) > 0))
      or exists (select 1 from public.cash_entries c where strpos(coalesce(c.attachment, ''), p_name) > 0)
      or exists (select 1 from public.petty_cash_claims k, jsonb_array_elements_text(coalesce(k.vouchers, '[]'::jsonb)) v
                 where strpos(v, p_name) > 0);
$$;
grant execute on function public.is_private_attachment(text) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231500000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
