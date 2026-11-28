-- Cover while away (a person's jobs given to someone else for some days) and a small activity log.

create table if not exists public.duty_cover (
  id uuid primary key default gen_random_uuid(),
  away_id uuid not null references public.profiles(id) on delete cascade,
  cover_id uuid not null references public.profiles(id) on delete cascade,
  duty text not null,
  from_date date not null,
  to_date date not null,
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
alter table public.duty_cover enable row level security;
drop policy if exists duty_cover_read on public.duty_cover;
create policy duty_cover_read on public.duty_cover for select to authenticated
  using (public.has_role('owner','manager') or cover_id = auth.uid() or away_id = auth.uid());

create table if not exists public.activity_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  what text not null
);
create index if not exists activity_log_at on public.activity_log (at desc);
alter table public.activity_log enable row level security;
drop policy if exists activity_read on public.activity_log;
create policy activity_read on public.activity_log for select to authenticated using (public.has_role('owner'));

create or replace function public.log_activity(p_what text) returns void
language sql security definer set search_path = public as $$
  insert into public.activity_log (profile_id, what) select auth.uid(), left(p_what, 160) where auth.uid() is not null;
$$;

-- Does this person hold the job today, either as their own or as cover?
create or replace function public.duty_on(p_duty text, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.duty_people where duty = p_duty and profile_id = p_user)
      or exists (select 1 from public.duty_cover c join public.profiles p on p.id = c.cover_id and p.active
                 where c.duty = p_duty and c.cover_id = p_user and c.ended_at is null
                   and public.business_date(now()) between c.from_date and c.to_date);
$$;

create or replace function public.has_duty(p_duty text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.duty_on(p_duty, auth.uid())
$$;

create or replace function public.my_duties() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct duty), '{}') from (
    select duty from public.duty_people where profile_id = auth.uid()
    union
    select c.duty from public.duty_cover c where c.cover_id = auth.uid() and c.ended_at is null
      and public.business_date(now()) between c.from_date and c.to_date) x;
$$;

create or replace function public.closing_can_do() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role('owner','manager','closing_staff')
      or (exists (select 1 from public.profiles p where p.id = auth.uid() and p.active) and public.duty_on('pos_closing', auth.uid()));
$$;

create or replace function public.cover_start(p_away uuid, p_cover uuid, p_duties text[], p_from date, p_to date, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d text; v_away text; v_cover text; v_jobs text[] := '{}'; v_label text;
begin
  if not public.has_role('owner','manager') then raise exception 'Not allowed'; end if;
  if p_away = p_cover then raise exception 'Choose someone else to cover'; end if;
  if p_duties is null or array_length(p_duties,1) is null then raise exception 'Choose at least one job'; end if;
  if p_to < p_from then raise exception 'The last day cannot be before the first day'; end if;
  if p_from < public.business_date(now()) then raise exception 'The first day cannot be in the past'; end if;
  select full_name into v_away from public.profiles where id = p_away and active;
  select full_name into v_cover from public.profiles where id = p_cover and active;
  if v_away is null or v_cover is null then raise exception 'Both people must be active'; end if;
  foreach d in array p_duties loop
    if d not in ('indents','closing_stock','opening_staff','pos_closing','gas_weigh') then raise exception 'Unknown job'; end if;
    if not exists (select 1 from public.duty_people where duty = d and profile_id = p_away) then raise exception '% does not look after this job', v_away; end if;
    insert into public.duty_cover (away_id, cover_id, duty, from_date, to_date, note, created_by) values (p_away, p_cover, d, p_from, p_to, nullif(trim(coalesce(p_note,'')),''), auth.uid());
    v_jobs := v_jobs || case d when 'indents' then 'Indents' when 'closing_stock' then 'Closing stock' when 'opening_staff' then 'POS opening' when 'pos_closing' then 'POS closing' else 'LPG' end;
  end loop;
  v_label := array_to_string(v_jobs, ', ');
  insert into public.notices (title, body, pinned, profile_ids, created_by, expires_at)
    values ('You are covering for ' || v_away, 'You will do ' || v_label || ' for ' || v_away || ' from ' || to_char(p_from,'DD Mon') || ' to ' || to_char(p_to,'DD Mon') || '.' || coalesce(' Note: ' || nullif(trim(coalesce(p_note,'')),''), ''), true, array[p_cover], auth.uid(), (p_to + 1)::timestamptz);
  perform public.log_activity('Gave ' || v_label || ' of ' || v_away || ' to ' || v_cover || ' (' || to_char(p_from,'DD Mon') || ' to ' || to_char(p_to,'DD Mon') || ')');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.cover_end(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('owner','manager') then raise exception 'Not allowed'; end if;
  update public.duty_cover set ended_at = now() where id = any(p_ids) and ended_at is null;
  perform public.log_activity('Ended a cover');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.cover_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('owner','manager') then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'away', c.away_id, 'cover', c.cover_id, 'duty', c.duty, 'from', c.from_date, 'to', c.to_date, 'note', c.note,
            'away_name', a.full_name, 'cover_name', b.full_name) order by c.from_date), '[]'::jsonb)
          from public.duty_cover c join public.profiles a on a.id = c.away_id join public.profiles b on b.id = c.cover_id
          where c.ended_at is null and c.to_date >= public.business_date(now()));
