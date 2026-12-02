# Payments plan (Stripe test mode, Google Pay)

Riders pay with Google Pay through Stripe, in test mode only: no real money moves. Nothing is
saved: no card numbers in the app or the database, and no saved card at Stripe. The rider
confirms a hold for one request at a time.

## Rules

| What happens | Result for that booking |
| --- | --- |
| Rider sends a request (confirms Google Pay) | The fare is **held** on their card |
| Driver declines, or another driver accepts first | Hold **released** |
| Rider withdraws the request or cancels before the trip starts | Hold **released** (free cancellation) |
| The search expires with no driver (1 hour after its time) | Hold **released** |
| Driver cancels, before or after the start | Hold **released** (the rider pays nothing) |
| Trip finishes | Hold **charged** (driver paid) |
| Rider is a no-show | Hold **charged** (driver paid in full) |
| Rider cancels after the trip has started | Hold **charged** (driver paid in full) |

- Requests can only be sent for trips leaving within the next 7 days, because a card hold lasts
  7 days. Stripe releases any hold left after 7 days by itself.
- The amount is the fare the database quotes for the request (price per km × the rider's direct
  distance), never a number from the app.
- The fare must be at least $0.50 (Stripe's minimum in CAD).

## What the rider sees

- The send button reads **"Hold $3.83 and send request"**, with the line *"The fare is held on
  your card, not charged. You're charged when the trip ends."*
- Google Pay shows the same amount. Closing it sends nothing and holds nothing.
- The waiting screen and the booking card show **$3.83 held**, then **Paid** or **Released**.
  The Wallet shows paid trips.

## How it works

1. Rider taps the send button. The app asks the `payments` function to `prepare` a hold. The
   function gets the quote from the database (`request_quote`, which also checks the 7-day
   limit, the ride's price and that the request is still open) and creates a Stripe
   PaymentIntent with `capture_method: manual`.
2. The app shows Google Pay with that PaymentIntent. The rider confirms; the amount is held.
3. The app asks the function to `send`. The function checks the hold with Stripe, then calls
   `send_offer_paid`, which creates the request and records the hold in one step. If that
   fails, the hold is released at once.
4. After any change to a booking (accept, decline, cancel, no-show, finish), the app that made
   the change asks the function to `settle` the trip, search or booking. The function reads each
   held booking from the database and charges or releases it by the rules above.

`send_offer` is no longer callable from the app, so every request goes through steps 1 to 3 and
has a hold. Only the `payments` function (service role) can change the payment columns.

## Pieces

- `supabase/migrations/017_payments.sql`: payment columns on `ride_offers`, `request_quote`,
  `send_offer_paid`, `send_offer` closed to the app, and `cancel_booking` allowing a rider to
  cancel after the start (marked `riderCancelledAt` so it is charged).
- `supabase/functions/payments/index.ts`: the Edge Function (`prepare`, `send`, `settle`). It is
  the only place that knows the Stripe secret key.
- App: `@stripe/stripe-react-native` for Google Pay, the send button and its wording, settle
  calls after each change, a Cancel trip button for riders during a trip, the 7-day limit when
  searching, no Accept for searching riders who have not sent a request, and the payment status
  on the waiting screen, booking card and Wallet.

## Drivers accept requests only

Drivers can only accept riders who sent them a request, so every booking has a hold. A searching
rider who has not asked a driver still shows on that driver's map, but without Accept; the rider
has to send the request. The database enforces this: a booking can only become accepted when its
fare is held (trigger `ride_offers_require_held_payment` in 017).

## Not included

- Paying drivers out (needs Stripe Connect and identity checks for each driver). The Wallet shows
  what each driver earned.
- Real money. Live keys need a verified Stripe business account.
- Webhooks. The function records each result from Stripe's reply.
- Cards typed into the app. Google Pay only.

## Setup (done by the project owner)

1. **Stripe account.** Sign up at stripe.com and stay in test mode. From Developers → API keys,
   copy the publishable key (`pk_test_...`) and the secret key (`sk_test_...`).
2. **Migration.** Run `supabase/migrations/017_payments.sql` in the Supabase SQL editor, at the
   same time as installing the app update: after it runs, older app builds can no longer send
   requests.
3. **Secret.** In Supabase: Edge Functions → Secrets, add `STRIPE_SECRET_KEY` = the `sk_test_...`
   key.
4. **Deploy the function.** Either `npx supabase login`, then
   `npx supabase functions deploy payments --project-ref <your ref>`, or in the dashboard: Edge
   Functions → Deploy a new function → name `payments`, paste `supabase/functions/payments/index.ts`.
5. **App key.** Add `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...` to `.env.local`.
6. **Rebuild.** The Stripe library has native code, so the development build is rebuilt once with
   `npm run android` on the emulator and the phone.

## Testing

- Google Pay in test mode: the phone needs Google Pay set up with any card; Stripe's test mode
  uses Google's test environment, so the card is never charged.
- Check each hold, charge and release in the Stripe dashboard under Payments (test mode).
