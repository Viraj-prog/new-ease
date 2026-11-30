-- Payments (Stripe test mode): hold the fare when a driver accepts a rider, charge it when the
-- trip finishes, release it if the booking is cancelled.
-- Run in the Supabase SQL editor, after 016. Safe to run again.
--
-- Adds:
--   * stripe_customers: each rider's Stripe customer and the card they saved. Riders can read
--     their own row only. Only the `payments` Edge Function writes it (service role).
--   * Payment columns on ride_offers (a booking is an accepted offer):
--       "paymentIntentId"  the Stripe hold for this booking
--       "paymentStatus"    none | held | failed | paid | released
--       "paymentError"     why the last hold failed, for the rider and driver
--       "paymentUpdatedAt" when the status last changed
--     ride_offers has no update policy for app users, so only the Edge Function (service role)
--     and the existing security definer functions can change these columns.
-- Changes no existing columns, policies or functions. No secrets are stored in the database.
begin;

create table if not exists public.stripe_customers (
  "userId" uuid primary key references public.users ("userId") on delete cascade,
  "customerId" text not null unique,
  "paymentMethodId" text,
  -- Shown in the app as "Visa ending 4242"; never the full card number.
  "cardBrand" text,
  "cardLast4" text,
  "updatedAt" timestamptz not null default now()
);

alter table public.stripe_customers enable row level security;

drop policy if exists "stripe customers read own" on public.stripe_customers;
create policy "stripe customers read own" on public.stripe_customers
  for select to authenticated using ("userId" = auth.uid());

alter table public.ride_offers add column if not exists "paymentIntentId" text;
alter table public.ride_offers add column if not exists "paymentStatus" text not null default 'none';
alter table public.ride_offers add column if not exists "paymentError" text;
alter table public.ride_offers add column if not exists "paymentUpdatedAt" timestamptz;

alter table public.ride_offers drop constraint if exists ride_offers_payment_status_check;
alter table public.ride_offers add constraint ride_offers_payment_status_check
  check ("paymentStatus" in ('none', 'held', 'failed', 'paid', 'released'));

create unique index if not exists ride_offers_payment_intent_idx
  on public.ride_offers ("paymentIntentId") where "paymentIntentId" is not null;

commit;

-- Check: should list the four new columns, and stripe_customers with row-level security on.
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'ride_offers' and column_name like 'payment%';
select relname, relrowsecurity from pg_class where relname = 'stripe_customers';