end $$;

create or replace function public.people_activity(p_profile uuid default null, p_limit int default 60) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role('owner') then raise exception 'Not allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'id', x.profile_id, 'name', x.full_name, 'what', x.what) order by x.at desc), '[]'::jsonb)
          from (select a.at, a.profile_id, p.full_name, a.what from public.activity_log a join public.profiles p on p.id = a.profile_id
                where p_profile is null or a.profile_id = p_profile order by a.at desc limit greatest(p_limit,1)) x);
end $$;

-- Petty cash: cover counts as opening staff; and a line in the activity log.
create or replace function public.petty_issue(p_to uuid, p_den jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_bd date := public.business_date(now()); v_target date := public.business_date(now()) - 1; cl public.daily_closings;
  d jsonb := public.petty_clean(p_den); v_id uuid; v_who text;
begin
  if not public.petty_can() then raise exception 'Not allowed'; end if;
  select * into cl from public.daily_closings where business_date = v_target;
  if cl.id is null or cl.status = 'draft' then raise exception 'The POS closing is not done yet. The float can be issued only after it'; end if;
  if not exists (select 1 from public.petty_moves where kind = 'receive' and closing_id = cl.id) then raise exception 'Accept the POS closing cash first'; end if;
  if exists (select 1 from public.petty_moves where kind = 'issue' and business_date = v_bd) then raise exception 'Today''s float is already issued'; end if;
  if not (exists (select 1 from public.profiles p where p.id = p_to and p.active) and public.duty_on('opening_staff', p_to)) then raise exception 'That person is not opening staff'; end if;
  if coalesce((d->>'500')::int,0) > 0 then raise exception 'Rs 500 notes are not issued to the counter'; end if;
  if public.petty_total(d) <> 2000 then raise exception 'The float must be exactly Rs 2,000'; end if;
  perform public.petty_check_hand(d);
  insert into public.petty_moves (business_date, kind, status, delta, amount, to_profile)
    values (v_bd, 'issue', 'waiting', public.petty_negate(d), 2000, p_to) returning id into v_id;
  insert into public.notices (title, body, pinned, profile_ids, expires_at)
    values ('Petty cash waiting for you', 'Devid has issued Rs 2,000 for the counter. Count it and tap Accepted in Petty cash received.', true, array[p_to], now() + interval '1 day');
  select full_name into v_who from public.profiles where id = p_to;
  perform public.log_activity('Gave petty cash float to ' || coalesce(v_who, 'staff'));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.petty_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_bd date := public.business_date(now()); iss public.petty_moves;
begin
  if not public.duty_on('opening_staff', auth.uid()) then raise exception 'Not allowed'; end if;
  select * into iss from public.petty_moves where kind = 'issue' and business_date = v_bd and to_profile = auth.uid();
  return jsonb_build_object('business_date', v_bd,
    'today', case when iss.id is null then null else jsonb_build_object('id', iss.id, 'status', iss.status, 'amount', iss.amount, 'den', public.petty_negate(iss.delta), 'at', iss.created_at, 'accepted_at', iss.decided_at) end,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('date', m.business_date, 'amount', m.amount, 'status', m.status) order by m.business_date desc), '[]'::jsonb)
                from (select * from public.petty_moves where kind = 'issue' and to_profile = auth.uid() order by business_date desc limit 7) m));
end $$;

