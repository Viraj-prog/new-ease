import { isExpired, searchCutoff } from './expiry';
import { classifyTrip, type Pt } from './geo';
import type { PickupStop } from './pickupPlanner';
import type { Item } from './delivery';
import { getRoute } from './routing';
import { saveRequest, type OrderLine, type Result, type RideStatus } from './rides';
import { supabase } from './supabase';

// Customers' side of deliveries (docs/delivery-plan.md). Orders are ride requests of kind
// 'delivery', sent to a driver's delivery trip.

// Orders can only go on trips leaving within this time: a card hold lasts 7 days.
const ORDER_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

type TripRow = {
  rideId: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  tripMdd: number | null;
  departAt: string;
  pricePerKm: number | null;
  route: { points: Pt[]; distanceKm: number; durationMin: number } | null;
  drivers: { driverRating: number | null; mdd: number | null; users: { firstName: string | null; lastName: string | null } | null } | null;
};

const fullName = (u: { firstName: string | null; lastName: string | null } | null | undefined) =>
  (u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() : '') || 'Driver';

// A delivery trip that can carry the order: its total and the store-to-drop-off road distance
// the delivery fee is priced on.
export type DeliveryMatch = Result & { deliveryKm: number; deliveryMin: number };

// The order's total with one driver: the items plus their price per km over the road distance
// from their store to the drop-off, in dollars and cents.
export const orderTotal = (itemsTotal: number, pricePerKm: number, km: number) =>
  Math.round((itemsTotal + pricePerKm * km) * 100) / 100;

// Delivery trips in the next 7 days whose route passes within the driver's divergence of the
// drop-off, soonest first, each with the order's total for that driver.
export async function searchDeliveryTrips(dropoff: Pt, customerId: string, itemsTotal: number): Promise<DeliveryMatch[]> {
  const { data, error } = await supabase
    .from('rides')
    .select(
      `rideId, startLat, startLng, endLat, endLng, tripMdd, departAt, pricePerKm, route,
       drivers ( driverRating, mdd, users ( firstName, lastName ) )`,
    )
    .eq('kind', 'delivery')
    .eq('status', 'scheduled')
    .neq('driverId', customerId)
    .gte('departAt', searchCutoff())
    .lte('departAt', new Date(Date.now() + ORDER_WINDOW_MS).toISOString())
    .order('departAt', { ascending: true });
  if (error) throw error;

  const list: DeliveryMatch[] = [];
  for (const r of (data ?? []) as unknown as TripRow[]) {
    const points = r.route?.points;
    if (!points?.length || !r.route || r.pricePerKm == null) continue;
    const start = { lat: r.startLat, lng: r.startLng };
    // The order is picked up at the store, where the trip starts.
    const c = classifyTrip(points, start, dropoff, r.tripMdd ?? r.drivers?.mdd ?? 2);
    if (c.zone === 'out') continue;
    // The fee is priced on the road from this driver's store to the drop-off.
    const leg = await getRoute([start, dropoff]);
    if (!leg) continue;
    list.push({
      deliveryKm: leg.distanceKm,
      deliveryMin: leg.durationMin,
      rideId: r.rideId,
      driverName: fullName(r.drivers?.users),
      rating: r.drivers?.driverRating ?? null,
      departAt: r.departAt,
      fare: orderTotal(itemsTotal, r.pricePerKm, leg.distanceKm),
      pickupKm: 0,
      dropoffKm: c.dropoffKm,
      tripKm: r.route.distanceKm,
      tripMin: r.route.durationMin,
      route: points,
      start,
      end: { lat: r.endLat, lng: r.endLng },
    });
  }
  return list;
}

// A new order for this cart and drop-off, not yet sent to any driver.
export function placeOrder(args: { customerId: string; dropoff: Pt; dropoffText: string; items: OrderLine[] }) {
  return saveRequest({
    passengerId: args.customerId,
    from: args.dropoff,
    to: args.dropoff,
    when: new Date(),
    requestId: null,
    directKm: 0,
    directMin: 0,
    dropoffText: args.dropoffText,
    kind: 'delivery',
    orderItems: args.items,
  });
}

