import type { PickupStop } from '@/lib/pickupPlanner';
import type { RiderTrip } from '@/lib/riderTrip';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// eslint-disable-next-line import/first
import { pickupStopNumber, riderStage, riderStageNote } from '@/lib/riderTrip';

const at = { lat: 53.5, lng: -113.5 };
const stops: PickupStop[] = [
  { ...at, type: 'pickup', requestId: 'other' },
  { ...at, type: 'pickup', requestId: 'me' },
  { ...at, type: 'dropoff', requestId: 'other' },
  { ...at, type: 'dropoff', requestId: 'me' },
];
const trip = (over: Partial<RiderTrip> = {}): RiderTrip => ({
  requestId: 'me',
  rideId: 'ride',
  rideStatus: 'scheduled',
  driverName: 'Sam',
  destination: 'West Edmonton Mall',
  departAt: '2026-11-30T18:00:00Z',
  pickedUpAt: null,
  droppedOffAt: null,
  route: [],
  stops,
  ...over,
});

describe('riderStage', () => {
  it('follows the trip from booked to dropped off', () => {
    expect(riderStage(trip())).toBe('booked');
    expect(riderStage(trip({ rideStatus: 'in_progress' }))).toBe('driver_on_way');
    expect(riderStage(trip({ rideStatus: 'in_progress', pickedUpAt: 'x' }))).toBe('in_car');
    expect(riderStage(trip({ rideStatus: 'in_progress', pickedUpAt: 'x', droppedOffAt: 'y' }))).toBe('dropped_off');
  });
});

describe('pickupStopNumber', () => {
  it("gives the rider's pickup as a stop number", () => {
    expect(pickupStopNumber(stops, 'me')).toEqual({ number: 2, of: 4 });
    expect(pickupStopNumber(stops, 'other')).toEqual({ number: 1, of: 4 });
  });

  it('is null without a plan', () => {
    expect(pickupStopNumber([], 'me')).toBeNull();
  });
});

describe('riderStageNote', () => {
  it('says who the trip is booked with', () => {
    expect(riderStageNote(trip())).toBe('Booked with Sam');
  });

  it('says the driver is on the way, with the stop number when others come first', () => {
    expect(riderStageNote(trip({ rideStatus: 'in_progress' })))
      .toBe('Sam is on the way · your pickup is stop 2 of 4');
    expect(riderStageNote(trip({ rideStatus: 'in_progress', requestId: 'other' })))
      .toBe('Sam is on the way to pick you up');
  });

  it('names the destination once picked up', () => {
    expect(riderStageNote(trip({ rideStatus: 'in_progress', pickedUpAt: 'x' }))).toBe('On your way to West Edmonton Mall');
  });
});
