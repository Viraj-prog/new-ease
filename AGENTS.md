# Ease: rules for coding agents

Ease is an Expo / React Native rideshare and delivery app (CMPT 496), built for **Android only**
and run as a development build. Riders book seats on rides that drivers post; drivers can carry
several riders on one trip. Read this file first. It covers how to work in this repo and what the
app looks like today.

- `SPEC.md` is the original product spec, with the phase plan the app was built from.
- `docs/trip-flow-plan.md` holds the later trip-flow fixes, the decisions behind them and the test
  record.
- `docs/deferred-tests.md` lists the device tests still to run.
- `docs/release.md` explains the installable build (EAS, `preview` profile) and over-the-air
  updates (EAS Update). Native changes need a new APK; tell the user when a change does.

---

## 1. Expo has changed: do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or
removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json` (currently SDK 57).
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt, an index of all Expo docs with
   corrections to common LLM misconceptions. Follow its links to the page you need; never answer
   from memory.

### Commands

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn add: resolves SDK-compatible versions
npx expo start              # start the dev server
npm run android             # build and install the development build (needed after native changes)
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npm test                    # unit tests (jest-expo; tests live in src/**/__tests__)
npx expo-doctor             # diagnose dependency and config issues
eas update --channel preview --environment preview --platform android --message "..."  # ship JS changes to installed APKs
```

Run lint, typecheck and the unit tests before declaring any task done, and fix what they report.

### Expo rules

- Use **Expo Router** for all navigation. Routes live in `src/app/`; every file there is a screen
  and `_layout.tsx` files define navigators. Keep components, hooks and helpers outside `src/app/`.
- Expo Go cannot run this app (MapLibre is native). Use the development build.
- Do not add a package with native code without telling the user first: it forces a full rebuild.
- Prefer Expo modules over third-party libraries.

---

## 2. Project rules

1. If a requirement is unclear, ask the user. Do not guess.
2. **You cannot reach the Supabase database.** Never assume a schema change has been applied.
   - Write each change as a new script in `supabase/migrations/`, named `NNN_short_description.sql`
     with the next free number (`020` is the latest).
   - Make it safe to run more than once (`if not exists`, `create or replace`,
     `drop ... if exists`), and say at the top what it does and which script must run first.
   - Tell the user exactly which file to run in the Supabase SQL editor, then wait for them to
     confirm it worked before writing app code that depends on it.
   - Do not edit or re-run `supabase/driver_setup.sql`. It is historical and would restore older
     functions.
3. Keep row-level security on. Every new table, column or function the app touches needs policies
   or checks that stop a user reading or changing other users' data. Ride and booking changes go
   through `security definer` functions that check `auth.uid()`. Lock the ride row before the
   request row, as the existing functions do.
4. Never create, edit or commit `.env.local` or any secret.
5. Commit when a piece of work is done. Push only when the user says so.
6. Distances are in **kilometres** everywhere in the UI and the data.

### Code style

- TypeScript and the `@/` import alias.
- Colours come from `const { colors } = useTheme()` (`@/lib/theme`), with a `makeStyles(colors)`
  function and `StyleSheet.create`. Fonts come from `@/styles/fonts`. Every screen must work in the
  light and dark themes. `@/styles/global` is older code used only by the sign-in screens; do not
  use it in new code.
- Show errors and confirmations with `useNotify()` (`@/lib/notify`). Confirm destructive actions
  with `ConfirmDialog`, not the phone's native alert.
- Buttons use `PressButton`. Icons use `Icon`, or Ionicons where it has no match.

### Keep the UI consistent

Anything new must look and behave like the rest of the app. Reuse `PlanForm`, `RoutePreview`,
`TripSheet`, `DriverList`, `DriverMatchCard`, `SegmentedToggle`, `PopupShell`, `SettingPopup`,
`InlineNotice`, `ConfirmDialog`, `PendingCard` and the History rows in `TripHistory.tsx` before
making new pieces. Known differences still to settle are listed in `docs/trip-flow-plan.md`.

Extend, do not rewrite, the map (`components/map.tsx`), `routing.ts`, `geo.ts`, auth, theme and
notify unless the user asks.

### Notices never move the user

When the other person does something (accepts, declines, cancels, starts or finishes a trip), the
app shows an in-app notice and updates what is on screen. It never takes the user to another page
by itself.

---

## 3. The app today

### Screens

- `src/app/_layout.tsx` wraps the app in `StripeProvider`, `ThemeProvider`, `AuthProvider` and
  `NotificationProvider`, loads the Inter fonts, and uses `Stack.Protected` to send signed-out users
  to `login` (with `signup`, `welcome`, `forgot-password` and `reset-password`) and signed-in users
  to the `(drawer)` group.
- The drawer shows **Home**, **Delivery**, **Scheduled Trips**, **Saved Trips**, **Wallet** and
  **Profile**. The Wallet totals earnings and spending from completed trips. `ride-requests.tsx`
  (**Trip requests**) opens from a driver's trip in Scheduled Trips.
- A rider with a booking sees a trip card on Home (booked, driver on the way, on the way to the
  destination) that opens a progress screen (`components/RiderTripView.tsx`).
- **Home** (`(drawer)/index.tsx`) serves both roles over a full-screen map with a bottom sheet:
  recent and saved trips, the plan form, the route preview, the driver list for riders, and the
  driver's own trip (`components/home/DriverTripPanel.tsx`). The screen itself is
  `components/home/TripScreen.tsx`, shared with the delivery driving screen.
- **Role:** a **Driving | Riding** toggle on the plan form (`useRoleSwitch`). Choosing Driving the
  first time calls `become_driver()`. The phone remembers the last role. There is no role screen.
