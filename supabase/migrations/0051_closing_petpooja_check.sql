-- Petpooja's own day summary (from the 3 AM email) shown beside the closing user's entries.
create or replace function public.closing_petpooja(p_date date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.pos_day_summary; w text;
begin
  if not public.has_role('owner','manager','accounts') then raise exception 'Not allowed'; end if;
  select * into s from public.pos_day_summary where business_date = p_date;
  if s.business_date is null then return null; end if;
  w := substring(s.raw from 'Withdrawal Summary\n[^\n]*\n[^\n]*\n[^\n]*\n([0-9,\.]+)');
  return jsonb_build_object(
    'orders', s.orders, 'sub_total', s.sub_total, 'discount', s.discount, 'container_charge', s.container_charge,
    'cgst', s.cgst, 'sgst', s.sgst, 'round_off', s.round_off, 'grand_total', s.grand_total, 'net_sales', s.net_sales,
    'payments', s.payments, 'checks_out', s.checks_out, 'received_at', s.updated_at,
    'withdrawal', nullif(replace(coalesce(w,''), ',', ''), '')::numeric);
end $$;
revoke all on function public.closing_petpooja(date) from public, anon;
grant execute on function public.closing_petpooja(date) to authenticated;
