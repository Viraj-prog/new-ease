import { BACKUP_CHECK_MS, useLiveRefresh } from '@/hooks/useLiveRefresh';
import { errText } from '@/lib/places';
import { loadRiderTrip, loadRiderTripById, type RiderTrip } from '@/lib/riderTrip';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

// Rider: their booked trip that is coming up or under way, kept current while Home is showing.
// The driver starting the trip or marking the pickup shows within a moment through live updates.
// When the trip is over for the rider (dropped off, finished, cancelled), `ended` holds it as it
// ended, so an open trip screen can keep showing it instead of closing. It keeps being read until
// the rider leaves it, so a drop-off followed by the driver finishing shows both.
export function useRiderTrip(userId: string | undefined, enabled: boolean) {
  const [trip, setTrip] = useState<RiderTrip | null>(null);
  const [ended, setEnded] = useState<RiderTrip | null>(null);
  const last = useRef<RiderTrip | null>(null);
  const lastEnded = useRef<RiderTrip | null>(null);
  const checkNow = useRef<() => void>(() => {});

  // Row-level security limits offers to the rider's own; the trip row is narrowed once known.
  const rideId = trip?.rideId ?? ended?.rideId;
  useLiveRefresh(
    userId && enabled ? `rider-trip-${userId}-${rideId ?? 'none'}` : null,
    [
      { table: 'ride_offers' },
      ...(rideId ? [{ table: 'rides' as const, filter: `rideId=eq.${rideId}` }] : []),
    ],
    () => checkNow.current(),
  );

  const keepEnded = useCallback((next: RiderTrip | null) => {
    lastEnded.current = next;
    setEnded(next);
  }, []);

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
          // Read how the trip ended before dropping it, so an open trip screen never blinks to Home.
          const endedId = !next ? (was ?? lastEnded.current)?.requestId : undefined;
          const final = endedId ? await loadRiderTripById(endedId).catch(() => null) : null;
          if (!active) return;
          setTrip(next);
          if (next) keepEnded(null);
          else if (was) keepEnded(final ?? { ...was, ended: 'cancelled' });
          else if (lastEnded.current && final) keepEnded(final);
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
    }, [enabled, keepEnded, userId]),
  );

  return { trip, ended, clearEnded: () => keepEnded(null) };
}
