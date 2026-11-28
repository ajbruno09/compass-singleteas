-- Team (BoH or FoH) and job title for staff. Role stays as the access rule, so nothing existing changes.
alter table public.profiles add column if not exists team text check (team in ('boh','foh'));
alter table public.profiles add column if not exists job_title text;

-- Work out the team of current staff from where they work.
update public.profiles p set team = 'boh'
where p.role = 'department' and p.team is null and exists (
  select 1 from public.profile_locations pl join public.locations l on l.id = pl.location_id
  where pl.profile_id = p.id and l.code in ('indian','south_indian','tandoor','continental','snacks','snacks_production','staff_food','snacks_frozen','kitchen_general','party_order'));
update public.profiles p set team = 'foh'
where p.role = 'department' and p.team is null and exists (
  select 1 from public.profile_locations pl join public.locations l on l.id = pl.location_id
  where pl.profile_id = p.id and l.code in ('hot_brew','cold_bev','pickup','foh_general'));

-- Indents and Closing stock become responsibilities that can be ticked per person.
-- Everyone who already works at a counter keeps doing both, so nothing changes today.
insert into public.duty_people (duty, profile_id)
select d.duty, p.id from public.profiles p
cross join (values ('indents'),('closing_stock')) d(duty)
where p.role = 'department' and p.active and exists (select 1 from public.profile_locations pl where pl.profile_id = p.id)
on conflict do nothing;