create or replace function public.petty_accept_float(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.petty_moves;
begin
  select * into m from public.petty_moves where id = p_id and kind = 'issue' for update;
  if m.id is null or m.to_profile <> auth.uid() then raise exception 'Not allowed'; end if;
  if m.status <> 'waiting' then raise exception 'Already accepted'; end if;
  update public.petty_moves set status = 'accepted', decided_at = now() where id = m.id;
  perform public.log_activity('Accepted petty cash, Rs ' || m.amount::bigint);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.petty_receive(p_counted jsonb, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_target date := public.business_date(now()) - 1; cl public.daily_closings; c jsonb := public.petty_clean(p_counted);
  e jsonb; v_diff numeric; v_match boolean; v_name text;
begin
  if not public.petty_can() then raise exception 'Not allowed'; end if;
  select * into cl from public.daily_closings where business_date = v_target;
  if cl.id is null or cl.status = 'draft' then raise exception 'The POS closing has not been submitted yet'; end if;
  if exists (select 1 from public.petty_moves where kind = 'receive' and closing_id = cl.id) then raise exception 'Already accepted'; end if;
  e := public.petty_clean(cl.data->'n');
  v_diff := public.petty_total(c) - public.petty_total(e);
  v_match := c = e;
  if not v_match and nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Add a reason for the difference'; end if;
  insert into public.petty_moves (business_date, kind, status, delta, amount, expected, diff, reason, closing_id)
    values (public.business_date(now()), 'receive', 'done', c, public.petty_total(c), e, v_diff, nullif(trim(coalesce(p_reason,'')),''), cl.id);
  if not v_match then
    select full_name into v_name from public.profiles where id = auth.uid();
    perform public.raise_alert('urgent', 'Petty cash: closing cash does not match',
      coalesce(v_name,'Devid') || ' counted ' || public.petty_total(c) || ' for the ' || to_char(v_target,'DD Mon') || ' closing, which said ' || public.petty_total(e) || '. Reason: ' || trim(p_reason), array['owner'], null, 'petty');
  end if;
  perform public.log_activity('Accepted POS closing cash, Rs ' || public.petty_total(c)::bigint);
  return jsonb_build_object('ok', true, 'diff', v_diff);
end $$;

create or replace function public.petty_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_bd date := public.business_date(now());
  v_target date := public.business_date(now()) - 1;
  v_hr int := extract(hour from (now() at time zone 'Asia/Kolkata'));
  cl public.daily_closings; rcv public.petty_moves; iss public.petty_moves;
  v_closed boolean; v_late boolean := false; v_phase text;
begin
  if not public.petty_can() then raise exception 'Not allowed'; end if;
  select * into cl from public.daily_closings where business_date = v_target;
  v_closed := cl.id is not null and cl.status <> 'draft';
  if v_closed then
    v_late := cl.submitted_at is not null and cl.submitted_at > (((v_target + 1)::timestamp + interval '2 hours') at time zone 'Asia/Kolkata');
    v_phase := 'closed';
  else
    v_phase := case when v_hr >= 11 then 'overdue' else 'notyet' end;
  end if;
  select * into rcv from public.petty_moves where kind = 'receive' and closing_id = cl.id;
  select * into iss from public.petty_moves where kind = 'issue' and business_date = v_bd;
  return jsonb_build_object(
    'hand', public.petty_hand(), 'total', public.petty_total(public.petty_hand()), 'float', 2000,
    'business_date', v_bd, 'target', v_target, 'phase', v_phase, 'late', v_late,
    'closing', case when not v_closed then null else jsonb_build_object(
      'id', cl.id, 'submitted_at', cl.submitted_at,
      'by', (select full_name from public.profiles where id = cl.submitted_by),
      'expected', public.petty_clean(cl.data->'n'), 'total', public.petty_total(public.petty_clean(cl.data->'n'))) end,
    'received', case when rcv.id is null then null else jsonb_build_object('at', rcv.created_at, 'diff', rcv.diff, 'reason', rcv.reason) end,
    'issued', case when iss.id is null then null else jsonb_build_object('id', iss.id, 'to', (select full_name from public.profiles where id = iss.to_profile), 'status', iss.status, 'at', iss.created_at, 'den', public.petty_negate(iss.delta)) end,
    'opening', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name || case when exists (select 1 from public.duty_people d where d.duty = 'opening_staff' and d.profile_id = p.id) then '' else ' (cover)' end) order by p.full_name), '[]'::jsonb)
                from public.profiles p where p.active and public.duty_on('opening_staff', p.id)),
    'ledger', (select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
       select jsonb_build_object('id', m.id, 'at', m.created_at, 'kind', m.kind, 'status', m.status, 'amount', m.amount, 'diff', m.diff, 'reason', m.reason, 'ref', m.ref,
         'photo', m.photo, 'to', (select full_name from public.profiles where id = m.to_profile), 'delta', m.delta) x
       from public.petty_moves m order by m.created_at desc limit 40) q)
  );
end $$;

-- A line in the activity log when a closing is submitted (everything else in closing_submit is as before).
create or replace function public.closing_submit(p_data jsonb, p_date date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_bd date; r public.daily_closings; c jsonb; v_name text;
begin
  if not public.closing_can_do() then raise exception 'Not allowed'; end if;
  v_bd := public.closing_pick(p_date);
  c := public.closing_calc(p_data);
  select full_name into v_name from public.profiles where id = auth.uid();
  select * into r from public.daily_closings where business_date = v_bd for update;
  if r.id is not null and r.status not in ('draft','reopened') then raise exception 'This report is already submitted'; end if;
  if r.id is null then
    insert into public.daily_closings (business_date, created_by) values (v_bd, auth.uid()) returning * into r;
  end if;
  update public.daily_closings set
    data = p_data, status = 'submitted', submitted_by = auth.uid(), submitted_at = now(),
    pos_total = coalesce(nullif(p_data->>'pos','')::numeric,0),
    digital_var = (c->>'digital')::numeric, cash_var = (c->>'cash')::numeric, combined_var = (c->>'combined')::numeric, closing_cash = (c->>'closing')::numeric,
    reopen_reason = null, updated_at = now(),
    events = events || jsonb_build_array(jsonb_build_object('at', now(), 'by', v_name, 'what', case when r.status = 'reopened' then 'Resubmitted' else 'Submitted' end))
  where id = r.id;
  perform public.bills_sync(r.id, p_data, v_bd);
  perform public.log_activity('Submitted POS closing for ' || to_char(v_bd, 'DD Mon'));
  return jsonb_build_object('ok', true, 'digital', c->'digital', 'cash', c->'cash', 'combined', c->'combined');
end $$;