- **Scheduled Trips** (`rides.tsx`) has two tabs. **Pending** lists the user's driving and riding
  trips together, including open searches. **History** lists finished and cancelled trips in Today,
  Yesterday and More folders, with Redo.
- **Delivery** (`delivery.tsx`) is one store, **Ease Market**, with items in rows by category, a
  cart and a drop-off. Customers send an order to a driver whose delivery trip passes the drop-off
  and follow it in a chip at the top of the page, which opens the order (`components/delivery/`).
  The driver button opens `deliver.tsx`: `TripScreen` for delivery trips, with no role toggle and
  the start labelled Store. See `docs/delivery-plan.md`.

### Main code

| Area | Files |
| --- | --- |
| Rides, searches and requests | `lib/rides.ts`, `hooks/useDriverFlow.ts`, `hooks/usePassengerFlow.ts`, `hooks/usePassengerResults.ts`, `hooks/useMyRides.ts` |
| Expiry and overdue limits | `lib/expiry.ts` |
| Route fit and routing | `lib/geo.ts`, `lib/routing.ts` (OSRM), `lib/osrmTable.ts` |
| Stop order for several riders | `lib/pickupPlanner.ts` |
| Running a trip | `lib/stopProgress.ts`, `lib/googleMapsRoute.ts`, `components/TripLifecycleActions.tsx`, `components/TripStops.tsx` |
| Notices | `lib/tripUpdates.ts`, `hooks/useTripUpdates.ts` |
| Popups over every screen | `components/ArrivalPrompt.tsx`, `components/OverdueTripPrompt.tsx` |
| History | `lib/previousTrips.ts`, `components/TripHistory.tsx` |
| Deliveries | `lib/delivery.ts`, `lib/deliveryOrders.ts`, `hooks/useActiveOrder.ts`, `lib/tripWords.ts` |

### How trips work

- A driver posts a ride with a route, time, maximum divergence (default 2 km) and price per km.
  Rides of one driver may not overlap in time.
- A rider searches; the app saves an open search (one per rider per day) and lists other drivers'
  rides leaving from the rider's time to 30 minutes after it (`MATCH_WINDOW_MS`, `matchWindow` in
  `lib/rides.ts`) that pass within the divergence, soonest first. The fare is the
  ride's price per km times the rider's own direct road distance.
- A rider can send requests to several drivers. The first to accept wins. Drivers can only accept
  riders who sent them a request (the database refuses any booking without a held fare).
- Payments (Stripe test mode, Google Pay, nothing saved): the fare is held when the rider sends a
  request, charged when the trip finishes, on a no-show or when the rider cancels after the start,
  and released otherwise. Requests are limited to trips within 7 days. The `payments` Edge
  Function (`supabase/functions/payments`) makes every money decision; see
  `docs/payments-plan.md`.
- There is no seat limit. The stop order uses the least driving, with every pickup before its
  drop-off and no rider in the car more than 1.5 times their direct trip time.
- **Start trip** opens Google Maps with the remaining stops (3 waypoints and a destination per
  leg). The driver marks **Picked up**, **Dropped off** or **No show**, and the app asks to confirm
  the next stop when the driver comes back to it nearby.
- Searches expire 1 hour after their time, enforced by the app and the database. A driver is asked
  about a ride not started 3 hours after its time, or still under way 3 hours after its expected
  arrival.
- Driver cancels before the start: riders go back to searching. After the start: riders not yet
  dropped off are cancelled for good, and those dropped off stay completed.
- Changes arrive live while the app is open: `hooks/useLiveRefresh.ts` listens to Supabase Realtime
  on `rides`, `ride_requests` and `ride_offers` (migration 016) and refreshes at once, with a
  30-second timed check as a backup. There are no push notifications.

`docs/trip-flow-plan.md` holds the decisions behind these rules and the test record.

### Database

- Tables: `users`, `drivers`, `rides`, `ride_requests`, `ride_offers`, `saved_places`,
  `recent_places`, `delivery_stores` and `delivery_items`.
- Statuses: rides `scheduled`, `in_progress`, `completed`, `cancelled`. Searches `open`,
  `accepted`, `cancelled`. Offers `pending`, `accepted`, `declined`, `taken`, `cancelled`, with
  `pickedUpAt`, `droppedOffAt`, `noShowAt` and `cancelledByDriver`.
- Functions the app calls: `become_driver`, `accept_request`, `decline_offer`, `save_plan`,
  `cancel_booking`, `cancel_ride`, `start_trip`, `mark_stop`, `finish_trip`, `end_trip_early`.
  Requests are sent through the `payments` Edge Function (`send_offer_paid`); `send_offer` is
  closed to the app.
- Rides and requests have a `kind`: `ride` or `delivery` (migration 019). A delivery order is a
  request with its cart in `"orderItems"`, priced by the database as its items plus the driver's
  price per km over the store-to-drop-off distance (020). It is picked up at the trip's start, and
  counts as picked up when the trip starts.
- Scripts `001` to `020` in `supabase/migrations/` have all been run.

### Placeholders and known gaps

- Car details, trip counts and "min away" are made up from the ride id (`lib/driverExtras.ts`).
- Drivers are not paid out (that needs Stripe Connect); the Wallet shows what they earned.
- `ride_requests."needsApproval"` is still written as `false` in `lib/rides.ts` and can be removed
  with that column.
- A rider's trip cards show the driver's start and destination, not the rider's own.
- Push notifications are the next planned phase (`SPEC.md`, phase 8). Ask the user before starting:
  they must set up the Firebase credentials themselves.
- Open decision: whether **Finish trip** should keep counting riders not marked as dropped off as
  completed.
