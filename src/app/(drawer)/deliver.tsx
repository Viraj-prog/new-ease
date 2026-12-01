import TripScreen from '@/components/home/TripScreen';

// Driving for deliveries: post a delivery trip from a store and carry customers' orders. Opened
// from the driver button on the Delivery page; it is not in the drawer.
export default function DeliverScreen() {
  return <TripScreen kind='delivery' />;
}
