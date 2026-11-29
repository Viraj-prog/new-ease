# Deferred Android tests

Device tests still to run. Tests that passed in the two-device test on 2026-11-25 are listed at the
end; see `docs/trip-flow-plan.md` for that record.

## High priority

1. **Live overlap and rollback.** Schedule a second ride just after the original route of the first ride ends. From Android, accept a rider whose pickup plan would extend the first ride into the second. Expect “The pickup plan would overlap another scheduled ride.” In Supabase, compare the ride’s `plan`, the request’s status, `acceptedRideId` and price, and all associated offers before and after. Expect every value to stay unchanged, including any other pending offers.
2. **Tap Retry after an OSRM failure.** Keep Supabase reachable and temporarily block or time out OSRM for an uncached acceptance. Tap Accept and verify the pending request and prior plan are unchanged. Restore OSRM and tap **Retry**. Expect one acceptance and one complete saved plan. Repeat from Home and **Ride requests**.
3. **Live cap rejection with real passengers.** Use real rider accounts on a ride where adding one request produces no valid route within every passenger’s 1.5× cap. Record the accepted list, the candidate’s offer status and the existing plan before tapping Accept. Expect “Accepting this passenger would make another passenger’s ride too long” and unchanged Supabase rows. If the list filters the request first, verify it is unavailable and use a request that becomes invalid between list refresh and acceptance to exercise the accept-time guard.
4. **Two different rider accounts on one ride.** So far only one rider account booked the same ride twice. Repeat with two accounts and check each rider sees only their own booking, fare and notices.
5. **Expired search refused at accept.** Make a driver accept a search more than an hour past its time (for example from a screen left open). Expect “This passenger’s search has expired” and no booking.

## Driver scheduling

- **Verify stored price and ride status.** Schedule a ride with a nonzero price per kilometre and inspect the row in Supabase. Expect the entered `pricePerKm` and `status = scheduled`.
- **Verify both non-overlapping rides persisted.** Schedule two rides for the same driver and date with enough time between them. After an overlapping third attempt is rejected, open **Scheduled Trips** or inspect Supabase. Expect both original rides to remain and no third ride. The overlap warning itself was already confirmed.

## Passenger search and fare

- **Verify day and account exclusions.** From the same account that posted one ride, search as a rider with a matching ride from a different driver on the selected date and another on a different date. Expect the other driver’s same-day ride only.
- **Verify stored direct trip metrics.** Preview and search for a known rider route, then inspect the new request in Supabase. Expect `directKm` and `directMin` to match the preview’s direct route, before the request is accepted.

## Offers

- **First driver to accept wins.** Send one rider request to matching drivers A and B. Verify both offers share the same request ID in Supabase. Accept from A. Refresh B’s request list and the rider’s Scheduled Trips. Expect one accepted booking with A, B’s offer closed, and the rider absent from B’s available requests.
- **Rider stays put after a driver cancels, with the app closed.** Cancel a scheduled ride that has an accepted rider while the rider’s app is closed, then open it. Expect only the cancellation notice: nothing opens by itself, and the search stays under **Scheduled Trips → Pending** with **Find drivers**.

## Pickup planning

- **Three passengers and persisted stop order.** Accept three compatible riders, using both Home and **Ride requests**. Verify every pickup precedes its matching drop-off and each rider’s routed onboard duration is within 1.5× their direct time. Check numbered markers, list labels, kilometres and duration, then reopen the ride and verify the same saved plan is shown.
- **Recheck remaining candidates.** Keep both a pending offer and a nearby searching rider on the list before accepting a passenger. After acceptance, expect remaining eligible requests to show fare and extra kilometres against the updated plan. A candidate who violates any cap, maximum divergence, or travel direction should be hidden or explained as unavailable.
- **Verify candidate fare and distance.** For a matching request, compare the displayed fare with the driver’s rate multiplied by the rider’s direct kilometres. Compare extra kilometres with the full candidate route distance minus the current plan distance, or the original route distance when there is no plan.
- **Replan after rider cancellation, with two riders.** Accept two riders, cancel one booking as the rider, then reopen the ride as the driver. Expect the saved plan to omit the cancelled rider’s stops and the map and totals to reflect the remaining rider.
- **Verify lazy evaluation and caching.** Use a ride with more than ten candidates. Open the requests list and observe network activity during refresh and ordinary rerenders. Expect candidate work to start in limited batches and repeated work for unchanged stops to reuse cached routing results.

## Start, Resume, and Finish

- **Start a ride with no passengers from Scheduled Trips.** From **Scheduled Trips → Pending**, tap **Start trip** on a ride with no accepted passengers. Expect Google Maps to use the ride’s own start and destination.
- **Split a long route.** Start a ride whose plan has more than three intermediate stops. Expect the first Maps leg to hold the first three stops and the next stop as its destination. After marking those stops, **Resume** should open the next stretch, and the last one should end at the ride destination.
- **Resume after relaunching the app.** Close the app during a trip, reopen it, and tap **Resume**. Expect Maps to open from the phone’s position with only the stops not yet marked.
- **Browser fallback.** Disable Google Maps on the Android test device, then tap **Start trip** or **Resume**. Expect the browser to open the ordered directions. Re-enable Maps afterward.
- **Enforce in-progress rules.** Start a ride with an accepted passenger and a pending offer. Confirm the pending offer closes and the accepted passenger stays booked. Verify that an attempted accept or rider cancellation from a stale screen is rejected by Supabase without changing the ride or booking.
- **Finish with two fares.** Finish an in-progress ride that has two accepted riders with distinct fares. Expect `status = completed`, a populated `completedAt`, disappearance from Pending, and each passenger’s fare in History.

## Passed on 2026-11-25

Open search in Pending and its Cancel; accepting a searching rider and a sent request; decline; a rider cancelling a booking; a driver cancelling before the start, after it, and after a drop-off; two bookings on one ride with numbered stops; **Resume** opening only the remaining stops; Picked up, Dropped off and No show; the pickup, drop-off and destination prompts; finishing with a rider not marked; the overdue popup’s buttons; the database refusing a request from an expired search; an in-progress ride in Pending and a finished ride in History.
