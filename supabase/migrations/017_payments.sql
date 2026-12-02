-- Payments (Stripe test mode, Google Pay): the fare is held on the rider's card when they send a
-- request, charged when the trip ends, and released when it should not be charged.
-- Run in the Supabase SQL editor, after 016. Safe to run again.
--
-- Rules (docs/payments-plan.md):
--   charged:  the trip finishes; the rider is a no-show; the rider cancels after the start.
--   released: the driver declines; another driver accepts first; the rider withdraws or cancels
--             before the start; the search expires; the driver cancels (before or after start).
--   Requests can only be sent for trips leaving within 7 days, because a card hold lasts 7 days.
--
-- Changes:
--   1. ride_offers gets "paymentIntentId", "paymentStatus" (none | held | failed | paid |
--      released), "paymentError", "paymentUpdatedAt" and "riderCancelledAt". App users still have
--      no update policy on ride_offers, so only security definer functions and the `payments`
--      Edge Function (service role) can change them.
--   2. send_offer_paid(request, ride, rider, payment intent): sends a request with its hold. Only
--      the service role can call it; the `payments` function calls it after Google Pay succeeds.
--   3. send_offer is no longer callable by app users, so every request has a hold. Run this
--      together with the app update that sends requests through the `payments` function.
--   4. cancel_booking lets a rider cancel after the trip has started (until they are dropped off).
--      That booking is marked "riderCancelledAt" so its hold is charged.
--   5. A booking can only be accepted if its fare is held. Drivers accept requests that riders sent
--      them; they can no longer accept a searching rider who has not asked them (no hold exists).
--      Bookings accepted before this migration are not touched.
-- No secrets or card details are stored. Nothing else changes.
begin;

-- 1. Payment columns ------------------------------------------------------------------------
alter table public.ride_offers add column if not exists "paymentIntentId" text;
alter table public.ride_offers add column if not exists "paymentStatus" text not null default 'none';
alter table public.ride_offers add column if not exists "paymentError" text;
alter table public.ride_offers add column if not exists "paymentUpdatedAt" timestamptz;
alter table public.ride_offers add column if not exists "riderCancelledAt" timestamptz;

alter table public.ride_offers drop constraint if exists ride_offers_payment_status_check;
alter table public.ride_offers add constraint ride_offers_payment_status_check
  check ("paymentStatus" in ('none', 'held', 'failed', 'paid', 'released'));

create unique index if not exists ride_offers_payment_intent_idx
  on public.ride_offers ("paymentIntentId") where "paymentIntentId" is not null;

-- 2. Sending a request with its hold --------------------------------------------------------
-- The same checks as send_offer (012), for the given rider, plus the 7-day limit. The fare is
-- the same quote send_offer uses; the payments function holds exactly this amount.
create or replace function public.request_quote(request_id uuid, ride_id uuid, rider uuid)
returns numeric language plpgsql stable security definer set search_path = public
as $$
declare
  ride public.rides%rowtype;
  req public.ride_requests%rowtype;
begin
  select * into ride from public.rides r where r."rideId" = ride_id;
  if not found or ride.status <> 'scheduled' then raise exception 'Ride is no longer available'; end if;
  if ride."driverId" = rider then raise exception 'You cannot request your own ride'; end if;
  if ride."departAt" < now() - interval '1 hour' then raise exception 'This ride has already left'; end if;
  if ride."departAt" > now() + interval '7 days' then
    raise exception 'You can request trips leaving within the next 7 days.';
  end if;
  if ride."pricePerKm" is null then raise exception 'This driver has not set a price yet.'; end if;

  select * into req from public.ride_requests q where q.id = request_id;
  if not found or req."passengerId" is distinct from rider then raise exception 'Request not found'; end if;
  if req.status not in ('open', 'pending') or req.status is null or req."acceptedRideId" is not null then
    raise exception 'This request is no longer open';
  end if;
  if req."departAt" < now() - interval '1 hour' then
    raise exception 'This search has expired. Start a new one.';
  end if;
  if exists (select 1 from public.ride_offers o where o."requestId" = request_id and o."rideId" = ride_id
             and o.status = 'pending') then
    raise exception 'You have already asked this driver.';
  end if;
  return round(ride."pricePerKm" * req."directKm", 2);
end
$$;

create or replace function public.send_offer_paid(request_id uuid, ride_id uuid, rider uuid, payment_intent text)
returns numeric language plpgsql security definer set search_path = public
as $$
declare
  ride public.rides%rowtype;
  quote numeric;
begin
  select * into ride from public.rides r where r."rideId" = ride_id for no key update;
  perform 1 from public.ride_requests q where q.id = request_id for no key update;
  quote := public.request_quote(request_id, ride_id, rider);
  if quote >= 1000000 then raise exception 'The fare exceeds the supported amount'; end if;

  insert into public.ride_offers ("requestId", "rideId", fare, "paymentIntentId", "paymentStatus", "paymentUpdatedAt")
  values (request_id, ride_id, quote, payment_intent, 'held', now())
  on conflict ("requestId", "rideId") do update
    set status = 'pending', fare = excluded.fare,
        "paymentIntentId" = excluded."paymentIntentId", "paymentStatus" = 'held',
        "paymentError" = null, "paymentUpdatedAt" = now(), "riderCancelledAt" = null
    where ride_offers.status = 'taken';
  if not found then raise exception 'This driver has already responded to this request.'; end if;
  return quote;
