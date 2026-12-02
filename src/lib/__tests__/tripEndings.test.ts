import type { Snapshot } from '@/lib/tripUpdates';
import type { StopProgress } from '@/lib/stopProgress';

// How trips and orders end, and what the screens and notices say then. Nothing here reads the
// database.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// eslint-disable-next-line import/first
import { orderEnd, orderStage } from '@/lib/deliveryOrders';
// eslint-disable-next-line import/first
import { riderStage, riderTripEnd } from '@/lib/riderTrip';
// eslint-disable-next-line import/first
import { finishWarning, tripWords } from '@/lib/tripWords';
// eslint-disable-next-line import/first
import { tripEvents } from '@/lib/tripUpdates';

describe('orderEnd', () => {
  it('is empty while the order is waiting or under way', () => {
    expect(orderEnd({ status: 'pending', rideStatus: 'scheduled' })).toBeNull();
    expect(orderEnd({ status: 'accepted', rideStatus: 'in_progress' })).toBeNull();
  });

  it('is completed once the driver finishes the trip', () => {
    expect(orderEnd({ status: 'accepted', rideStatus: 'completed' })).toBe('completed');
  });

  it('tells a driver cancelling from a decline and other endings', () => {
    expect(orderEnd({ status: 'cancelled', cancelledByDriver: true, rideStatus: 'in_progress' })).toBe('driver_cancelled');
    expect(orderEnd({ status: 'accepted', rideStatus: 'cancelled' })).toBe('driver_cancelled');
    expect(orderEnd({ status: 'declined', rideStatus: 'scheduled' })).toBe('declined');
    expect(orderEnd({ status: 'cancelled', rideStatus: 'scheduled' })).toBe('closed');
  });

  it('shows a completed order as delivered, even if it was never marked', () => {
    expect(orderStage({ offerStatus: 'accepted', rideStatus: 'completed', droppedOffAt: null, ended: 'completed' }))
      .toBe('delivered');
  });
});

describe('riderTripEnd', () => {
  const base = { status: 'accepted', droppedOffAt: null, noShowAt: null, rideStatus: 'in_progress' as const };

  it('is empty while the trip is coming up or under way', () => {
    expect(riderTripEnd(base)).toBeNull();
  });

  it('is finished when the rider is dropped off or the trip ends', () => {
    expect(riderTripEnd({ ...base, droppedOffAt: 'now' })).toBe('finished');
    expect(riderTripEnd({ ...base, rideStatus: 'completed' })).toBe('finished');
  });

  it('tells a no-show and a driver cancelling apart', () => {
    expect(riderTripEnd({ ...base, status: 'cancelled', noShowAt: 'now' })).toBe('no_show');
    expect(riderTripEnd({ ...base, status: 'cancelled', cancelledByDriver: true })).toBe('driver_cancelled');
    expect(riderTripEnd({ ...base, status: 'cancelled' })).toBe('cancelled');
  });

  it('shows the dropped-off step once the trip has finished', () => {
    expect(riderStage({ rideStatus: 'completed', pickedUpAt: 'now', droppedOffAt: null, ended: 'finished' }))
      .toBe('dropped_off');
  });
});

describe('finish popup', () => {
  it('says no one is left, rather than everyone dropped off, when the trip is empty', () => {
    expect(finishWarning([])).toBe('No passengers are left on this trip. The trip will move to History.');
    expect(finishWarning([], 'delivery')).toBe('There are no orders on this trip. The trip will move to History.');
  });

  it('still says everyone is dropped off when they are', () => {
    const done: StopProgress = { requestId: 'a', pickedUpAt: 'x', droppedOffAt: 'y' };
    expect(finishWarning([done])).toBe('Everyone is dropped off. The trip will move to History.');
  });
});

describe('words for someone with no name', () => {
  it('calls a delivery customer a customer', () => {
    expect(tripWords('delivery').them).toBe('your customer');
    expect(tripWords('ride').them).toBe('your passenger');
  });
});

describe('notices when a trip ends', () => {
  type State = Snapshot[string];
  const base: State = {
    side: 'rider', delivery: false, offer: 'accepted', ride: 'in_progress', byDriver: false, noShow: false,
    endedEarly: false, dropped: false, destination: 'West Edmonton Mall', otherId: 'someone',
  };
  const snap = (over: Partial<State> = {}): Snapshot => ({ 'rider:o1': { ...base, ...over } });
  const titles = (a: Snapshot, b: Snapshot) => tripEvents(a, b).map((e) => e.title);

  it('tells the rider they were dropped off', () => {
    expect(titles(snap(), snap({ dropped: true }))).toEqual(['You have been dropped off']);
  });

  it('tells the customer their order is complete when the driver finishes', () => {
    const order = { delivery: true, dropped: true };
    expect(titles(snap(order), snap({ ...order, ride: 'completed' }))).toEqual(['Order complete']);
  });
});
