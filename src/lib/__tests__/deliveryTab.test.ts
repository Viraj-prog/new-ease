// Everything behind the Delivery tab: the store, the cart, finding delivery trips, placing an order,
// following it, and what the order page and the Wallet show. The database and the road router are
// replaced by fakes: each query records what it asked for and gets the rows set for its table.

type Call = { table: string; ops: [string, unknown[]][] };
const mockCalls: Call[] = [];
let mockRows: Record<string, { data: unknown; error: unknown }> = {};
function mockQuery(table: string) {
  const call: Call = { table, ops: [] };
  mockCalls.push(call);
  const query: unknown = new Proxy({}, {
    get(_, prop) {
      // Awaiting the query gives the rows set for its table.
      if (prop === 'then') {
        return (done: (v: unknown) => unknown, fail: (e: unknown) => unknown) =>
          Promise.resolve(mockRows[table] ?? { data: [], error: null }).then(done, fail);
      }
      return (...args: unknown[]) => {
        call.ops.push([String(prop), args]);
        return query;
      };
    },
  });
  return query;
}
jest.mock('@/lib/supabase', () => ({ supabase: { from: (table: string) => mockQuery(table) } }));
jest.mock('@/lib/routing', () => ({ getRoute: jest.fn(), geocode: jest.fn(), getCurrentPoint: jest.fn(), UA: 'test' }));
jest.mock('expo-location', () => ({}));

/* eslint-disable import/first */
import {
  BUILT_IN, cartLines, categorySlot, itemsByCategory, loadCatalog, money, oneStore, STORE, subtotalOf, type Item,
} from '@/lib/delivery';
import {
  deliveryStop, loadActiveOrder, orderBreakdown, orderStage, orderStatus, orderTotal, placeOrder,
  searchDeliveryTrips, setOrderStore, type ActiveOrder, type DeliveryMatch,
} from '@/lib/deliveryOrders';
import type { PickupStop } from '@/lib/pickupPlanner';
import { getRoute } from '@/lib/routing';
import { finishWarning, tripWords } from '@/lib/tripWords';
import { walletLine, walletSummary } from '@/lib/wallet';
/* eslint-enable import/first */

const route = getRoute as jest.Mock;
const ops = (table: string) => mockCalls.filter((c) => c.table === table).flatMap((c) => c.ops);
const op = (table: string, name: string) => ops(table).filter(([n]) => n === name).map(([, args]) => args);

beforeEach(() => {
  mockCalls.length = 0;
  mockRows = {};
  route.mockReset();
});

const item = (id: string, price: number, category = 'Produce'): Item => ({
  id, storeId: STORE.id, name: id, unit: 'each', category, description: '', price, emoji: '',
});

describe('the store', () => {
  it('sells every sample item as one store, Ease Market', () => {
    expect(BUILT_IN).toHaveLength(1);
    expect(BUILT_IN[0].name).toBe('Ease Market');
    expect(BUILT_IN[0].items).toHaveLength(18);
    expect(BUILT_IN[0].items.every((i) => i.storeId === STORE.id)).toBe(true);
  });

  it('keeps every item id, so orders still match the database', () => {
    expect(BUILT_IN[0].items.map((i) => i.id)).toContain('walmart-bananas');
    expect(new Set(BUILT_IN[0].items.map((i) => i.id)).size).toBe(18);
  });

  it('lists the items in rows by category, in the order they first appear', () => {
    const rows = itemsByCategory([item('a', 1, 'Dairy'), item('b', 1, 'Home'), item('c', 1, 'Dairy'), item('d', 1, '')]);
    expect(rows.map((r) => [r.category, r.items.map((i) => i.id)])).toEqual([
      ['Dairy', ['a', 'c']], ['Home', ['b']], ['Other', ['d']],
    ]);
  });

  it('gives each known category its colour, and any other a steady one', () => {
    expect([categorySlot('Produce'), categorySlot('Dairy'), categorySlot('Bakery'), categorySlot('Home')]).toEqual([1, 4, 2, 0]);
    const slot = categorySlot('Frozen');
    expect(slot).toBe(categorySlot('Frozen'));
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(slot).toBeLessThan(5);
  });

  it('merges the database stores into one, with prices as numbers', async () => {
    mockRows.delivery_stores = { data: [{ id: 'a', name: 'A', tint: 'blue' }, { id: 'b', name: 'B', tint: 'red' }], error: null };
    mockRows.delivery_items = {
      data: [{ ...item('a-milk', 0), storeId: 'a', price: '4.49' }, { ...item('b-lamp', 0), storeId: 'b', price: '24.99' }],
      error: null,
    };
    const [store] = await loadCatalog();
    expect(store.name).toBe('Ease Market');
    expect(store.items.map((i) => [i.id, i.price, i.storeId])).toEqual([
      ['a-milk', 4.49, STORE.id], ['b-lamp', 24.99, STORE.id],
    ]);
  });

  it('falls back to the built-in items when the database cannot be read or is empty', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockRows.delivery_stores = { data: null, error: { message: 'offline' } };
    expect(await loadCatalog()).toBe(BUILT_IN);
    mockRows.delivery_stores = { data: [], error: null };
    expect(await loadCatalog()).toBe(BUILT_IN);
    warn.mockRestore();
  });

  it('merges stores given to it directly', () => {
    const one = oneStore([{ id: 'x', name: 'X', tint: 'green', items: [item('x-1', 1)] }]);
    expect(one).toMatchObject({ id: STORE.id, name: 'Ease Market' });
  });
});

