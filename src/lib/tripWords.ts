import type { PickupStop } from './pickupPlanner';
import type { TripKind } from './rides';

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
