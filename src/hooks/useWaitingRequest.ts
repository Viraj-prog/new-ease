import { errText } from '@/lib/places';
import { loadBookedRides, type BookedRide } from '@/lib/rides';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

// Rider: the request still waiting on a driver's answer, for the banner on Home. Checked every
// 10 seconds while Home is showing, like the rest of the app.
export function useWaitingRequest(userId: string | undefined, enabled: boolean) {
  const [waiting, setWaiting] = useState<BookedRide | null>(null);
  // How many drivers the rider is waiting on in all.
  const [count, setCount] = useState(0);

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
          const pending = rows.filter((r) => r.status === 'pending' && r.rideStatus === 'scheduled');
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
      const timer = setInterval(check, 10000);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [enabled, userId]),
  );

  return { waiting, count };
}
