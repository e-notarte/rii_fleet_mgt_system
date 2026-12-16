-- ============================================================================
-- R-II BUILDERS, INC. - DRIVER KRA 2, KRA 3 & TRIP TICKET KPI 4/5 SCHEMA
-- Run this script once in Supabase SQL Editor (dropdown set to Database).
-- Safe & idempotent: adds columns and tables without affecting existing data.
-- ============================================================================

-- 1. Add KPI 4 (Completion Status) & KPI 5 (Submission Status) columns to driver_trip_tickets
alter table if exists public.driver_trip_tickets
  add column if not exists completion_status text not null default 'Completed',
  add column if not exists submission_status text not null default 'On-Time';

create index if not exists driver_trip_tickets_completion_idx on public.driver_trip_tickets (completion_status);
create index if not exists driver_trip_tickets_submission_idx on public.driver_trip_tickets (submission_status);

-- 2. KRA 2: Preventable Incidents Log (Safe Trip Completion)
create table if not exists public.driver_kra2_incidents (
  id text primary key,
  driver_code text not null,
  driver_name text not null default '',
  month_year text not null,
  incident_date date not null,
  vehicle_plate text not null default '',
  trip_ref text not null default '',
  preventable boolean not null default true,
  description text not null default '',
  action_taken text not null default '',
  reported_by text not null default 'Dispatcher / Admin',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists driver_kra2_incidents_month_idx on public.driver_kra2_incidents (month_year);
create index if not exists driver_kra2_incidents_driver_idx on public.driver_kra2_incidents (driver_code, month_year);

alter table public.driver_kra2_incidents enable row level security;

drop policy if exists "Allow all for driver_kra2_incidents" on public.driver_kra2_incidents;
create policy "Allow all for driver_kra2_incidents"
  on public.driver_kra2_incidents
  for all to anon, authenticated
  using (true) with check (true);

grant select, insert, update, delete on public.driver_kra2_incidents to anon, authenticated;

-- 3. KRA 3: Dispatcher-Logged Passenger Feedback & Vehicle Cleanliness Reports
create table if not exists public.driver_kra3_feedback (
  id text primary key,
  driver_code text not null,
  driver_name text not null default '',
  month_year text not null,
  trip_date date not null,
  vehicle_plate text not null default '',
  passenger_name text not null default '',
  feedback_type text not null default 'Negative',
  cleanliness_rating integer not null default 3,
  check_stage text not null default 'Before & After Trip',
  details text not null default '',
  logged_by text not null default 'Dispatcher',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists driver_kra3_feedback_month_idx on public.driver_kra3_feedback (month_year);
create index if not exists driver_kra3_feedback_driver_idx on public.driver_kra3_feedback (driver_code, month_year);

alter table public.driver_kra3_feedback enable row level security;

drop policy if exists "Allow all for driver_kra3_feedback" on public.driver_kra3_feedback;
create policy "Allow all for driver_kra3_feedback"
  on public.driver_kra3_feedback
  for all to anon, authenticated
  using (true) with check (true);

grant select, insert, update, delete on public.driver_kra3_feedback to anon, authenticated;

-- 4. Enable Realtime replication safely
do $$
begin
  alter publication supabase_realtime add table public.driver_kra2_incidents;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.driver_kra3_feedback;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
