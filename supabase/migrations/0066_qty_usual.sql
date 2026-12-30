-- What is a usual amount for each item? The app compares typed amounts with this
-- and asks "is this right?" when a number is far too high (100 kg instead of 100 g).
create or replace function public.qty_usual()
returns jsonb language sql stable security definer set search_path = public as $$
  with iss as (
    select item_id, qty, row_number() over (partition by item_id order by occurred_at desc) rn
    from stock_ledger where movement = 'issue' and doc_type = 'issue' and qty > 0),
  buy as (
    select item_id, qty, row_number() over (partition by item_id order by occurred_at desc) rn
    from stock_ledger where movement = 'purchase' and doc_type = 'grn' and qty > 0),
  i30 as (select item_id, percentile_cont(0.5) within group (order by qty) m, count(*) n from iss where rn <= 30 group by item_id),
  b30 as (select item_id, percentile_cont(0.5) within group (order by qty) m, count(*) n from buy where rn <= 30 group by item_id),
  stk as (select item_id, sum(case when to_location_id = 1 then qty else 0 end) - sum(case when from_location_id = 1 then qty else 0 end) bal from stock_ledger group by item_id)
  select coalesce(jsonb_object_agg(it.id::text, jsonb_build_object(
      'nm', it.name, 'u', it.unit,
      'mi', round(i30.m::numeric, 4), 'ni', coalesce(i30.n, 0),
      'mb', round(b30.m::numeric, 4), 'nb', coalesce(b30.n, 0),
      'stock', round(coalesce(stk.bal, 0)::numeric, 3))), '{}'::jsonb)
  from items it
  left join i30 on i30.item_id = it.id
  left join b30 on b30.item_id = it.id
  left join stk on stk.item_id = it.id
  where it.active;
$$;
revoke all on function public.qty_usual() from public, anon;
grant execute on function public.qty_usual() to authenticated;
