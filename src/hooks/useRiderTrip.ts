import { BACKUP_CHECK_MS, useLiveRefresh } from '@/hooks/useLiveRefresh';
import { errText } from '@/lib/places';
import { loadRiderTrip, loadRiderTripById, type RiderTrip } from '@/lib/riderTrip';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

// Rider: their booked trip that is coming up or under way, kept current while Home is showing.
// The driver starting the trip or marking the pickup shows within a moment through live updates.
// When the trip is over for the rider (dropped off, finished, cancelled), `ended` holds it as it
// ended, so an open trip screen can keep showing it instead of closing.
export function useRiderTrip(userId: string | undefined, enabled: boolean) {
  const [trip, setTrip] = useState<RiderTrip | null>(null);
  const [ended, setEnded] = useState<RiderTrip | null>(null);
  const last = useRef<RiderTrip | null>(null);
  const checkNow = useRef<() => void>(() => {});

  // Row-level security limits offers to the rider's own; the trip row is narrowed once known.
  useLiveRefresh(
    userId && enabled ? `rider-trip-${userId}-${trip?.rideId ?? 'none'}` : null,
    [
      { table: 'ride_offers' },
      ...(trip ? [{ table: 'rides' as const, filter: `rideId=eq.${trip.rideId}` }] : []),
    ],
    () => checkNow.current(),
  );

  useFocusEffect(
    useCallback(() => {
      if (!userId || !enabled) {
        setTrip(null);
        return;
      }
      let active = true;
      let checking = false;
      const check = async () => {
        if (checking) return;
        checking = true;
        try {
          const next = await loadRiderTrip(userId);
          if (!active) return;
          const was = last.current;
          last.current = next;
          setTrip(next);
          if (next) setEnded(null);
          else if (was) {
            const final = await loadRiderTripById(was.requestId).catch(() => null);
            if (active) setEnded(final ?? { ...was, ended: 'cancelled' });
          }
        } catch (e) {
          console.warn('Could not check your trip', errText(e));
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
    }, [enabled, userId]),
  );

  return { trip, ended, clearEnded: () => setEnded(null) };
}
