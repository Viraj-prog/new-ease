-- Live updates: Supabase Realtime sends the app a message as soon as a trip, search or request
-- changes, instead of the app finding out on its next 8-10 second check.
-- Run in the Supabase SQL editor, after 015. Safe to run again.
--
-- Adds rides, ride_requests and ride_offers to the supabase_realtime publication. Realtime checks
-- each change against the row-level security policies that already exist before sending it, so a
-- user only hears about rows they are allowed to read. No tables, columns, policies or functions
-- change.
--
-- To undo: alter publication supabase_realtime drop table public.rides, public.ride_requests,
-- public.ride_offers;
begin;

do $$
declare
  t text;
begin
  -- Supabase creates this publication with every project; create it only if it is missing.
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach t in array array['rides', 'ride_requests', 'ride_offers'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;

-- Check: should list the three tables.
select tablename from pg_publication_tables
where pubname = 'supabase_realtime' and schemaname = 'public'
  and tablename in ('rides', 'ride_requests', 'ride_offers');