// Before sending an order to a driver: it is picked up at that driver's store, the trip's start,
// and the delivery fee is priced on the road distance from there to the drop-off.
export async function setOrderStore(requestId: string, match: DeliveryMatch) {
  const { error } = await supabase.from('ride_requests')
    .update({
      pickupLat: match.start.lat,
      pickupLng: match.start.lng,
      directKm: match.deliveryKm,
      directMin: match.deliveryMin,
    })
    .eq('id', requestId)
    .eq('status', 'open');
  if (error) throw error;
}

export type ActiveOrder = {
  requestId: string;
  rideId: string;
  offerStatus: 'pending' | 'accepted';
  rideStatus: RideStatus;
  departAt: string | null;
  driverName: string;
  droppedOffAt: string | null;
  // The order total, items plus the delivery fee, in dollars.
  total: number | null;
  items: OrderLine[];
  dropoffText: string | null;
  stops: PickupStop[];
  // Set once the order is no longer under way: how it ended.
  ended?: OrderEnd | null;
};

// How an order that is no longer under way ended: the driver finished the trip, cancelled it or
// turned the order down, or it closed some other way (it expired or the customer cancelled it).
export type OrderEnd = 'completed' | 'driver_cancelled' | 'declined' | 'closed';

type OrderRow = {
  requestId: string;
  status: string;
  fare: number | null;
  droppedOffAt: string | null;
  cancelledByDriver?: boolean;
  ride_requests: { passengerId: string; orderItems: OrderLine[] | null; dropoffText: string | null };
  rides: {
    rideId: string;
    status: RideStatus;
    departAt: string | null;
    plan: { stops?: PickupStop[] } | null;
    drivers: { users: { firstName: string | null; lastName: string | null } | null } | null;
  } | null;
};

// The customer's order to show at the top of the Delivery page: one under way first, then the
// soonest accepted one, then one waiting on a driver.
export async function loadActiveOrder(customerId: string): Promise<ActiveOrder | null> {
  const { data, error } = await supabase
    .from('ride_offers')
    .select(
      `requestId, status, fare, droppedOffAt,
       ride_requests!inner ( passengerId, kind, orderItems, dropoffText ),
       rides!inner ( rideId, status, departAt, plan, drivers ( users ( firstName, lastName ) ) )`,
    )
    .eq('ride_requests.passengerId', customerId)
    .eq('ride_requests.kind', 'delivery')
    .in('status', ['pending', 'accepted'])
    .in('rides.status', ['scheduled', 'in_progress']);
  if (error) throw error;

  const orders = ((data ?? []) as unknown as OrderRow[])
    .filter((o) => o.rides && (o.status === 'accepted' || (o.rides.status === 'scheduled' && !isExpired(o.rides.departAt))))
    .map(toOrder);
  const rank = (o: ActiveOrder) =>
    o.rideStatus === 'in_progress' ? 0 : o.offerStatus === 'accepted' ? 1 : 2;
  orders.sort((a, b) => rank(a) - rank(b) || (a.departAt ?? '').localeCompare(b.departAt ?? ''));
  return orders[0] ?? null;
}

function toOrder(o: OrderRow): ActiveOrder {
  return {
    requestId: o.requestId,
    rideId: o.rides!.rideId,
    offerStatus: o.status === 'accepted' ? 'accepted' : 'pending',
    rideStatus: o.rides!.status,
    departAt: o.rides!.departAt,
    driverName: fullName(o.rides!.drivers?.users),
    droppedOffAt: o.droppedOffAt,
    total: o.fare === null ? null : Number(o.fare),
    items: o.ride_requests.orderItems ?? [],
    dropoffText: o.ride_requests.dropoffText,
    stops: Array.isArray(o.rides!.plan?.stops) ? o.rides!.plan!.stops! : [],
  };
}

