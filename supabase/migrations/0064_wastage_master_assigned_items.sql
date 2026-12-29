-- The wastage master now also lists every item already assigned to a counter (or issued to it in the last 45 days).
-- An item that is on the master follows the master. An item that is not follows its counter assignment.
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
    'counters', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.sort, l.id) from locations l where l.kind = 'department' and l.active and l.id <> 22), '[]'::jsonb));
end $$;

create or replace function public.wastage_items(p_location smallint) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (p_location = any(my_location_ids()) or has_role('owner','manager','store')) then raise exception 'Not your counter'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'unit', x.unit, 'cost', x.cost, 'quick', x.quick) order by x.n desc, x.name)
    from (
      select it.id, it.name, it.unit, coalesce(nullif(it.last_cost, 0), 0) cost, it.quick_amounts quick, coalesce(c.n, 0) n
        from items it
        join (select item_id from item_locations where location_id = p_location
              union select isl.item_id from issues i join issue_lines isl on isl.issue_id = i.id where i.to_location_id = p_location and i.status <> 'cancelled' and i.issued_at > now() - interval '45 days') a on a.item_id = it.id
        left join (select isl.item_id, count(*) n from issues i join issue_lines isl on isl.issue_id = i.id where i.to_location_id = p_location and i.status <> 'cancelled' and i.issued_at > now() - interval '45 days' group by 1) c on c.item_id = it.id
       where it.active and not exists (select 1 from wm_items w where w.item_id = it.id)
      union all
      select it.id, w.name, w.unit, coalesce(nullif(it.last_cost, 0), 0), it.quick_amounts, coalesce((select count(*) from issues i join issue_lines isl on isl.issue_id = i.id where isl.item_id = it.id and i.to_location_id = p_location and i.status <> 'cancelled' and i.issued_at > now() - interval '45 days'), 0)
        from wm_items w join items it on it.id = w.item_id
       where w.active and p_location = any(w.counters) and (w.src = 'made' or it.active)
    ) x), '[]'::jsonb);
end $$;
