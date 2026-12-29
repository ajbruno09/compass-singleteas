-- LPG is ordered in cylinders (1, 2, 3). Kg is only the stored base unit (19 kg = 1 cylinder) and is used for stock and costing.
-- 1) The base unit was wrongly labelled "cyl" although every stored quantity is kg.
update public.items set unit = 'kg' where id = 658 and unit = 'cyl';
-- 2) A 10x decimal slip on one December order rate.
update public.po_lines set unit_rate = 157.8947 where item_id = 658 and unit_rate = 15.7895;

-- 3) Cylinders already ordered and not yet received.
create or replace function public.lpg_on_order() returns numeric
language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(greatest(0, pl.qty - coalesce((select sum(gl.qty_received) from goods_receipts g join grn_lines gl on gl.grn_id = g.id where g.po_id = po.id and gl.item_id = 658), 0))), 0) / 19.0
  from purchase_orders po join po_lines pl on pl.po_id = po.id
  where po.status = 'sent' and pl.item_id = 658
$$;

-- 4) At most 3 cylinders on order at any time.
create or replace function public.lpg_cap_check(p_item integer, p_qty_kg numeric) returns void
language plpgsql stable security definer set search_path to 'public' as $$
declare v_new numeric; v_on numeric;
begin
  if p_item <> 658 or coalesce(p_qty_kg, 0) <= 0 then return; end if;
  v_new := p_qty_kg / 19.0; v_on := public.lpg_on_order();
  if v_new > 3.0001 then raise exception 'You can order at most 3 cylinders.'; end if;
  if v_on + v_new > 3.0001 then
    raise exception '% cylinder% already on order. You can only have 3 cylinders on order at a time.', round(v_on, 1), case when round(v_on, 1) = 1 then ' is' else 's are' end;
  end if;
end $$;

create or replace function public.lpg_cap_check_lines(p_lines jsonb) returns void
language plpgsql stable security definer set search_path to 'public' as $$
declare v numeric;
begin
  select coalesce(sum((x->>'qty')::numeric), 0) into v from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x where (x->>'item_id')::int = 658;
  perform public.lpg_cap_check(658, v);
end $$;
revoke all on function public.lpg_on_order(), public.lpg_cap_check(integer, numeric), public.lpg_cap_check_lines(jsonb) from public, anon;
grant execute on function public.lpg_on_order(), public.lpg_cap_check(integer, numeric), public.lpg_cap_check_lines(jsonb) to authenticated;

-- 5) Add the check at the start of the three places a cylinder quantity can be entered.
do $$
declare d text;
begin
  select pg_get_functiondef('public.set_indent_line(uuid,integer,numeric,text,entry_method)'::regprocedure) into d;
  if d not like '%lpg_cap_check%' then execute replace(d, E'begin\n', E'begin\n  perform public.lpg_cap_check(p_item_id, p_qty);\n'); end if;
  select pg_get_functiondef('public.store_edit_indent_line(uuid,integer,numeric,text)'::regprocedure) into d;
  if d not like '%lpg_cap_check%' then execute replace(d, E'begin\n', E'begin\n  perform public.lpg_cap_check(p_item_id, p_qty);\n'); end if;
  select pg_get_functiondef('public.create_po(uuid,date,date,text,boolean,text,text,jsonb)'::regprocedure) into d;
  if d not like '%lpg_cap_check%' then execute replace(d, E'begin\n', E'begin\n  perform public.lpg_cap_check_lines(p_lines);\n'); end if;
end $$;