end
$$;

revoke all on function public.request_quote(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.send_offer_paid(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_quote(uuid, uuid, uuid) to service_role;
grant execute on function public.send_offer_paid(uuid, uuid, uuid, text) to service_role;

-- 3. Requests now go through the payments function ------------------------------------------
revoke execute on function public.send_offer(uuid, uuid) from authenticated;

-- 4. A rider may cancel after the start (and is charged) ------------------------------------
-- As in 008, except: once the trip has started, an accepted rider who has not been dropped off
-- may still cancel. Their booking is marked "riderCancelledAt", so the payments function charges
-- it. Before the start nothing changes: cancelling is free and the hold is released.
create or replace function public.cancel_booking(request_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  req public.ride_requests%rowtype;
  locked_rides uuid[];
  started boolean;
begin
  if auth.uid() is null then raise exception 'Not logged in'; end if;
  select * into req from public.ride_requests q where q.id = request_id
    and q."passengerId" = auth.uid();
  if not found then raise exception 'Request not found'; end if;

  select array(
    select r."rideId" from public.rides r
    where r."rideId" in (req."acceptedRideId", req."selectedRideId")
      or r."rideId" in (select o."rideId" from public.ride_offers o where o."requestId" = request_id)
    order by r."rideId" for no key update
  ) into locked_rides;

  select * into req from public.ride_requests q where q.id = request_id
    and q."passengerId" = auth.uid() for no key update;
  if not found then raise exception 'Request not found'; end if;
  if (req."acceptedRideId" is not null and not req."acceptedRideId" = any(locked_rides))
      or (req."selectedRideId" is not null and not req."selectedRideId" = any(locked_rides))
      or exists (select 1 from public.ride_offers o where o."requestId" = request_id
                 and not o."rideId" = any(locked_rides)) then
    raise exception using errcode = '40001', message = 'The booking just changed. Please retry.';
  end if;
  if req.status = 'cancelled' then return; end if;
  if req.status is null or req.status not in ('open', 'pending', 'accepted') then
    raise exception 'This request can no longer be cancelled';
  end if;
  if req.status = 'accepted' and exists (
    select 1 from public.rides r where r."rideId" = coalesce(req."acceptedRideId", req."selectedRideId")
      and r.status in ('completed', 'cancelled')
  ) then
    raise exception 'This ride is already closed';
  end if;

  started := req.status = 'accepted' and exists (
    select 1 from public.rides r where r."rideId" = coalesce(req."acceptedRideId", req."selectedRideId")
      and r.status = 'in_progress'
  );
  if started and exists (
    select 1 from public.ride_offers o where o."requestId" = request_id and o.status = 'accepted'
      and o."droppedOffAt" is not null
  ) then
    raise exception 'You have already been dropped off.';
  end if;

  update public.ride_offers o
  set status = 'cancelled',
      "riderCancelledAt" = case when started and o.status = 'accepted' then now() else o."riderCancelledAt" end
  where o."requestId" = request_id and o.status in ('pending', 'accepted');

  update public.ride_requests q
  set status = 'cancelled', "acceptedRideId" = null
  where q.id = request_id;

  -- Release the old single-passenger flag on rides booked before the migration.
  update public.rides r set occupied = false, "requestorId" = null
  where r."rideId" = coalesce(req."acceptedRideId", req."selectedRideId")
    and r."requestorId" = req."passengerId" and req.status = 'accepted';
end
$$;

revoke all on function public.cancel_booking(uuid) from public, anon;
grant execute on function public.cancel_booking(uuid) to authenticated;

-- 5. Only paid requests can become bookings -------------------------------------------------
-- Checked on the row itself, so it holds for accept_request and any other path that accepts.
create or replace function public.require_held_payment()
returns trigger language plpgsql set search_path = public
as $$
begin
  if new.status = 'accepted'
      and (tg_op = 'INSERT' or old.status is distinct from 'accepted')
      and new."paymentStatus" is distinct from 'held' then
    raise exception 'This rider has not sent you a request yet. You can accept riders once they ask.';
  end if;
  return new;
end
$$;

drop trigger if exists ride_offers_require_held_payment on public.ride_offers;
create trigger ride_offers_require_held_payment
  before insert or update of status on public.ride_offers
  for each row execute function public.require_held_payment();

notify pgrst, 'reload schema';
commit;

-- Check: should list five payment columns, and show send_offer no longer granted to authenticated.
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'ride_offers'
  and (column_name like 'payment%' or column_name = 'riderCancelledAt');
select has_function_privilege('authenticated', 'public.send_offer(uuid, uuid)', 'execute') as app_can_send_offer;
