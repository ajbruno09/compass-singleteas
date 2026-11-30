-- Counter sales page only: show some POS categories under another group. POS grouping is not touched.
create table if not exists public.counter_sales_map (category text primary key, group_name text not null, created_at timestamptz not null default now());
alter table public.counter_sales_map enable row level security;
create policy counter_sales_map_owner on public.counter_sales_map for all to authenticated using (public.has_role('owner')) with check (public.has_role('owner'));
insert into public.counter_sales_map(category, group_name) values ('Bread, Buns & Puffs','Snacks'), ('Curries','Indian') on conflict (category) do update set group_name = excluded.group_name;
-- counter_sales() now reads group_name through counter_sales_map (see applied version).
