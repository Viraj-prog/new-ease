-- Delivery orders on scheduled delivery trips (docs/delivery-plan.md).
-- Run in the Supabase SQL editor, after 018. Safe to run again.
--
-- Deliveries reuse rides, requests and offers, so posting, accepting, starting, stop marks,
-- cancelling, history and payments all work as they do for rides. What changes:
--   1. rides.kind and ride_requests.kind: 'ride' (every row so far) or 'delivery'. A delivery trip
--      only takes delivery orders, and a ride only takes riders.
--   2. ride_requests."orderItems": the customer's cart, [{ "id": "<delivery item id>", "qty": 1-20 }].
--      It cannot change once the order has been sent to a driver.
--   3. request_quote prices a delivery from delivery_items plus the $4.99 fee, never from the app.
--   4. A delivery order goes to one driver at a time, and takes the trip's time when it is sent, so
--      it does not expire before the trip.
--   5. When a delivery trip starts, its accepted orders count as picked up at the store, so the
--      driver only marks each one Delivered.
-- The payments function needs no change: it settles deliveries by the same rules as rides.
begin;

-- 1. Kinds ------------------------------------------------------------------------------------
alter table public.rides add column if not exists kind text not null default 'ride';
alter table public.rides drop constraint if exists rides_kind_check;
alter table public.rides add constraint rides_kind_check check (kind in ('ride', 'delivery'));

alter table public.ride_requests add column if not exists kind text not null default 'ride';
alter table public.ride_requests drop constraint if exists ride_requests_kind_check;
alter table public.ride_requests add constraint ride_requests_kind_check check (kind in ('ride', 'delivery'));

-- 2. The order --------------------------------------------------------------------------------
alter table public.ride_requests add column if not exists "orderItems" jsonb;
alter table public.ride_requests drop constraint if exists ride_requests_order_items_check;
alter table public.ride_requests add constraint ride_requests_order_items_check check (
  (kind = 'ride' and "orderItems" is null)
  or (kind = 'delivery' and jsonb_typeof("orderItems") = 'array')
);

-- A trip stays a ride or a delivery trip.
create or replace function public.guard_ride_kind()
returns trigger language plpgsql set search_path = public
as $$
begin
  if new.kind is distinct from old.kind then
    raise exception 'A trip cannot change between rides and deliveries.';
  end if;
  return new;
end
$$;
drop trigger if exists guard_ride_kind on public.rides;
create trigger guard_ride_kind before update of kind on public.rides
  for each row execute function public.guard_ride_kind();

-- An order cannot change after a driver has it: the hold was for these items.
create or replace function public.guard_request_order()
returns trigger language plpgsql set search_path = public
as $$
begin
  if (new.kind is distinct from old.kind or new."orderItems" is distinct from old."orderItems")
      and exists (select 1 from public.ride_offers o
                  where o."requestId" = old.id and o.status in ('pending', 'accepted')) then
    raise exception 'This order was already sent to a driver and cannot change.';
  end if;
  return new;
end
$$;
drop trigger if exists guard_request_order on public.ride_requests;
create trigger guard_request_order before update of kind, "orderItems" on public.ride_requests
  for each row execute function public.guard_request_order();

-- 3. Pricing ----------------------------------------------------------------------------------
-- The order's total from the store's prices, plus the $4.99 delivery fee.
create or replace function public.delivery_order_total(items jsonb)
returns numeric language plpgsql stable security definer set search_path = public
as $$
declare
  line jsonb;
  qty integer;
  item_price numeric;
  total numeric := 0;
begin
  if items is null or jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 then
    raise exception 'Your cart is empty.';
  end if;
  if jsonb_array_length(items) > 50 then raise exception 'This order has too many items.'; end if;
  for line in select value from jsonb_array_elements(items) loop
    if jsonb_typeof(line -> 'qty') <> 'number' then raise exception 'An item in your cart is not valid.'; end if;
    qty := (line ->> 'qty')::numeric;
    if qty is null or qty < 1 or qty > 20 or qty <> (line ->> 'qty')::numeric then
      raise exception 'An item in your cart is not valid.';
    end if;
    select i.price into item_price from public.delivery_items i where i.id = line ->> 'id';
    if not found then raise exception 'An item in your cart is no longer sold. Remove it and try again.'; end if;
    total := total + item_price * qty;
  end loop;
  return round(total + 4.99, 2);
end
$$;
revoke all on function public.delivery_order_total(jsonb) from public, anon, authenticated;
grant execute on function public.delivery_order_total(jsonb) to service_role;

-- request_quote from 017, now for both kinds.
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

  if ride.kind <> req.kind then
    raise exception '%', case when ride.kind = 'delivery' then 'This driver only takes delivery orders.'
                              else 'This driver only takes riders.' end;
  end if;

  if req.kind = 'delivery' then
    if exists (select 1 from public.ride_offers o where o."requestId" = request_id and o.status = 'pending') then
      raise exception 'Your order is already waiting on a driver. Cancel it first to ask another.';
    end if;
    return public.delivery_order_total(req."orderItems");
  end if;

  if ride."pricePerKm" is null then raise exception 'This driver has not set a price yet.'; end if;
  return round(ride."pricePerKm" * req."directKm", 2);
end
$$;

-- 4. Sending an order -------------------------------------------------------------------------
-- send_offer_paid from 017; a delivery order also takes the trip's time.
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

  if ride.kind = 'delivery' then
    update public.ride_requests q set "departAt" = ride."departAt" where q.id = request_id;
  end if;
  return quote;
end
$$;
revoke all on function public.request_quote(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.send_offer_paid(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_quote(uuid, uuid, uuid) to service_role;
grant execute on function public.send_offer_paid(uuid, uuid, uuid, text) to service_role;

-- 5. Starting a delivery trip -----------------------------------------------------------------
create or replace function public.delivery_trip_started()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.kind = 'delivery' and new.status = 'in_progress' and old.status is distinct from 'in_progress' then
    update public.ride_offers o set "pickedUpAt" = coalesce(o."pickedUpAt", now())
    where o."rideId" = new."rideId" and o.status = 'accepted';
  end if;
  return null;
end
$$;
drop trigger if exists delivery_trip_started on public.rides;
create trigger delivery_trip_started after update of status on public.rides
  for each row execute function public.delivery_trip_started();

commit;

-- Check: should list kind on both tables and "orderItems".
select table_name, column_name from information_schema.columns
where table_schema = 'public'
  and ((table_name in ('rides', 'ride_requests') and column_name = 'kind')
       or (table_name = 'ride_requests' and column_name = 'orderItems'))
order by table_name, column_name;
