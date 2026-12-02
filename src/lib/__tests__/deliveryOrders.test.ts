// The order helpers also read the database; the tests only use the pure parts.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-location', () => ({}));

/* eslint-disable import/first */
import { deliveryStop, orderStage, orderStatus, orderTotal, type ActiveOrder } from '@/lib/deliveryOrders';
import type { PickupStop } from '@/lib/pickupPlanner';
import { finishWarning, tripWords } from '@/lib/tripWords';
/* eslint-enable import/first */

const stop = (requestId: string, type: PickupStop['type']): PickupStop => ({ requestId, type, lat: 53.5, lng: -113.5 });
const order = (over: Partial<ActiveOrder> = {}): ActiveOrder => ({
  requestId: 'me',
  rideId: 'trip',
  offerStatus: 'pending',
  rideStatus: 'scheduled',
  departAt: '2026-12-01T22:00:00Z',
  driverName: 'Sam Lee',
  droppedOffAt: null,
  total: 12.5,
  items: [{ id: 'milk', qty: 2 }],
  dropoffText: 'Home',
  stops: [],
  ...over,
});

describe('order stage', () => {
  it('waits on the driver, then follows the trip', () => {
    expect(orderStage(order())).toBe('waiting');
    expect(orderStage(order({ offerStatus: 'accepted' }))).toBe('accepted');
    expect(orderStage(order({ offerStatus: 'accepted', rideStatus: 'in_progress' }))).toBe('on_the_way');
    expect(orderStage(order({ offerStatus: 'accepted', rideStatus: 'in_progress', droppedOffAt: 'now' }))).toBe('delivered');
  });
});

describe('delivery stop', () => {
  // Every order is picked up at the store first, then delivered in the planned order.
  const stops = [stop('a', 'pickup'), stop('me', 'pickup'), stop('a', 'dropoff'), stop('me', 'dropoff')];
  it('counts only the drop-offs', () => {
    expect(deliveryStop(stops, 'me')).toEqual({ number: 2, of: 2 });
    expect(deliveryStop(stops, 'a')).toEqual({ number: 1, of: 2 });
  });
  it('is unknown before there is a plan', () => {
    expect(deliveryStop([], 'me')).toBeNull();
  });
});

describe('order status chip', () => {
  it('says who the order is waiting on', () => {
    expect(orderStatus(order())).toMatchObject({ title: 'Order sent', detail: 'Waiting on Sam Lee' });
  });
  it('says when the driver leaves', () => {
    expect(orderStatus(order({ offerStatus: 'accepted' })).detail).toMatch(/^Leaves /);
  });
  it('says which stop the customer is once the trip is under way', () => {
    const live = order({ offerStatus: 'accepted', rideStatus: 'in_progress', stops: [stop('x', 'dropoff'), stop('me', 'dropoff')] });
    expect(orderStatus(live)).toMatchObject({ title: 'On the way', detail: "You're stop 2 of 2" });
  });
  it('says when it was delivered', () => {
    const done = order({ offerStatus: 'accepted', rideStatus: 'in_progress', droppedOffAt: 'now' });
    expect(orderStatus(done).title).toBe('Delivered');
  });
});

describe('trip words', () => {
  it('reads a delivery trip as orders and customers', () => {
    const words = tripWords('delivery');
    expect(words.stop('dropoff', 'Sam')).toBe('Deliver to Sam');
    expect(words.dropped).toBe('Delivered');
    expect(words.asking(3)).toBe('ordered 3 items');
    expect(words.title(true, 0)).toBe('New order');
    expect(words.title(false, 2)).toBe('2 orders');
  });
  it('keeps the ride wording', () => {
    const words = tripWords('ride');
    expect(words.stop('pickup', 'Sam')).toBe('Pick up Sam');
    expect(words.title(false, 0)).toBe('Trip posted');
  });
});

describe('order total', () => {
  it('is the items plus the price per km over the store-to-drop-off distance', () => {
    expect(orderTotal(10.25, 0.5, 7.7)).toBe(14.1);
    expect(orderTotal(8.77, 0, 3)).toBe(8.77);
  });
});

describe('finish warning on a delivery trip', () => {
  const done = { requestId: 'a', pickedUpAt: 'x', droppedOffAt: 'y' };
  const left = { requestId: 'b', pickedUpAt: 'x', droppedOffAt: null };
  it('talks about orders, not passengers', () => {
    expect(finishWarning([done], 'delivery')).toBe('Every order is delivered. The trip will move to History.');
    expect(finishWarning([done, left], 'delivery')).toMatch(/^1 order is not marked delivered/);
  });
  it('keeps the ride wording for rides', () => {
    expect(finishWarning([done])).toBe('Everyone is dropped off. The trip will move to History.');
  });
});
