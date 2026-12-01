import BackButton from '@/components/BackButton';
import CartButton from '@/components/delivery/CartButton';
import CartView from '@/components/delivery/CartView';
import DriveButton from '@/components/delivery/DriveButton';
import DropoffView from '@/components/delivery/DropoffView';
import ItemView from '@/components/delivery/ItemView';
import OrderChip from '@/components/delivery/OrderChip';
import OrderView from '@/components/delivery/OrderView';
import StoresView from '@/components/delivery/StoresView';
import DriverList from '@/components/DriverList';
import DriverMatchCard from '@/components/DriverMatchCard';
import LoadingPopup from '@/components/LoadingPopup';
import MenuButton from '@/components/MenuButton';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useHoldAndSend } from '@/hooks/useHoldAndSend';
import { useSavedTrips } from '@/hooks/useSavedTrips';
import { useAuth } from '@/lib/auth';
import {
  BUILT_IN,
  cartLines,
  loadCatalog,
  money,
  subtotalOf,
  type Cart,
  type Item,
  type Store,
} from '@/lib/delivery';
import { placeOrder, searchDeliveryTrips, setOrderStore, type DeliveryMatch } from '@/lib/deliveryOrders';
import { avatarSlot, formatDriverFare } from '@/lib/driverExtras';
import type { Pt } from '@/lib/geo';
import { useNotify } from '@/lib/notify';
import { formatCents } from '@/lib/payments';
import { errText, isCurrentLabel, resolveDestination } from '@/lib/places';
import { cancelBooking } from '@/lib/rides';
import { useTheme } from '@/lib/theme';
import { type Colors } from '@/styles/theme';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { type DrawerNavigationProp } from 'expo-router/drawer';
import { useCallback, useRef, useState } from 'react';
import { BackHandler, Keyboard, StyleSheet, View } from 'react-native';

type Step =
  | { name: 'stores' }
  // `from` is where Back goes; opened from the cart, the item is being edited.
  | { name: 'item'; item: Item; from: 'stores' | 'cart' }
  | { name: 'cart' }
  | { name: 'dropoff' }
  // The customer's order that is under way.
  | { name: 'order' };