describe('the cart', () => {
  const store = oneStore([{ id: 's', name: 'S', tint: 'blue', items: [item('milk', 1.89), item('bread', 3.1)] }]);

  it('keeps only items that are sold, with a quantity above zero', () => {
    expect(cartLines({ milk: 2, bread: 0, gone: 3 }, [store]).map((l) => [l.item.id, l.qty])).toEqual([['milk', 2]]);
    expect(cartLines({}, [store])).toEqual([]);
  });

  it('adds up in cents, so prices do not drift', () => {
    const lines = cartLines({ milk: 3, bread: 1 }, [store]);
    expect(subtotalOf(lines)).toBe(8.77);
    expect(subtotalOf([])).toBe(0);
    expect(money(8.77)).toBe('$8.77');
    expect(money(0)).toBe('$0.00');
  });
});

describe('the order total', () => {
  it('is the items plus the driver’s price per km over the store-to-drop-off distance', () => {
    expect(orderTotal(1.89, 0.5, 8.36)).toBe(6.07);
    expect(orderTotal(10.25, 0.5, 7.7)).toBe(14.1);
    expect(orderTotal(8.77, 0, 3)).toBe(8.77);
  });
});

describe('finding delivery trips', () => {
  // A trip from the store straight north, and a customer just beside it.
  const store = { lat: 53.48, lng: -113.5 };
  const end = { lat: 53.56, lng: -113.5 };
  const near = { lat: 53.52, lng: -113.502 };
  const far = { lat: 53.52, lng: -113.8 };
  const trip = (over: Record<string, unknown> = {}) => ({
    rideId: 'trip-1', startLat: store.lat, startLng: store.lng, endLat: end.lat, endLng: end.lng,
    tripMdd: 2, departAt: '2026-12-01T22:00:00Z', pricePerKm: 0.5,
    route: { points: [store, end], distanceKm: 9, durationMin: 12 },
    drivers: { driverRating: 4.8, mdd: 2, users: { firstName: 'Sam', lastName: 'Lee' } },
    ...over,
  });

  it('asks only for scheduled delivery trips by other drivers in the next 7 days, soonest first', async () => {
    mockRows.rides = { data: [], error: null };
    await searchDeliveryTrips(near, 'me', 5);
    expect(op('rides', 'eq')).toEqual([['kind', 'delivery'], ['status', 'scheduled']]);
    expect(op('rides', 'neq')).toEqual([['driverId', 'me']]);
    const [[, until]] = op('rides', 'lte') as [string, string][];
    expect(Date.parse(until) - Date.now()).toBeGreaterThan(6.9 * 24 * 3600e3);
    expect(Date.parse(until) - Date.now()).toBeLessThanOrEqual(7 * 24 * 3600e3);
    expect(op('rides', 'order')).toEqual([['departAt', { ascending: true }]]);
  });

  it('prices each trip from its store to the drop-off', async () => {
    mockRows.rides = { data: [trip()], error: null };
    route.mockResolvedValue({ points: [], distanceKm: 8.36, durationMin: 14 });
    const [found] = await searchDeliveryTrips(near, 'me', 1.89);
    expect(route).toHaveBeenCalledWith([store, near]);
    expect(found).toMatchObject({
      rideId: 'trip-1', driverName: 'Sam Lee', rating: 4.8, fare: 6.07, pickupKm: 0, deliveryKm: 8.36, deliveryMin: 14, start: store,
    });
  });

  it('leaves out trips too far away, with no price, no route, or no road to the drop-off', async () => {
    mockRows.rides = {
      data: [trip({ rideId: 'no-price', pricePerKm: null }), trip({ rideId: 'no-route', route: null }), trip({ rideId: 'ok' })],
      error: null,
    };
    route.mockResolvedValue({ points: [], distanceKm: 3, durationMin: 5 });
    expect((await searchDeliveryTrips(near, 'me', 1)).map((t) => t.rideId)).toEqual(['ok']);
    expect(await searchDeliveryTrips(far, 'me', 1)).toEqual([]);
    route.mockResolvedValue(null);
    expect(await searchDeliveryTrips(near, 'me', 1)).toEqual([]);
  });

  it('calls a driver with no name “Driver”', async () => {
    mockRows.rides = { data: [trip({ drivers: { driverRating: null, mdd: 2, users: { firstName: '', lastName: null } } })], error: null };
    route.mockResolvedValue({ points: [], distanceKm: 1, durationMin: 2 });
    expect((await searchDeliveryTrips(near, 'me', 1))[0].driverName).toBe('Driver');
  });

  it('passes a database error on', async () => {
    mockRows.rides = { data: null, error: new Error('down') };
    await expect(searchDeliveryTrips(near, 'me', 1)).rejects.toThrow('down');
  });
});

