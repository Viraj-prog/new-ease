# Trip flow fixes: plan

Agreed by Fortune on 2026-11-25. Steps 2 to 11 are done and pushed on `fixing-fn`, with database
scripts `012` to `015` run. Step 12 (testing) is mostly done. Viraj's agreement (step 1) is still
marked open.

The problems below were found by reading the app code and the scripts in `supabase/`, not by
testing every case. The live database may differ from those scripts.

## Rule for every step: keep the UI consistent

Anything new or changed must look and behave like the rest of the app.

- Colours come from `src/styles/theme.ts` (both light and dark) and fonts from
  `src/styles/fonts.ts`. No new hard-coded colours.
- Buttons use `PressButton`. Icons use `Icon`, or Ionicons where the set has no match.
- Cards: `card` background, 1 px `border`, rounded corners (18).
- Reuse existing pieces before making new ones: `SegmentedToggle`, `SettingPopup`, `PopupShell`,
  `InlineNotice`, `ConfirmDialog`, and the History rows in `TripHistory.tsx`.
- Check each changed screen in dark mode, light mode and with large text.

Differences that exist today. Settle each one when its screen is next changed:

| Difference | Where |
| --- | --- |
| **Preview Route** is a pill; **Schedule Ride**, **Find driver** and popup buttons have squarer corners | plan page, route preview, popups |
| **Preview Route** has white text in light mode; other blue buttons have dark text | same |
| History rows and folder headings have no press effect; other buttons ripple | whole app |
| Pending uses the older ride card; History uses the new rows | Scheduled Trips |

Step 7 settled the last one: Pending now has its own card in the same style, and Scheduled Trips
uses the app's popup instead of the phone's. Step 10 replaced the last native alerts in the trip
buttons. The first three differences are still open.

## Decisions

1. Searches expire 1 hour after their time. A driver is asked about an unstarted ride after 3 hours.
2. One open search per rider per day. (This rules out separate morning and evening searches.)
3. Navigation opens Google Maps with the **remaining** stops. The driver marks stops done.
4. **A driver cancelling** (changed 2026-11-25): the rider only gets an in-app notice and stays
   on the page they are on; the app opens nothing by itself. Under way, riders waiting or in the
   car are cancelled and not put back to searching, and riders already dropped off stay
   completed (needs `015`). Before the start, riders go back to searching and can choose
   **Find drivers** in Scheduled Trips.
5. Arrival: ask the driver to confirm when they return to the app near a stop. No background
   location tracking.

## Problems and fixes

**A. Searches and rides that never end.** An open search cannot be cancelled and can be accepted
after the rider gave up; searches pile up; rides never expire.
Fix: list open searches in Pending with **Find drivers** and **Cancel**; cancel abandoned and
duplicate searches; hide expired ones, then have the database refuse them; ask the driver about an
overdue ride (the `ui-changes` branch has `OverdueTripPrompt.tsx` to adapt).

**B. Telling the other person.** Cancellations, declines and trip starts can go unnoticed; the
driver's Home can show a rider who has cancelled, and names only one passenger.
Fix: one in-app checker (every 10 seconds) for accepted, declined, cancelled, started, finished and
new requests; build the booked list from fresh data and show every passenger. Push notifications
come later.

**C. Running a trip.** The app is not told when navigation ends; **Resume** reopens stops already
visited; a started trip cannot be aborted.
Fix: save Picked up / Dropped off / No show for each rider; open Maps with remaining stops; arrival
prompt; **End trip early** (now called **Cancel trip**).

**D. Home and Pending.** Switching to Driving can replace the plan form with the active ride; Home
shows only the earliest ride; Pending follows the role switch.
Fix: keep the form while scheduling and show the active ride as a small card; show the next ride on
Home; show driving and riding trips together in Pending; make Back leave the ride view.

## Steps

| # | Change | Main files | Database | Status |
| --- | --- | --- | --- | --- |
| 1 | Commit the current work; agree this plan | none | no | committed; plan awaiting Viraj |
| 2 | Split the large Home screen without changing behaviour; remove unused `TripNavigation.tsx` and `RideStatusPopup.tsx` | `index.tsx`, new Home components | no | committed |
| 3 | List open searches in Pending with Cancel | `rides.ts`, `useMyRides.ts`, `rides.tsx` | no | committed |
| 4 | Close abandoned and duplicate searches; hide expired ones | `usePassengerFlow.ts`, `rides.ts`, Home | no | committed |
| 5 | Add the trip-updates checker; replace the cancellation notices | new hook, drawer layout, recovery hook | no | committed |
| 6 | Fix stale bookings and list all passengers | `useDriverFlow.ts`, `TripSheet.tsx`, `rides.ts` | no | committed |
| 7 | Fix Home, Back and Pending flows | Home components, `rides.tsx` | no | committed |
| 8 | Overdue ride popup, including forgotten in-progress trips | new component, drawer layout | no | committed |
| 9 | Refuse expired requests and acceptances | migration `012` | **yes** | committed; `012` run |
| 10 | Stop progress, stop buttons, Resume and arrival prompt | migration `013`, lifecycle and Maps files | **yes** | committed; `013` run |
| 11 | End trip early (now **Cancel trip**); correct History for each rider | migrations `014` and `015`, lifecycle and History files | **yes** | committed; `014` and `015` run |
| 12 | Test every case with two accounts; then plan push notifications | none | later | mostly tested |

### Tested on 2026-11-25 (phone as rider, emulator as driver)

Worked:

- Searching skips a ride more than an hour old; the open search shows in Scheduled Trips and can be
  cancelled.
- A driver accepts a searching rider and a sent request, and declines one.
- Two bookings on one ride (the same rider account twice): numbered stops, one card per passenger,
  and **Resume** opening only the remaining stops.
- Picked up, Dropped off, No show, and the pickup, drop-off and destination arrival prompts. The
  last two used a position set in code, because the emulator's location stopped updating.
- Finishing with a passenger not marked dropped off: warning, then Completed for the rider.
- The rider cancelling a booking; the driver cancelling before the start, after it, and after a
  drop-off.
- Overdue popup: **Start trip**, **Cancel ride** and **Finish trip**.
- The database refusing a request sent from an expired search.

Changed or fixed while testing: a driver cancelling only notifies the rider; the arrival prompt
asks only about the next stop; Home no longer shows an empty plan form after the overdue popup
closes a ride; **Still driving?** appears for a ride started from that popup.

Still to test: two different rider accounts on one ride, a ride long enough to need a second Google
Maps leg, and the database refusing a driver who accepts an expired search.

Seen but not changed:

- A rider's Pending and History show the driver's start and destination, not their own.
- A rider already dropped off shows **In progress** until the whole trip closes.
- Vehicle details and "min away" are made up from the ride's id (`driverExtras.ts`).
- Nothing limits how much extra distance or pickup wait a set of passengers adds for the driver.
- Tapping a rider's dot on the driver's map did not open the request on the emulator (**View
  requests** works).
- The emulator driver account shows as "Driver", probably because it has no name saved.

Database steps (9 to 11): the script is written first, run by hand in the Supabase SQL editor, and
app code that depends on it is added only after it is confirmed to have worked. Agree step 10
together, because it changes how Google Maps routes are built.
