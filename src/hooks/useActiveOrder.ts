import { BACKUP_CHECK_MS, useLiveRefresh } from '@/hooks/useLiveRefresh';
import { loadActiveOrder, loadOrder, type ActiveOrder } from '@/lib/deliveryOrders';
import { errText } from '@/lib/places';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

// Customer: their delivery order that is waiting, accepted or under way, kept current while the
// Delivery page is showing. The driver accepting, starting or delivering shows within a moment.
// When the order stops being under way (the trip finished, or it was cancelled), `ended` holds it
// as it ended, so an open order page keeps showing it instead of going blank.
export function useActiveOrder(userId: string | undefined) {
  const [order, setOrder] = useState<ActiveOrder | null>(null);
  const [ended, setEnded] = useState<ActiveOrder | null>(null);
  const last = useRef<ActiveOrder | null>(null);
  const checkNow = useRef<() => void>(() => {});

  // Row-level security limits offers to the customer's own; the trip row is narrowed once known.
  useLiveRefresh(
    userId ? `order-${userId}-${order?.rideId ?? 'none'}` : null,
    [
      { table: 'ride_offers' },
      ...(order ? [{ table: 'rides' as const, filter: `rideId=eq.${order.rideId}` }] : []),
    ],
    () => checkNow.current(),
  );

  useFocusEffect(
    useCallback(() => {
      if (!userId) {
        setOrder(null);
        return;
      }
      let active = true;
      let checking = false;
      const check = async () => {
        if (checking) return;
        checking = true;
        try {
          const next = await loadActiveOrder(userId);
          if (!active) return;
          const was = last.current;
          last.current = next;
          // Read how the order ended before dropping it, so an open order page never goes blank.
          const final = !next && was ? await loadOrder(was.requestId).catch(() => null) : null;
          if (!active) return;
          setOrder(next);
          if (next) setEnded(null);
          else if (was) setEnded(final ?? { ...was, ended: 'closed' });
        } catch (e) {
          console.warn('Could not check your order', errText(e));
        } finally {
          checking = false;
        }
      };
      void check();
      checkNow.current = () => void check();
      const timer = setInterval(check, BACKUP_CHECK_MS);
      return () => {
        checkNow.current = () => {};
        active = false;
        clearInterval(timer);
      };
    }, [userId]),
  );

  return { order, ended, clearEnded: () => setEnded(null), refresh: () => checkNow.current() };
}