describe('placing an order', () => {
  it('saves an open delivery request with the cart and the drop-off', async () => {
    mockRows.ride_requests = { data: { id: 'order-1' }, error: null };
    const dropoff = { lat: 53.5, lng: -113.6 };
    const id = await placeOrder({ customerId: 'me', dropoff, dropoffText: ' Home ', items: [{ id: 'milk', qty: 2 }] });
    expect(id).toBe('order-1');
    const [[row]] = op('ride_requests', 'insert') as [Record<string, unknown>][];
    expect(row).toMatchObject({
      passengerId: 'me', kind: 'delivery', orderItems: [{ id: 'milk', qty: 2 }], status: 'open', dropoffText: 'Home',
      dropoffLat: 53.5, dropoffLng: -113.6, price: null,
    });
  });

  it('before sending, sets the order’s store and the distance its fee is priced on', async () => {
    mockRows.ride_requests = { data: null, error: null };
    const match = { start: { lat: 1, lng: 2 }, deliveryKm: 8.36, deliveryMin: 14 } as DeliveryMatch;
    await setOrderStore('order-1', match);
    expect(op('ride_requests', 'update')).toEqual([[{ pickupLat: 1, pickupLng: 2, directKm: 8.36, directMin: 14 }]]);
    expect(op('ride_requests', 'eq')).toEqual([['id', 'order-1'], ['status', 'open']]);
  });

  it('passes a refusal on', async () => {
    mockRows.ride_requests = { data: null, error: new Error('locked') };
    await expect(setOrderStore('order-1', { start: { lat: 0, lng: 0 }, deliveryKm: 1, deliveryMin: 1 } as DeliveryMatch))
      .rejects.toThrow('locked');
  });
});

