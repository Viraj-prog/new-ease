import { errText } from '@/lib/places';
import { loadBookedRides, type BookedRide } from '@/lib/rides';
import { useFocusEffect } from 'expo-router';
import { BACKUP_CHECK_MS, useLiveRefresh } from '@/hooks/useLiveRefresh';
import { useCallback, useRef, useState } from 'react';

// Rider: the request still waiting on a driver's answer, for the card on Home. Updated as soon as
// the request or its offers change, with a slower timed check as a backup.
export function useWaitingRequest(userId: string | undefined, enabled: boolean) {
  const [waiting, setWaiting] = useState<BookedRide | null>(null);
  // How many drivers the rider is waiting on in all.
  const [count, setCount] = useState(0);
  const checkNow = useRef<() => void>(() => {});
  // Row-level security limits these to the rider's own requests and offers.
  useLiveRefresh(
    userId && enabled ? `waiting-${userId}` : null,
    [{ table: 'ride_offers' }, { table: 'ride_requests', filter: `passengerId=eq.${userId}` }],
    () => checkNow.current(),
  );

  useFocusEffect(
    useCallback(() => {
      if (!userId || !enabled) {
        setWaiting(null);
        setCount(0);
        return;
      }
      let active = true;
      let checking = false;
      async function check() {
        if (checking) return;
        checking = true;
        try {
          const rows = await loadBookedRides(userId!);
          // Delivery orders show on the Delivery page instead.
          const pending = rows.filter((r) => r.kind === 'ride' && r.status === 'pending' && r.rideStatus === 'scheduled');
          if (active) {
            setWaiting(pending[0] ?? null);
            setCount(pending.length);
          }
        } catch (e) {
          console.warn('Could not check waiting requests', errText(e));
        } finally {
          checking = false;
        }
      }
      void check();
      checkNow.current = () => void check();
      const timer = setInterval(check, BACKUP_CHECK_MS);
      return () => {
        checkNow.current = () => {};
        active = false;
        clearInterval(timer);
      };
    }, [enabled, userId]),
  );

  return { waiting, count };
}
