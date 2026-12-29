-- Store wastage: the storekeeper can record wastage of anything held in the store.
-- 1) Items for the store list: every active item with its stock in the store and its group, plus "made here" items the master assigned to the Store.
create or replace function public.store_wastage_items() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not has_role('owner','manager','store') then raise exception 'Only the store can do this.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'unit', x.unit, 'cost', x.cost, 'quick', x.quick, 'stock', x.stock, 'grp', x.grp) order by (coalesce(x.stock, 0) > 0.0001) desc, x.name)
    from (
      select it.id, it.name, it.unit, coalesce(nullif(it.last_cost, 0), 0) cost, it.quick_amounts quick,
             round(coalesce(b.bal, 0)::numeric, 3) stock, coalesce(g.name, 'Other') grp
        from items it
        left join item_groups g on g.id = it.group_id
        left join (select item_id, sum(case when to_location_id = 1 then qty else 0 end) - sum(case when from_location_id = 1 then qty else 0 end) bal from stock_ledger group by 1) b on b.item_id = it.id
       where it.active
      union all
      select it.id, w.name, w.unit, coalesce(nullif(it.last_cost, 0), 0), it.quick_amounts, null, 'Made here'
        from wm_items w join items it on it.id = w.item_id
       where w.src = 'made' and w.active and 1 = any(w.counters)
    ) x), '[]'::jsonb);
end $$;

-- 2) What the store recorded today (business day).
create or replace function public.store_wastage_today() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not has_role('owner','manager','store') then raise exception 'Only the store can do this.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(w.name, it.name), 'qty', wl.qty, 'unit', it.unit, 'reason', wl.reason, 'value', wl.value) order by wl.logged_at desc)
    from wastage_log wl join items it on it.id = wl.item_id left join wm_items w on w.item_id = wl.item_id
   where wl.location_id = 1 and wl.business_date = business_date(now())), '[]'::jsonb);
end $$;
revoke all on function public.store_wastage_items(), public.store_wastage_today() from public, anon;
grant execute on function public.store_wastage_items(), public.store_wastage_today() to authenticated;

-- 3) The Wastage master can now also give items to the Store.
create or replace function public.wm_list() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not has_role('owner','manager','store') then raise exception 'Only the owner, manager or store can see this.'; end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'src', w.src, 'item_id', w.item_id, 'unit', w.unit,
        'cost', case when w.src = 'made' then coalesce(it.last_cost, 0) else null end, 'counters', w.counters, 'on', w.active) order by w.active desc, w.name)
      from wm_items w join items it on it.id = w.item_id), '[]'::jsonb),
    'auto', coalesce((select jsonb_agg(jsonb_build_object('item_id', a.item_id, 'name', a.name, 'unit', a.unit, 'counters', a.counters) order by a.name)
      from (select it.id item_id, it.name, it.unit, array_agg(distinct x.loc order by x.loc) counters
              from (select il.item_id, il.location_id loc from item_locations il
                    union select isl.item_id, i.to_location_id from issues i join issue_lines isl on isl.issue_id = i.id where i.status <> 'cancelled' and i.issued_at > now() - interval '45 days') x
              join items it on it.id = x.item_id and it.active
              join locations l on l.id = x.loc and l.kind = 'department' and l.active and l.id <> 22
             where not exists (select 1 from wm_items w where w.item_id = it.id)
             group by it.id, it.name, it.unit) a), '[]'::jsonb),
    'counters', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by (l.id = 1) desc, l.sort, l.id) from locations l where (l.kind = 'department' and l.active and l.id <> 22) or l.id = 1), '[]'::jsonb));
end $$;

do $$
declare d text;
begin
  select pg_get_functiondef('public.wm_save(integer,text,text,integer,text,numeric,smallint[])'::regprocedure) into d;
  execute replace(d, E'where kind = ''department'' and active)', E'where (kind = ''department'' and active) or id = 1)');
end $$;
