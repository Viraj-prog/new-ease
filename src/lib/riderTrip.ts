import type { Pt } from '@/lib/geo';
import type { PickupStop } from '@/lib/pickupPlanner';
import type { RideStatus } from '@/lib/rides';
import { supabase } from '@/lib/supabase';

// Rider: the booked trip that is coming up or under way, and how far along it is.

export type RiderTrip = {
  requestId: string;
  rideId: string;
  rideStatus: RideStatus;
  driverName: string;
  destination: string;
  departAt: string | null;
  pickedUpAt: string | null;
  droppedOffAt: string | null;
  // The driver's planned route and stops, when a plan has been saved.
  route: Pt[];
  stops: PickupStop[];
};

export type RiderStage = 'booked' | 'driver_on_way' | 'in_car' | 'dropped_off';

// Where the rider is in their trip. Only the rider's own pickup and drop-off are known to them;
// other riders' progress is private.
export function riderStage(trip: Pick<RiderTrip, 'rideStatus' | 'pickedUpAt' | 'droppedOffAt'>): RiderStage {
  if (trip.droppedOffAt) return 'dropped_off';
  if (trip.pickedUpAt) return 'in_car';
  return trip.rideStatus === 'in_progress' ? 'driver_on_way' : 'booked';
}

// The rider's pickup as a stop number in the driver's plan ("stop 2 of 4"), or null with no plan.
export function pickupStopNumber(stops: readonly PickupStop[], requestId: string) {
  const index = stops.findIndex((s) => s.type === 'pickup' && s.requestId === requestId);
  return index < 0 ? null : { number: index + 1, of: stops.length };
}

// The short line the Home card shows for each stage.
export function riderStageNote(trip: RiderTrip) {
  const stage = riderStage(trip);
  const stop = pickupStopNumber(trip.stops, trip.requestId);
  switch (stage) {
    case 'booked':
      return `Booked with ${trip.driverName}`;
    case 'driver_on_way':
      return stop && stop.number > 1
        ? `${trip.driverName} is on the way · your pickup is stop ${stop.number} of ${stop.of}`
        : `${trip.driverName} is on the way to pick you up`;
    case 'in_car':
      return `On your way to ${trip.destination}`;
    case 'dropped_off':
      return 'You have been dropped off';
  }
}

type Row = {
  requestId: string;
  status: string;
  pickedUpAt: string | null;
  droppedOffAt: string | null;
  noShowAt: string | null;
  ride_requests: { passengerId: string; dropoffText: string | null };
  rides: {
    rideId: string;
    status: RideStatus;
    departAt: string | null;
    driverEndLocation: string;
    route: { points?: Pt[] } | null;
    plan: { points?: Pt[]; stops?: PickupStop[] } | null;
    drivers: { users: { firstName: string | null; lastName: string | null } | null } | null;
  } | null;
};

// The rider's next booked trip that is not over for them: started trips first, then the soonest.
export async function loadRiderTrip(passengerId: string): Promise<RiderTrip | null> {
  const { data, error } = await supabase
    .from('ride_offers')
    .select(
      `requestId, status, pickedUpAt, droppedOffAt, noShowAt,
       ride_requests!inner(passengerId, dropoffText),
       rides!inner ( rideId, status, departAt, driverEndLocation, route, plan,
                     drivers ( users ( firstName, lastName ) ) )`,
    )
    .eq('ride_requests.passengerId', passengerId)
    // Delivery orders show on the Delivery page instead.
    .eq('ride_requests.kind', 'ride')
    .eq('status', 'accepted')
    .in('rides.status', ['scheduled', 'in_progress'])
    .is('droppedOffAt', null)
    .is('noShowAt', null);
  if (error) throw error;

  const trips = ((data ?? []) as unknown as Row[])
    .filter((r) => r.rides)
    .map((r): RiderTrip => {
      const ride = r.rides!;
      const u = ride.drivers?.users;
      const name = u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() : '';
      return {
        requestId: r.requestId,
        rideId: ride.rideId,
        rideStatus: ride.status,
        driverName: name || 'Your driver',
        destination: r.ride_requests.dropoffText?.trim() || ride.driverEndLocation,
        departAt: ride.departAt,
        pickedUpAt: r.pickedUpAt,
        droppedOffAt: r.droppedOffAt,
        route: ride.plan?.points ?? ride.route?.points ?? [],
        stops: ride.plan?.stops ?? [],
      };
    });
  trips.sort((a, b) =>
    Number(b.rideStatus === 'in_progress') - Number(a.rideStatus === 'in_progress')
    || (a.departAt ?? '').localeCompare(b.departAt ?? ''));
  return trips[0] ?? null;
}
