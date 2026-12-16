-- Owner dashboard sales chart: one call returns every day of sales (all counters and each counter),
-- Cakes By M pastry sales, and the fixed monthly costs, so the chart can show any month, year to date and break even.
create or replace function public.sales_chart() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare ms date := date_trunc('month', business_date(now()))::date; fixed numeric;
begin
  if not has_role('owner') then raise exception 'Not allowed'; end if;
  select coalesce(sum(coalesce(a.amount, c.amount * case c.frequency when 'quarterly' then 1.0/3 when 'yearly' then 1.0/12 else 1 end)), 0)
    into fixed from monthly_costs c left join monthly_cost_actuals a on a.cost_id = c.id and a.month = ms where c.active;
  return jsonb_build_object(
    'fixed', fixed,
    'days', coalesce((select jsonb_agg(jsonb_build_object('d', d.business_date, 'a',
              case when s.business_date is not null then s.grand_total - coalesce(s.cgst,0) - coalesce(s.sgst,0) else d.net_total end) order by d.business_date)
            from pos_days d left join pos_day_summary s on s.business_date = d.business_date where d.net_total > 0), '[]'::jsonb),
    'loc', coalesce((select jsonb_agg(jsonb_build_object('d', business_date, 'l', location_id, 'a', amount) order by business_date) from daily_sales where amount > 0), '[]'::jsonb),
    'cakes', coalesce((select jsonb_agg(jsonb_build_object('d', x.business_date, 'p', x.p) order by x.business_date)
            from (select d.business_date, sum(d.net) p from pos_daily d join pos_group_map m on m.group_name = d.group_name where m.bucket = 'cakes_by_m' group by 1) x), '[]'::jsonb));
end $$;
revoke all on function public.sales_chart() from public;
grant execute on function public.sales_chart() to authenticated;
