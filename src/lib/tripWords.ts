import type { PickupStop } from './pickupPlanner';
import type { TripKind } from './rides';
import type { StopProgress } from './stopProgress';

// The words the driver's screens use for a trip's people and stops. A delivery trip carries
// customers' orders, picked up at the store and delivered to each customer.
export function tripWords(kind: TripKind) {
  const delivery = kind === 'delivery';
  const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  return {
    delivery,
    // "A passenger", "Your passenger" when the name is unknown.
    someone: delivery ? 'A customer' : 'A passenger',
    yours: delivery ? 'Your customer' : 'Your passenger',
    // The same, inside a sentence: "Deliver to your customer".
    them: delivery ? 'your customer' : 'your passenger',
    people: (n: number) => (delivery ? plural(n, 'order', 'orders') : plural(n, 'passenger', 'passengers')),
    stop: (type: PickupStop['type'], name: string) =>
      type === 'pickup'
        ? (delivery ? `Pick up ${name}'s order` : `Pick up ${name}`)
        : (delivery ? `Deliver to ${name}` : `Drop off ${name}`),
    // The button for a drop-off.
    dropped: delivery ? 'Delivered' : 'Dropped off',
    // Under a request's name.
    asking: (itemCount: number | null) =>
      delivery ? `ordered ${plural(itemCount ?? 0, 'item', 'items')}` : 'wants to join your trip',
    booked: delivery ? 'order on your trip' : 'booked on your trip',
    // The map chip over the driver's trip.
    title: (asking: boolean, count: number) => {
      if (asking) return delivery ? 'New order' : 'Trip request';
      if (count > 1) return delivery ? `${count} orders` : `${count} passengers booked`;
      if (count === 1) return delivery ? 'Order accepted' : 'Passenger booked';
      return delivery ? 'Delivery trip posted' : 'Trip posted';
    },
    noneYet: delivery ? 'No orders yet' : 'No passengers yet',
    noneYetDetail: (divergence: string) =>
      delivery
        ? `Customers within your ${divergence} divergence can order on this trip.`
        : `Riders within your ${divergence} divergence can request this trip.`,
    noneBooked: delivery ? 'No orders on this trip' : 'No passengers booked',
  };
}

// What finishing now would do to the passengers not marked yet. `null` when the marks could not
// be read, so the driver is warned rather than told everyone is done.
export function finishWarning(progress: StopProgress[] | null, kind: TripKind = 'ride') {
  if (kind === 'delivery') {
    // Orders are all picked up at the store when the trip starts; only deliveries are left.
    if (!progress) return 'Could not check which orders are delivered. Any not marked count as delivered.';
    // No orders left on the trip: none were taken, or all were cancelled.
    if (!progress.length) return 'There are no orders on this trip. The trip will move to History.';
    const left = progress.filter((p) => !p.droppedOffAt).length;
    if (!left) return 'Every order is delivered. The trip will move to History.';
    return `${left === 1 ? '1 order is' : `${left} orders are`} not marked delivered. Finishing counts them as delivered.`;
  }
  if (!progress) {
    return 'Could not check who is dropped off. Anyone not marked counts as completed.';
  }
  // No passengers left on the trip: none booked, or all cancelled or marked as no-shows.
  if (!progress.length) return 'No passengers are left on this trip. The trip will move to History.';
  const waiting = progress.filter((p) => !p.pickedUpAt).length;
  const inCar = progress.filter((p) => p.pickedUpAt && !p.droppedOffAt).length;
  const people = (n: number) => (n === 1 ? '1 passenger' : `${n} passengers`);
  const parts = [
    waiting ? `${people(waiting)} ${waiting === 1 ? 'has' : 'have'} not been picked up` : '',
    inCar ? `${people(inCar)} ${inCar === 1 ? 'is' : 'are'} still in your car` : '',
  ].filter(Boolean);
  if (!parts.length) return 'Everyone is dropped off. The trip will move to History.';
  return `${parts.join(' and ')}. Finishing counts them as completed.`;
}
