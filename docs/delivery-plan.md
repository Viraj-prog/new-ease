# Delivery plan

Drivers carry grocery orders on scheduled trips, the same way they carry riders. This is the plan
agreed on 2026-11-30; the database half is `supabase/migrations/019_delivery_orders.sql`.

## Decisions

| Question | Answer |
| --- | --- |
| Who delivers | Existing drivers, on a **delivery trip** they post from the Delivery page |
| When | Scheduled trips only, leaving within 7 days (the card hold lasts 7 days) |
| Store | One store, **Ease Market**. All catalogue items are sold by it |
| Who asks whom | The customer sends an order to one driver; the driver accepts or declines |
| Price | Items plus a **delivery fee**: the driver's price per km times the road distance from their store to the drop-off, priced by the database (migration 020) |
| Driver's money | The driver buys the items at the store. The Wallet shows the whole order as earned (no payouts yet) |
| Customer status | A chip at the top of the Delivery page with the order's **stage**. No live location |
| Mixing | A delivery trip takes only orders, a ride only riders. A driver's trips still cannot overlap |
| Steps | Sent, accepted, on the way (stop *n* of *m*), delivered. No substitutions or photos |

## Money

The same hold as rides (`docs/payments-plan.md`). The payments function needs no change.

| What happens | Hold |
| --- | --- |
| Customer sends the order | Held: items + delivery fee |
| Driver declines, or the order's time passes unanswered | Released |
| Customer cancels before the trip starts | Released |
| Driver cancels, before or after the start | Released |
| Customer cancels after the start | Charged (the driver already bought the items) |
| Driver marks it Delivered and finishes the trip | Charged |

## How it reuses rides

A delivery trip is a `rides` row with `kind = 'delivery'`; an order is a `ride_requests` row with
`kind = 'delivery'` and the cart in `"orderItems"`. Offers, accept, start, stop marks, cancel,
finish, history, the Wallet, live updates and payments are all shared. Migration 019 adds:

- the `kind` columns, and a refusal to mix kinds;
- the order's price from the store's prices (`delivery_order_total`), so the app cannot set it;
- (020) the delivery fee: the trip's price per km times the order's `directKm`, which the app
  sets to the road distance from the driver's store to the drop-off when it sends the order;
- one driver at a time per order, and the order takes the trip's time so it does not expire;
- orders count as picked up when the trip starts, so the driver only marks **Delivered**;
- the order cannot change after it is sent.

## Screens

Everything reuses the existing pieces: `PlanForm`, `RoutePreview`, `TripSheet`, `DriverList`,
`DriverMatchCard`, `TripStops`, `TripLifecycleActions`, `PendingCard`, `ConfirmDialog` and
`InlineNotice`.

### Driver

1. **Driver button** at the top of the Delivery page, next to the cart. Choosing it the first time
   calls `become_driver()`, as choosing Driving does.
2. **Plan sheet**: the plan form without the Driving | Riding toggle. The start (the store) can be
   left as Current location, as on Home. Time, divergence and price per km as for rides.
3. **Preview** and **Post delivery trip**, as on Home.
4. **The trip** on the Delivery page, like the driver's trip on Home: the route, orders waiting
   (the customer, drop-off, item count and total), **Accept** and **Decline**, and the stop list.
5. **Start trip** opens Google Maps with the drop-offs in order. Each stop has **Delivered**. No
   pickup or no-show buttons. **Finish trip** when all are delivered.

### Customer

1. Store, item and cart as now (one store).
2. **Drop-off** as now, then **Find driver**: delivery trips in the next 7 days whose route passes
   within the driver's divergence of the drop-off, soonest first. The samples go away.
3. `DriverMatchCard` / `DriverList` with real drivers, their departure time and the order total;
   the button reads **Hold $X and order**, with the same note as rides.
4. Google Pay hold, then a waiting state like `RequestWaiting`.
5. **Status chip** at the top of the Delivery page while an order is active:
   - Waiting on {driver}
   - Accepted · arrives {day, time}
   - On the way · you're stop {n} of {m}
   - Delivered
   Tapping it opens the order: items, total, the stage list, and **Cancel order** with the
   charge or release spelled out in a `ConfirmDialog`.

### Elsewhere

- **Home** shows rides only; the Delivery page shows delivery trips.
- **Scheduled Trips** and **History** list both, with a delivery icon and "Delivery" in the line.
- Notices for orders (sent, accepted, declined, started, delivered) through `tripUpdates`, and they
  never move the user.

## Stop order

Every order's pickup is the trip's start (the store), so the planner orders the drop-offs only.
The 1.5 times ride-time limit does not apply to orders.

## Build order

1. Run migrations 019 and 020 (you), and confirm.
2. Driver: post a delivery trip from the Delivery page; Home and lists filter by kind.
3. Customer: real search, hold and send, waiting state.
4. Driver: orders on the trip, accept and decline, start, Delivered, finish.
5. Customer chip and order view; cancel.
6. Notices, Scheduled Trips and History labels, Wallet lines.
7. Unit tests for order pricing, stage text and stop order; a two-device run through.