// How an order ended, from its offer and its trip. Null while it is still waiting or under way.
export function orderEnd(o: { status: string; cancelledByDriver?: boolean; rideStatus: RideStatus }): OrderEnd | null {
  if (o.status === 'accepted' && o.rideStatus === 'completed') return 'completed';
  if (o.cancelledByDriver || (o.status === 'accepted' && o.rideStatus === 'cancelled')) return 'driver_cancelled';
  if (o.status === 'declined') return 'declined';
  if (o.status === 'pending' || o.status === 'accepted') return null;
  return 'closed';
}

// One order as it is now, however it ended, so the order page can keep showing it once it is no
// longer under way. Null if it cannot be read.
export async function loadOrder(requestId: string): Promise<ActiveOrder | null> {
  const { data, error } = await supabase
    .from('ride_offers')
    .select(
      `requestId, status, fare, droppedOffAt, cancelledByDriver,
       ride_requests!inner ( passengerId, kind, orderItems, dropoffText ),
       rides!inner ( rideId, status, departAt, plan, drivers ( users ( firstName, lastName ) ) )`,
    )
    .eq('requestId', requestId)
    .order('createdAt', { ascending: false })
    .limit(1);
  if (error) throw error;
  const row = ((data ?? []) as unknown as OrderRow[])[0];
  if (!row?.rides) return null;
  // An order that is still open but no longer listed has expired.
  const ended = orderEnd({ status: row.status, cancelledByDriver: row.cancelledByDriver, rideStatus: row.rides.status }) ?? 'closed';
  return { ...toOrder(row), ended };
}

export type OrderStage = 'waiting' | 'accepted' | 'on_the_way' | 'delivered';

export function orderStage(o: Pick<ActiveOrder, 'offerStatus' | 'rideStatus' | 'droppedOffAt' | 'ended'>): OrderStage {
  if (o.ended === 'completed') return 'delivered';
  if (o.offerStatus === 'pending') return 'waiting';
  if (o.droppedOffAt) return 'delivered';
  return o.rideStatus === 'in_progress' ? 'on_the_way' : 'accepted';
}

// Which drop-off this order is on the trip, such as stop 2 of 3. Null if the plan has no stops.
export function deliveryStop(stops: readonly PickupStop[], requestId: string) {
  const dropoffs = stops.filter((s) => s.type === 'dropoff');
  const index = dropoffs.findIndex((s) => s.requestId === requestId);
  return index < 0 ? null : { number: index + 1, of: dropoffs.length };
}

const dayTime = (iso: string) =>
  new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });

// The chip has one line: details stay short enough to fit beside the title.

// The status chip: a short title and the detail after it.
export function orderStatus(o: ActiveOrder): { stage: OrderStage; title: string; detail: string } {
  const stage = orderStage(o);
  switch (stage) {
    case 'waiting':
      return { stage, title: 'Order sent', detail: `Waiting on ${o.driverName}` };
    case 'accepted':
      return { stage, title: 'Accepted', detail: o.departAt ? `Leaves ${dayTime(o.departAt)}` : `${o.driverName} has it` };
    case 'on_the_way': {
      const stop = deliveryStop(o.stops, o.requestId);
      return { stage, title: 'On the way', detail: stop ? `You're stop ${stop.number} of ${stop.of}` : `${o.driverName} is on the way` };
    }
    case 'delivered':
      return { stage, title: 'Delivered', detail: `by ${o.driverName}` };
  }
}

// The order page: each line with its item, the items' cost, and the delivery fee, which is what
// the held total holds beyond the items (the driver's price per km times the distance). The fee
// is null when the total is unknown or an item is no longer sold, so it cannot be worked out.
export function orderBreakdown(order: Pick<ActiveOrder, 'items' | 'total'>, items: readonly Item[]) {
  const lines = order.items.map((line) => ({ line, item: items.find((i) => i.id === line.id) }));
  const itemsCents = lines.reduce((sum, { line, item }) => sum + (item ? Math.round(item.price * 100) * line.qty : 0), 0);
  const feeCents = order.total === null || lines.some((l) => !l.item) ? null : Math.round(order.total * 100) - itemsCents;
  return { lines, itemsCents, feeCents };
}
