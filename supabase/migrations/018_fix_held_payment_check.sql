-- Fix for 017: accepting a paid request was refused with "This rider has not sent you a request
-- yet".
-- Run in the Supabase SQL editor, after 017. Safe to run again.
--
-- accept_request writes the booking with INSERT ... ON CONFLICT DO UPDATE. Postgres runs a BEFORE
-- INSERT trigger on the proposed new row before it finds the conflict, and that new row does not
-- carry the request's hold. The check now also accepts an INSERT when the existing request for the
-- same rider and trip already has its fare held; the UPDATE that follows is checked again with
-- the existing row's payment status. Accepting a rider who never sent a request is still refused.
-- Only the trigger function changes.
begin;

create or replace function public.require_held_payment()
returns trigger language plpgsql set search_path = public
as $$
begin
  if new.status = 'accepted'
      and (tg_op = 'INSERT' or old.status is distinct from 'accepted')
      and new."paymentStatus" is distinct from 'held'
      and not (tg_op = 'INSERT' and exists (
        select 1 from public.ride_offers o
        where o."requestId" = new."requestId" and o."rideId" = new."rideId"
          and o."paymentStatus" = 'held'
      )) then
    raise exception 'This rider has not sent you a request yet. You can accept riders once they ask.';
  end if;
  return new;
end
$$;

commit;
