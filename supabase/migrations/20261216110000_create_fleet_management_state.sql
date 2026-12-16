create table if not exists public.fleet_management_state (
  id text primary key check (id = 'shared'),
  state jsonb not null check (jsonb_typeof(state) = 'object'),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.fleet_management_state enable row level security;

grant select, insert, update
  on table public.fleet_management_state
  to authenticated;

drop policy if exists "Approved staff can read shared fleet data"
  on public.fleet_management_state;
create policy "Approved staff can read shared fleet data"
  on public.fleet_management_state
  for select
  to authenticated
  using (
    id = 'shared'
    and lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2)) in (
      'riibuilders.com',
      'riibuilders.com.ph',
      'rmrriibuilders.com',
      'rmrriibuilders.com.ph'
    )
  );

drop policy if exists "Approved staff can create shared fleet data"
  on public.fleet_management_state;
create policy "Approved staff can create shared fleet data"
  on public.fleet_management_state
  for insert
  to authenticated
  with check (
    id = 'shared'
    and lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2)) in (
      'riibuilders.com',
      'riibuilders.com.ph',
      'rmrriibuilders.com',
      'rmrriibuilders.com.ph'
    )
    and updated_by = auth.uid()
  );

drop policy if exists "Approved staff can update shared fleet data"
  on public.fleet_management_state;
create policy "Approved staff can update shared fleet data"
  on public.fleet_management_state
  for update
  to authenticated
  using (
    id = 'shared'
    and lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2)) in (
      'riibuilders.com',
      'riibuilders.com.ph',
      'rmrriibuilders.com',
      'rmrriibuilders.com.ph'
    )
  )
  with check (
    id = 'shared'
    and lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2)) in (
      'riibuilders.com',
      'riibuilders.com.ph',
      'rmrriibuilders.com',
      'rmrriibuilders.com.ph'
    )
    and updated_by = auth.uid()
  );

do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'fleet_management_state'
  ) then
    alter publication supabase_realtime
      add table public.fleet_management_state;
  end if;
end
$$;
