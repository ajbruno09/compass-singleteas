-- Wastage master: the owner adds wastage items and chooses which counters can log them.
-- "From store stock" items point at a real item. "Made here" items (gravy, brewed tea) get a hidden helper item that carries the cost.
create table if not exists public.wm_items (
  id serial primary key,
  name text not null,
  src text not null check (src in ('made', 'stock')),
  item_id integer not null unique references public.items(id),
  unit text not null,
  counters smallint[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.wm_items enable row level security;
revoke all on public.wm_items from anon, authenticated;

create or replace function public.wm_list() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not has_role('owner','manager','store') then raise exception 'Only the owner, manager or store can see this.'; end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'src', w.src, 'item_id', w.item_id, 'unit', w.unit,
        'cost', case when w.src = 'made' then coalesce(it.last_cost, 0) else null end, 'counters', w.counters, 'on', w.active) order by w.active desc, w.name)
      from wm_items w join items it on it.id = w.item_id), '[]'::jsonb),
    'counters', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.sort, l.id) from locations l where l.kind = 'department' and l.active and l.id <> 22), '[]'::jsonb));
end $$;

create or replace function public.wm_save(p_id integer, p_name text, p_src text, p_item integer, p_unit text, p_cost numeric, p_counters smallint[]) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare v_id integer := p_id; v_item integer; v_name text := trim(coalesce(p_name, '')); it items; w wm_items;
begin
  if not has_role('owner','manager','store') then raise exception 'Only the owner, manager or store can do this.'; end if;
  if coalesce(array_length(p_counters, 1), 0) = 0 then raise exception 'Choose at least one counter.'; end if;
  if exists (select 1 from unnest(p_counters) c where c not in (select id from locations where kind = 'department' and active)) then raise exception 'That counter is not valid.'; end if;
  if p_src = 'stock' then
    select * into it from items where id = p_item and active;
    if not found then raise exception 'Pick an item from the store list.'; end if;
    if p_id is null then
      if exists (select 1 from wm_items where item_id = it.id) then raise exception 'That item is already on the list. Edit it instead.'; end if;
      insert into wm_items(name, src, item_id, unit, counters) values (it.name, 'stock', it.id, it.unit, p_counters) returning id into v_id;
    else
      update wm_items set counters = p_counters where id = p_id;
    end if;
  elsif p_src = 'made' then
    if v_name = '' then raise exception 'Please type a name.'; end if;
    if p_unit not in ('kg','L','g','ml','pcs') then raise exception 'Choose how it is counted.'; end if;
    if p_cost is null or p_cost < 0 then raise exception 'Please add the cost per %.', p_unit; end if;
    begin
      if p_id is null then
        insert into items(name, unit, category_id, source, active, count_frequency, last_cost) values (v_name || ' (made here)', p_unit, 1, 'bought', false, 'monthly', p_cost) returning id into v_item;
        insert into wm_items(name, src, item_id, unit, counters) values (v_name, 'made', v_item, p_unit, p_counters) returning id into v_id;
      else
        select * into w from wm_items where id = p_id and src = 'made';
        if not found then raise exception 'Item not found.'; end if;
        update items set name = v_name || ' (made here)', unit = p_unit, last_cost = p_cost where id = w.item_id;
        update wm_items set name = v_name, unit = p_unit, counters = p_counters where id = p_id;
      end if;
    exception when unique_violation then raise exception 'An item with that name already exists.';
    end;
  else raise exception 'Choose where it comes from.';
  end if;
  return v_id;
end $$;

create or replace function public.wm_toggle(p_id integer, p_on boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not has_role('owner','manager','store') then raise exception 'Only the owner, manager or store can do this.'; end if;
  update wm_items set active = p_on where id = p_id;
end $$;
revoke all on function public.wm_list(), public.wm_save(integer,text,text,integer,text,numeric,smallint[]), public.wm_toggle(integer,boolean) from public, anon;
grant execute on function public.wm_list(), public.wm_save(integer,text,text,integer,text,numeric,smallint[]), public.wm_toggle(integer,boolean) to authenticated;

-- What staff can pick: what the store issued in the last 45 days (unless the master switched it off for this counter), plus the master's items for this counter.
create or replace function public.wastage_items(p_location smallint) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (p_location = any(my_location_ids()) or has_role('owner','manager','store')) then raise exception 'Not your counter'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'unit', x.unit, 'cost', x.cost, 'quick', x.quick) order by x.n desc, x.name)
    from (
      select it.id, it.name, it.unit, coalesce(nullif(it.last_cost, 0), 0) cost, it.quick_amounts quick, count(*) n
        from issues i join issue_lines il on il.issue_id = i.id join items it on it.id = il.item_id
       where i.to_location_id = p_location and i.status <> 'cancelled' and i.issued_at > now() - interval '45 days' and it.active
         and not exists (select 1 from wm_items w where w.item_id = it.id and not w.active and p_location = any(w.counters))
         and not exists (select 1 from wm_items w where w.item_id = it.id and w.src = 'made')
       group by it.id
      union all
      select it.id, w.name, w.unit, coalesce(nullif(it.last_cost, 0), 0), it.quick_amounts, 0
        from wm_items w join items it on it.id = w.item_id
       where w.active and p_location = any(w.counters) and (w.src = 'made' or it.active)
         and not exists (select 1 from issues i join issue_lines il on il.issue_id = i.id where il.item_id = it.id and w.src = 'stock' and i.to_location_id = p_location and i.status <> 'cancelled' and i.issued_at > now() - interval '45 days')
    ) x), '[]'::jsonb);
end $$;

-- Made here items are not in stock, so wastage of them does not come off the stock ledger.
create or replace function public.log_wastage(p_location smallint, p_item integer, p_qty numeric, p_reason text, p_photo text default null, p_note text default '', p_capture text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare it items; v numeric; lid uuid; bd date := business_date(now());
begin
  if auth.uid() is null then raise exception 'Please sign in'; end if;
  if not (p_location = any(my_location_ids()) or has_role('owner','manager','store')) then raise exception 'Not your counter'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Please enter how much'; end if;
  if p_reason not in ('Dropped or spilled','Burnt','Spoiled','Past its date','Wrong order','Other') then raise exception 'Please choose what happened'; end if;
  if p_capture is not null and p_capture not in ('scale','typed') then raise exception 'Bad entry type'; end if;
  select * into it from items where id = p_item;
  if not found then raise exception 'Item not found'; end if;
  v := round(p_qty * coalesce(nullif(it.last_cost, 0), 0), 2);
  if v >= 100 and coalesce(p_photo, '') = '' then raise exception 'Please add a photo when it is Rs 100 or more'; end if;
  insert into wastage_log(business_date, location_id, item_id, qty, reason, note, photo_path, value, profile_id, capture)
  values (bd, p_location, p_item, p_qty, p_reason, coalesce(p_note, ''), nullif(p_photo, ''), v, auth.uid(), coalesce(p_capture, 'typed')) returning id into lid;
  if not exists (select 1 from wm_items where item_id = p_item and src = 'made') then
    insert into stock_ledger(business_date, occurred_at, item_id, qty, from_location_id, movement, doc_type, doc_id, note, created_by)
    values (bd, now(), p_item, p_qty, p_location, 'consumption', 'wastage', lid, 'Wastage: ' || p_reason, auth.uid());
  end if;
  return jsonb_build_object('id', lid, 'value', v);
end $$;