const leaves = (iso: string) =>
  `Leaves ${new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;

// Delivery: pick items from the store, check the cart, give a drop-off place, then send the order
// to a driver whose delivery trip passes by. Drivers post those trips from the driver button.
export default function DeliveryScreen() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const navigation = useNavigation<DrawerNavigationProp<Record<string, undefined>>>();
  const { session } = useAuth();
  const userId = session?.user.id;
  const places = useSavedTrips(userId);
  const notify = useNotify();
  const holdAndSend = useHoldAndSend();
  const { order, ended: endedOrder, clearEnded, refresh: refreshOrder } = useActiveOrder(userId);
  // The order page keeps showing an order once it has ended, until the customer leaves it.
  const shownOrder = order ?? endedOrder;

  const [stores, setStores] = useState<Store[]>(BUILT_IN);
  const [cart, setCart] = useState<Cart>({});
  const [step, setStep] = useState<Step>({ name: 'stores' });
  const [address, setAddress] = useState('');

  // Drivers whose delivery trips pass the drop-off, soonest first, and the one being looked at.
  const [searching, setSearching] = useState(false);
  const [drivers, setDrivers] = useState<DeliveryMatch[]>([]);
  const [dropoff, setDropoff] = useState<Pt | null>(null);
  const [match, setMatch] = useState<'best' | 'list' | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  // Goes up whenever a search is abandoned, so a late answer is ignored.
  const searchRun = useRef(0);

  // Read the items again each time the tab is opened.
  useFocusEffect(
    useCallback(() => {
      loadCatalog()
        .then(setStores)
        .catch((e) => console.warn(e));
    }, []),
  );

  const store = stores[0];
  const lines = cartLines(cart, stores);
  const itemsTotal = subtotalOf(lines);
  const best = drivers[0];
  // The total depends on the driver: their price per km over the distance from their store.
  const chosen = drivers.find((d) => d.rideId === chosenId);

  function back() {
    Keyboard.dismiss();
    if (match === 'list') setMatch('best');
    else if (match === 'best') closeMatch();
    else if (step.name === 'item') setStep(step.from === 'cart' ? { name: 'cart' } : { name: 'stores' });
    else if (step.name === 'cart') setStep({ name: 'stores' });
    else if (step.name === 'order') {
      clearEnded();
      setStep({ name: 'stores' });
    }
    else if (step.name === 'dropoff') setStep({ name: 'cart' });
  }

  function closeMatch() {
    setMatch(null);
    setChosenId(null);
  }

  // Android's back button steps back through delivery before it leaves the tab.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (step.name === 'stores') return false;
        back();
        return true;
      });
      return () => sub.remove();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, match]),
  );

  function setQty(item: Item, qty: number, from: 'stores' | 'cart') {
    setCart((c) => {
      const next = { ...c };
      // From the store the number is added to what is there; from the cart it replaces it.
      const count = from === 'cart' ? qty : (c[item.id] ?? 0) + qty;
      if (count > 0) next[item.id] = count;
      else delete next[item.id];
      return next;
    });
    setStep(from === 'cart' ? { name: 'cart' } : { name: 'stores' });
  }

  async function findDriver() {
    Keyboard.dismiss();
    if (!userId) return;
    const run = ++searchRun.current;
    setSearching(true);
    try {
      const point = await resolveDestination(address);
      if (run !== searchRun.current) return;
      if (!point) {
        notify({
          kind: 'alert',
          title: isCurrentLabel(address) ? 'Current Location could not be found' : 'Address not found',
          subtitle: isCurrentLabel(address) ? 'Make sure location is turned on.' : 'Try adding the city.',
        });
        return;
      }
      const found = await searchDeliveryTrips(point, userId, itemsTotal);
      if (run !== searchRun.current) return;
      if (!found.length) {
        notify({
          kind: 'alert',
          title: 'No drivers deliver here yet',
          subtitle: 'No delivery trip passes this drop-off in the next 7 days.',
        });
        return;
      }
      setDropoff(point);
      setDrivers(found);
      setChosenId(null);
      setMatch('best');
    } catch (e) {
      console.warn(e);
      if (run === searchRun.current) notify({ kind: 'alert', title: 'Could not search', subtitle: errText(e) });
    } finally {
      if (run === searchRun.current) setSearching(false);
    }
  }

  // Hold the total on the customer's card with Google Pay and send the order to this driver.
  async function sendOrder(rideId: string | null | undefined) {
    const driver = drivers.find((d) => d.rideId === rideId);
    if (!driver || !userId || !dropoff || sendingId) return;
    if (order) {
      notify({ kind: 'alert', title: 'You already have an order', subtitle: 'Cancel it, or wait until it is delivered, to order again.' });
      return;
    }
    setSendingId(driver.rideId);
    try {
      const requestId = await placeOrder({
        customerId: userId,
        dropoff,
        dropoffText: address,
        items: lines.map(({ item, qty }) => ({ id: item.id, qty })),
      });
      await setOrderStore(requestId, driver);
      const cents = await holdAndSend(requestId, driver.rideId);
      if (cents === null) {
        // Nothing was sent; the unsent order is closed so it does not linger.
        void cancelBooking(requestId).catch((e) => console.warn('Could not close the unsent order', e));
        return;
      }
      notify({ kind: 'success', title: `${formatCents(cents)} held`, subtitle: `Sent to ${driver.driverName}. You are charged once it is delivered.` });
      closeMatch();
      setDrivers([]);
      setCart({});
      setAddress('');
      setStep({ name: 'stores' });
      refreshOrder();
    } catch (e) {
      console.error(e);
      notify({ kind: 'alert', title: 'Could not send order', subtitle: errText(e) });
    } finally {
      setSendingId(null);
    }
  }

  async function cancelOrder() {
    if (!order) return;
    setCancelling(true);
    try {
      await cancelBooking(order.requestId);
      notify({ kind: 'success', title: 'Order cancelled' });
      clearEnded();
      setStep({ name: 'stores' });
      refreshOrder();
    } catch (e) {
      notify({ kind: 'alert', title: 'Could not cancel the order', subtitle: errText(e) });
    } finally {
      setCancelling(false);
    }
  }

  const openCart = () => setStep({ name: 'cart' });
  const holdLabel = (d: DeliveryMatch | undefined) => (d ? `Pay ${formatDriverFare(d.fare)}` : 'Choose a driver');
  const holdNote = `Items ${money(itemsTotal)} plus the driver's delivery fee. The total is held on your card and charged once it is delivered.`;

  return (
    <View style={styles.container}>
      {match === 'list' ? (
        <DriverList
          drivers={drivers}
          chosenId={chosenId}
          onChoose={setChosenId}
          summary={drivers.length === 1 ? '1 driver can deliver your order' : `${drivers.length} drivers can deliver your order`}
          confirmLabel={holdLabel(chosen)}
          confirmNote={holdNote}
          offerStatuses={{}}
          sendingRideId={sendingId}
          onBack={() => setMatch('best')}
          onConfirm={() => void sendOrder(chosenId)}
        />
      ) : (
        <>
          {step.name === 'stores' && store && (
            <StoresView
              store={store}
              top={order ? <OrderChip order={order} onPress={() => setStep({ name: 'order' })} /> : undefined}
              onPick={(item) => setStep({ name: 'item', item, from: 'stores' })}
            />
          )}
          {step.name === 'item' && store && (
            <ItemView
              key={step.item.id}
              item={step.item}
              store={store}
              inCart={cart[step.item.id] ?? 0}
              editing={step.from === 'cart'}
              onDone={(qty) => setQty(step.item, qty, step.from)}
            />
          )}
          {step.name === 'cart' && (
            <CartView
              lines={lines}
              onEdit={(item) => setStep({ name: 'item', item, from: 'cart' })}
              onNext={() => setStep({ name: 'dropoff' })}
            />
          )}
          {step.name === 'dropoff' && (
            <DropoffView
              address={address}
              onAddress={setAddress}
              saved={places.saved}
              recent={places.recent}
              onUnsetSaved={(label) =>
                notify({
                  kind: 'alert',
                  title: 'No location saved',
                  subtitle: `Set your ${label} address in Saved Trips.`,
                })
              }
              onNext={findDriver}
            />
          )}
          {step.name === 'order' && shownOrder && (
            <OrderView order={shownOrder} items={store?.items ?? []} cancelling={cancelling} onCancel={() => void cancelOrder()} />
          )}

          {/* Best match: dims the page and floats the driver's card over it. */}
          {match === 'best' && best && (
            <View style={styles.matchWrap}>
              <DriverMatchCard
                driver={best}
                avatarIndex={avatarSlot(0)}
                priceLabel='Total'
                confirmLabel={holdLabel(best)}
                awayText={leaves(best.departAt)}
                sending={sendingId === best.rideId}
                hasOthers={drivers.length > 1}
                onSeeOthers={() => setMatch('list')}
                onCancel={closeMatch}
                onConfirm={() => void sendOrder(best.rideId)}
              />
            </View>
          )}

          {/* Drawn after the match card's dimmed cover, so Back still works over it. */}
          {step.name === 'stores' ? (
            <MenuButton onPress={() => navigation.openDrawer()} />
          ) : (
            <BackButton onPress={back} />
          )}
          {step.name === 'stores' && <DriveButton onPress={() => router.navigate('/deliver')} />}
          {(step.name === 'stores' || step.name === 'item') && <CartButton count={lines.length} onPress={openCart} />}
        </>
      )}

      <LoadingPopup visible={searching} title='Finding drivers' subtitle='Looking for delivery trips near you' />
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    matchWrap: {
      ...StyleSheet.absoluteFill,
      backgroundColor: c.scrim,
      justifyContent: 'center',
      paddingHorizontal: 20,
    },
  });
