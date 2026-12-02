-- Delivery fee by the driver's price per km, in place of the flat $4.99 from 019.
-- Run in the Supabase SQL editor, after 019. Safe to run again.
--
-- A delivery trip has a price per km, like a ride (001 already requires one on every trip). An
-- order costs its items plus that price times the road distance from the driver's store to the
-- customer's drop-off. The app works out that distance when it sends the order and saves it in
-- "directKm", the same way it does for a ride request.
-- Changes: delivery_order_total now returns the items only, and request_quote adds the fee.
begin;

-- The order's items at the store's prices, without any fee.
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
  return round(total, 2);
end
$$;
revoke all on function public.delivery_order_total(jsonb) from public, anon, authenticated;
grant execute on function public.delivery_order_total(jsonb) to service_role;

-- request_quote from 019; a delivery is its items plus the driver's price per km over the
-- store-to-drop-off distance.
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
  if ride."pricePerKm" is null then raise exception 'This driver has not set a price yet.'; end if;
  if req."directKm" is null or req."directKm" < 0 then raise exception 'The delivery distance is missing. Try again.'; end if;

  if req.kind = 'delivery' then
    if exists (select 1 from public.ride_offers o where o."requestId" = request_id and o.status = 'pending') then
      raise exception 'Your order is already waiting on a driver. Cancel it first to ask another.';
    end if;
    return round(public.delivery_order_total(req."orderItems") + ride."pricePerKm" * req."directKm", 2);
  end if;

  return round(ride."pricePerKm" * req."directKm", 2);
end
$$;
revoke all on function public.request_quote(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.request_quote(uuid, uuid, uuid) to service_role;

commit;