describe('the active order', () => {
  const soon = new Date(Date.now() + 3600e3).toISOString();
  const longAgo = new Date(Date.now() - 3 * 3600e3).toISOString();
  const row = (over: Record<string, unknown> = {}, ride: Record<string, unknown> = {}) => ({
    requestId: 'order-1', status: 'pending', fare: '6.07', droppedOffAt: null,
    ride_requests: { passengerId: 'me', orderItems: [{ id: 'milk', qty: 1 }], dropoffText: 'Home' },
    rides: {
      rideId: 'trip-1', status: 'scheduled', departAt: soon, plan: { stops: [] },
      drivers: { users: { firstName: 'Sam', lastName: 'Lee' } }, ...ride,
    },
    ...over,
  });

  it('asks only for the customer’s delivery orders that are waiting or accepted on live trips', async () => {
    await loadActiveOrder('me');
    expect(op('ride_offers', 'eq')).toEqual([['ride_requests.passengerId', 'me'], ['ride_requests.kind', 'delivery']]);
    expect(op('ride_offers', 'in')).toEqual([['status', ['pending', 'accepted']], ['rides.status', ['scheduled', 'in_progress']]]);
  });

  it('reads the order, with its total as a number', async () => {
    mockRows.ride_offers = { data: [row()], error: null };
    expect(await loadActiveOrder('me')).toMatchObject({
      requestId: 'order-1', rideId: 'trip-1', offerStatus: 'pending', total: 6.07, driverName: 'Sam Lee',
      items: [{ id: 'milk', qty: 1 }], dropoffText: 'Home',
    });
  });

  it('shows an order under way first, then an accepted one, then one waiting', async () => {
    mockRows.ride_offers = {
      data: [
        row({ requestId: 'waiting' }),
        row({ requestId: 'accepted', status: 'accepted' }),
        row({ requestId: 'live', status: 'accepted' }, { status: 'in_progress' }),
      ],
      error: null,
    };
    expect((await loadActiveOrder('me'))?.requestId).toBe('live');
  });

  it('drops a request still waiting after its trip has left', async () => {
    mockRows.ride_offers = { data: [row({}, { departAt: longAgo })], error: null };
    expect(await loadActiveOrder('me')).toBeNull();
  });

  it('is null with no order', async () => {
    expect(await loadActiveOrder('me')).toBeNull();
  });
});

describe('the order chip and steps', () => {
  const stop = (requestId: string, type: PickupStop['type']): PickupStop => ({ requestId, type, lat: 0, lng: 0 });
  const order = (over: Partial<ActiveOrder> = {}): ActiveOrder => ({
    requestId: 'me', rideId: 'trip', offerStatus: 'pending', rideStatus: 'scheduled', departAt: null,
    driverName: 'Sam', droppedOffAt: null, total: 6.07, items: [], dropoffText: null, stops: [], ...over,
  });

  it('goes waiting, accepted, on the way, delivered', () => {
    expect(orderStage(order())).toBe('waiting');
    expect(orderStage(order({ offerStatus: 'accepted' }))).toBe('accepted');
    expect(orderStage(order({ offerStatus: 'accepted', rideStatus: 'in_progress' }))).toBe('on_the_way');
    expect(orderStage(order({ offerStatus: 'accepted', rideStatus: 'in_progress', droppedOffAt: 'now' }))).toBe('delivered');
  });

  it('keeps every chip short enough for one line', () => {
    const chips = [
      orderStatus(order()),
      orderStatus(order({ offerStatus: 'accepted', departAt: '2026-12-01T22:00:00Z' })),
      orderStatus(order({ offerStatus: 'accepted' })),
      orderStatus(order({ offerStatus: 'accepted', rideStatus: 'in_progress', stops: [stop('me', 'dropoff')] })),
      orderStatus(order({ offerStatus: 'accepted', rideStatus: 'in_progress' })),
      orderStatus(order({ offerStatus: 'accepted', rideStatus: 'in_progress', droppedOffAt: 'now' })),
    ];
    expect(chips.map((c) => `${c.title} · ${c.detail}`.replace(/Leaves .*/, 'Leaves TIME'))).toEqual([
      'Order sent · Waiting on Sam',
      'Accepted · Leaves TIME',
      'Accepted · Sam has it',
      'On the way · You\'re stop 1 of 1',
      'On the way · Sam is on the way',
      'Delivered · by Sam',
    ]);
    for (const c of chips) expect(`${c.title} · ${c.detail}`.length).toBeLessThanOrEqual(36);
  });

  it('counts only drop-offs for “stop n of m”', () => {
    const stops = [stop('a', 'pickup'), stop('me', 'pickup'), stop('a', 'dropoff'), stop('me', 'dropoff')];
    expect(deliveryStop(stops, 'me')).toEqual({ number: 2, of: 2 });
    expect(deliveryStop(stops, 'nobody')).toBeNull();
  });
});

