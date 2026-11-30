# Payments plan (Stripe test mode)

Riders pay for trips with a card or Google Pay through Stripe, in test mode only: no real money
moves. The fare is held on the rider's card when a driver accepts them (the booking) and charged
when the trip finishes. If the booking is cancelled or the rider is a no-show, the hold is
released.

## How it works

| When | Who | What happens |
| --- | --- | --- |
| Before the first request | Rider | Saves a card or Google Pay in Stripe's sheet. Stripe keeps it; the app only stores the brand and last 4 digits. |
| Driver accepts | Driver's app → `payments` function | The function holds the booking's saved fare on the rider's card (`capture_method: manual`). The booking shows "Fare held". |
| Hold fails | Function | The booking shows why (no card, card declined, under the $0.50 minimum). The booking stays; the driver decides. |
| Finish trip | Driver's app → `payments` function | Every hold on the trip is checked against the database: completed bookings are charged, others released. |
| Cancellation or no show | The app of whoever cancelled → `payments` function | The hold on that booking is released. |

The app never decides an amount or whether to charge. It only asks the function to act; the
function reads the fare and the booking's state from the database with the service role.

Stripe releases an uncaptured hold by itself after 7 days, so a trip that is never finished does
not keep a hold for ever.

## Pieces

- `supabase/migrations/017_payments.sql`: `stripe_customers` (rider's Stripe customer and saved
  card, readable by that rider only) and payment columns on `ride_offers`.
- `supabase/functions/payments/index.ts`: the Edge Function, with the actions `setup`, `card`,
  `hold` and `settle`. It is the only place that knows the Stripe secret key.
- App: `@stripe/stripe-react-native` for the payment sheet (card and Google Pay), a "Payment"
  row on Profile, the card check before a rider sends a request, hold and settle calls after
  accept, finish and cancel, and the payment status on booking cards and in the Wallet.

## Not included

- Paying drivers out (needs Stripe Connect and identity checks for each driver). The Wallet shows
  what each driver earned.
- Real money. Switching to live keys needs a verified Stripe business account.
- Webhooks. The function records each result from Stripe's reply; a webhook can be added later to
  catch changes made outside the app.

## Setup (done by the project owner)

1. **Stripe account.** Sign up at stripe.com. Stay in test mode. From Developers → API keys, copy
   the publishable key (`pk_test_...`) and the secret key (`sk_test_...`).
2. **Migration.** Run `supabase/migrations/017_payments.sql` in the Supabase SQL editor.
3. **Secret.** In Supabase: Project settings → Edge Functions → Secrets, add
   `STRIPE_SECRET_KEY` = the `sk_test_...` key.
4. **Deploy the function.** Either with the Supabase CLI:
   `npx supabase login`, then `npx supabase functions deploy payments --project-ref <your ref>`,
   or in the dashboard: Edge Functions → Deploy a new function → name `payments`, paste
   `supabase/functions/payments/index.ts`.
5. **App key.** Add `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...` to `.env.local`.
6. **Rebuild.** The Stripe library has native code, so the development build is rebuilt once with
   `npm run android` on the emulator and the phone.

## Testing

- Card that works: `4242 4242 4242 4242`, any future date, any CVC, any postal code.
- Card that is declined: `4000 0000 0000 0002`.
- Card that needs extra authentication (cannot be held without the rider present):
  `4000 0027 6000 3184`.
- Google Pay: in test mode the sheet offers Google Pay with test cards when the phone has Google
  Pay set up.
- Check each result in the Stripe dashboard under Payments (test mode).
