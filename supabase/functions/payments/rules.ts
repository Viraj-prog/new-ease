// The payment rules on their own, with no imports, so the app's unit tests can check them
// (src/lib/__tests__/paymentRules.test.ts). index.ts uses them to settle each hold.

// A search stays open for an hour after its time (src/lib/expiry.ts).
export const SEARCH_GRACE_MS = 60 * 60 * 1000;

export type HeldBooking = {
  status: string;
  noShowAt: string | null;
  riderCancelledAt: string | null;
  rides: { status: string };
  ride_requests: { status: string | null; departAt: string | null };
};

// What should happen to one held booking now: keep holding, charge, or release.
export function decide(o: HeldBooking, now = Date.now()): 'keep' | 'charge' | 'release' {
  if (o.noShowAt || o.riderCancelledAt) return 'charge';
  const ride = o.rides.status;
  if (o.status === 'accepted') {
    if (ride === 'completed') return 'charge';
    if (ride === 'scheduled' || ride === 'in_progress') return 'keep';
    return 'release';
  }
  if (o.status === 'pending') {
    const expired = !!o.ride_requests.departAt && Date.parse(o.ride_requests.departAt) < now - SEARCH_GRACE_MS;
    const open = o.ride_requests.status === 'open' || o.ride_requests.status === 'pending';
    return ride === 'scheduled' && open && !expired ? 'keep' : 'release';
  }
  // Declined, taken by another driver, cancelled by the rider before the start, or by the driver.
  return 'release';
}