describe('the order page', () => {
  const items = [item('milk', 1.89), item('eggs', 4.19)];

  it('shows each line, and the fee as what the total holds beyond the items', () => {
    const { lines, itemsCents, feeCents } = orderBreakdown(
      { total: 14.15, items: [{ id: 'milk', qty: 2 }, { id: 'eggs', qty: 1 }] }, items,
    );
    expect(lines.map((l) => l.item?.name)).toEqual(['milk', 'eggs']);
    expect(itemsCents).toBe(797);
    expect(feeCents).toBe(618);
  });

  it('shows no fee when the total is unknown or an item is no longer sold', () => {
    expect(orderBreakdown({ total: null, items: [{ id: 'milk', qty: 1 }] }, items).feeCents).toBeNull();
    expect(orderBreakdown({ total: 5, items: [{ id: 'gone', qty: 1 }] }, items).feeCents).toBeNull();
  });
});

describe('the driver’s words on a delivery trip', () => {
  const words = tripWords('delivery');

  it('names the people, stops and buttons for orders', () => {
    expect([words.someone, words.yours, words.booked]).toEqual(['A customer', 'Your customer', 'order on your trip']);
    expect(words.stop('pickup', 'Sam')).toBe("Pick up Sam's order");
    expect(words.stop('dropoff', 'Sam')).toBe('Deliver to Sam');
    expect(words.dropped).toBe('Delivered');
    expect(words.asking(1)).toBe('ordered 1 item');
    expect(words.asking(null)).toBe('ordered 0 items');
    expect(words.people(1)).toBe('1 order');
    expect(words.people(3)).toBe('3 orders');
  });

  it('titles the trip for each state', () => {
    expect([words.title(false, 0), words.title(true, 0), words.title(false, 1), words.title(false, 2)])
      .toEqual(['Delivery trip posted', 'New order', 'Order accepted', '2 orders']);
    expect(words.noneYet).toBe('No orders yet');
    expect(words.noneYetDetail('2 km')).toBe('Customers within your 2 km divergence can order on this trip.');
  });

  it('warns before finishing with orders not marked delivered', () => {
    const done = { requestId: 'a', pickedUpAt: 'x', droppedOffAt: 'y' };
    const left = { requestId: 'b', pickedUpAt: 'x', droppedOffAt: null };
    expect(finishWarning([done], 'delivery')).toBe('Every order is delivered. The trip will move to History.');
    expect(finishWarning([done, left], 'delivery')).toBe('1 order is not marked delivered. Finishing counts them as delivered.');
    expect(finishWarning([left, { ...left, requestId: 'c' }], 'delivery')).toMatch(/^2 orders are not marked/);
    expect(finishWarning(null, 'delivery')).toMatch(/^Could not check which orders/);
  });

  it('keeps the ride words on rides', () => {
    const ride = tripWords('ride');
    expect([ride.stop('dropoff', 'Sam'), ride.dropped, ride.title(true, 0)]).toEqual(['Drop off Sam', 'Dropped off', 'Trip request']);
    expect(finishWarning([{ requestId: 'a', pickedUpAt: null, droppedOffAt: null }]))
      .toBe('1 passenger has not been picked up. Finishing counts them as completed.');
  });
});

describe('the Wallet with deliveries', () => {
  it('names each delivery line', () => {
    expect(walletLine({ role: 'driver', delivery: true, otherName: 'Sam' })).toBe('Delivered for Sam');
    expect(walletLine({ role: 'driver', delivery: true, otherName: null })).toBe('Delivered for a customer');
    expect(walletLine({ role: 'rider', delivery: true, otherName: 'Alex' })).toBe('Order from Alex');
    expect(walletLine({ role: 'rider', delivery: false, otherName: null })).toBe('Rode with a driver');
    expect(walletLine({ role: 'driver', delivery: false, otherName: 'Sam' })).toBe('Drove Sam');
  });

  it('counts a completed delivery’s total as earned and spent', () => {
    const trip = {
      key: 'k', delivery: true, start: '', end: '', departAt: new Date().toISOString(), otherName: null,
      destination: '', destinationPoint: null, price: 6.07, estimated: false, statusLabel: 'Completed',
    };
    const summary = walletSummary([{ ...trip, role: 'driver' }, { ...trip, key: 'j', role: 'rider' }]);
    expect([summary.earned, summary.spent]).toEqual([6.07, 6.07]);
    expect(summary.entries.every((e) => e.delivery)).toBe(true);
  });
});
