import type { MapMarker } from '@/components/map';
import { errText, resolveDestination, resolveStart } from '@/lib/places';
import {
  acceptPlannedRequest,
  declineRequest,
  loadActiveTrip,
  loadDriverTrip,
  loadDriverRideState,
  postTrip,
  type Req,
  type Trip,
  type DriverRideState,
  type TripKind,
} from '@/lib/rides';
import { bookedStops, markStop, type StopMark } from '@/lib/stopProgress';
import { tripWords } from '@/lib/tripWords';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { BACKUP_CHECK_MS, useLiveRefresh } from '@/hooks/useLiveRefresh';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDriverRequestEstimates } from './useDriverRequestEstimates';

// Driver side: post a trip, then see and answer passengers near the route.
// `kind` picks which of the driver's trips this screen runs: rides on Home, delivery trips on the
// delivery driving screen.
export function useDriverFlow(userId: string | undefined, active = true, kind: TripKind = 'ride') {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [trip, setTrip] = useState<Trip | null>(null);
  const [rideState, setRideState] = useState<DriverRideState | null>(null);
  const [responding, setResponding] = useState(false);
  // The stop mark being saved.
  const [marking, setMarking] = useState<StopMark | null>(null);
  const focused = useIsFocused();
  const loadRevision = useRef(0);
  const tripId = trip?.rideId;
  const currentRide = tripId && rideState?.trip.rideId === tripId ? rideState : null;
  const estimates = useDriverRequestEstimates(currentRide, focused && active && !responding);
  const [acceptError, setAcceptError] = useState<{ message: string; retry?: Req } | null>(null);
  // A dot the driver tapped; otherwise the popup shows the next unanswered request.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Requests the driver closed with "Not now", so the popup does not keep coming back.
  const [dismissed, setDismissed] = useState<string[]>([]);

  const clear = useCallback(() => {
    loadRevision.current += 1;
    setMsg('');
    setTrip(null);
    setRideState(null);
    setAcceptError(null);
    setSelectedId(null);
    setDismissed([]);
  }, []);

  // Returns true when the trip was posted.
  async function post(
    startText: string,
    endText: string,
    when: Date,
    mdd: number,
    pricePerKm: number,
  ): Promise<boolean> {
    if (!userId) return false;
    clear();
    setLoading(true);
    try {
      const start = await resolveStart(startText);
      const end = await resolveDestination(endText);
      if (!end) {
        setMsg('Enter a destination.');
        return false;
      }
      if (!start) {
        setMsg('Could not find your starting point. Try adding the city, or allow location.');
        return false;
      }
      const t = await postTrip({
        driverId: userId,
        startText,
        endText,
        start,
        end,
        when,
        mdd,
        pricePerKm,
        kind,
      });
      if (!t) {
        setMsg('No road route found between those places.');
        return false;
      }
      setTrip(t);
      setMsg(`Trip posted: ${t.distanceKm.toFixed(1)} km, about ${Math.round(t.durationMin)} min`);
      return true;
    } catch (e) {
      console.error(e);
      const overlap = (e as { code?: string } | null)?.code === '23P01';
      setMsg(overlap ? 'This trip overlaps another scheduled trip. Choose a different departure time.' : errText(e));
      return false;
    } finally {
      setLoading(false);
    }
  }

  // Drop the last notice, such as "Trip posted", while keeping the trip.
  const clearMessage = useCallback(() => setMsg(''), []);

  // The latest shown trip, readable from the focus callback below.
  const tripRef = useRef<Trip | null>(null);
  useEffect(() => {
    tripRef.current = trip;
  }, [trip]);

  // Match the screen to the database: drop a trip that was finished or cancelled elsewhere
  // (for example from the Rides tab), or bring back an unfinished one after a restart.
  const sync = useCallback(async () => {
    if (!userId) return;
    try {
      const shown = tripRef.current;
      if (shown) {
        const latest = await loadDriverTrip(shown.rideId, userId);
        if (tripRef.current !== shown) return;
        if (latest) {
          setTrip(latest);
          return;
        }
        clear();
      }
      const t = await loadActiveTrip(userId, kind);
      if (t) {
        setTrip((current) => current ?? t);
      }
    } catch (e) {
      console.error(e);
    }
  }, [clear, kind, userId]);

  // Check every time the Home screen comes back into view (in driver mode).
  useFocusEffect(
    useCallback(() => {
      if (active) sync();
    }, [active, sync]),
  );

  const refreshRequests = useCallback(async (rideId: string, saved?: Trip) => {
    if (!userId) return;
    const revision = ++loadRevision.current;
    try {
      const latest = saved ?? await loadDriverTrip(rideId, userId);
      if (!latest) {
        // It was finished or cancelled somewhere else.
        if (loadRevision.current === revision) {
          setMsg('');
          setTrip((shown) => shown?.rideId === rideId ? null : shown);
          setRideState(null);
        }
        return;
      }
      const state = await loadDriverRideState(latest, userId);
      if (loadRevision.current !== revision) return;
      setRideState(state);
      setTrip((shown) => shown?.rideId === rideId ? state.trip : shown);
    } catch (e) {
      if (loadRevision.current === revision) console.error(e);
    }
  }, [userId]);

  // Refresh only while driver Home is in focus. After acceptance, refresh immediately.
  useFocusEffect(useCallback(() => {
    if (!tripId || !active) return;
    void refreshRequests(tripId);
    const t = setInterval(() => void refreshRequests(tripId), BACKUP_CHECK_MS);
    return () => {
      loadRevision.current += 1;
      clearInterval(t);
    };
  }, [active, refreshRequests, tripId]));

  // Live: this trip's requests and stops, and riders starting or closing a search nearby.
  useLiveRefresh(
    tripId && active && focused ? `driver-${tripId}` : null,
    [
      { table: 'ride_offers', filter: `rideId=eq.${tripId}` },
      { table: 'rides', filter: `rideId=eq.${tripId}` },
      { table: 'ride_requests', filter: 'status=eq.open' },
    ],
    () => { if (tripId) void refreshRequests(tripId); },
  );

  async function respond(req: Req, accept: boolean) {
    if (!trip || trip.status !== 'scheduled' || !userId || responding) return false;
    setResponding(true);
    setAcceptError(null);
    try {
      if (accept) {
        const result = await acceptPlannedRequest(userId, trip.rideId, req.id);
        if (result.kind !== 'accepted') {
          setAcceptError({ message: result.message, retry: result.kind === 'retry' ? req : undefined });
          return false;
        }
        setRideState(null);
        setTrip((shown) => shown?.rideId === result.trip.rideId ? result.trip : shown);
        void refreshRequests(trip.rideId, result.trip);
      } else {
        await declineRequest(trip.rideId, req.id);
        void refreshRequests(trip.rideId);
      }
      setSelectedId(null);
      return true;
    } catch (e) {
      setAcceptError({ message: errText(e) });
      return false;
    } finally {
      setResponding(false);
    }
  }

  // Trip under way: record what happened at a stop, then read the trip again.
  async function mark(requestId: string, stopMark: StopMark) {
    if (!trip || trip.status !== 'in_progress' || marking) return;
    setMarking(stopMark);
    setAcceptError(null);
    try {
      await markStop(trip.rideId, requestId, stopMark);
      await refreshRequests(trip.rideId);
    } catch (e) {
      setAcceptError({ message: errText(e) });
    } finally {
      setMarking(null);
    }
  }

  function markStarted() {
    if (!trip) return;
    setAcceptError(null);
    setRideState(null);
    setTrip({ ...trip, status: 'in_progress' });
    void refreshRequests(trip.rideId);
  }

  const requests = currentRide?.requests ?? [];
  // Everyone accepted on the trip, from the same fresh check as the requests, so a passenger who
  // cancels drops off the list.
  const passengers = requests.filter((r) => r.status === 'accepted')
    .map((r) => ({ id: r.id, name: r.passengerName }));
  // The stops of a trip under way, with who each one is for.
  const stops = trip?.status === 'in_progress' && currentRide
    ? bookedStops(trip.plan?.stops ?? [], currentRide.progress).map((s) => ({
        ...s,
        name: passengers.find((p) => p.id === s.stop.requestId)?.name ?? tripWords(kind).them,
      }))
    : [];
  const visible = trip?.status === 'scheduled'
    ? requests.filter((r) => r.status !== 'accepted' && estimates.visibleIds.has(r.id)) : [];
  // The request shown in the popup: a tapped dot first, else the first waiting request.
  const popup =
    visible.find((r) => r.id === selectedId) ??
    visible.find((r) => r.status === 'pending' && !dismissed.includes(r.id)
      && estimates.getEstimate(r)?.kind !== 'blocked') ??
    null;

  function closePopup() {
    if (popup) setDismissed((d) => [...d, popup.id]);
    setSelectedId(null);
  }

  const markers: MapMarker[] = visible.filter((r) => estimates.getEstimate(r)?.kind !== 'blocked').map((r) => ({
    id: r.id,
    point: r.pickup,
    color: '#16a34a',
    onPress: () => setSelectedId(r.id),
  }));

  return {
    loading, msg, trip, requests, passengers, popup, markers, responding, acceptError,
    planError: currentRide?.planError,
    popupEstimate: popup ? estimates.getEstimate(popup) : undefined,
    retryChecks: estimates.retryChecks,
    retryPlan: tripId ? () => void refreshRequests(tripId) : undefined,
    stops, marking, mark,
    // Undefined until the trip under way has been read, so the saved plan is drawn meanwhile.
    liveStops: trip?.status === 'in_progress' && currentRide ? stops.map((s) => s.stop) : undefined,
    post, respond, clear, clearMessage, sync, closePopup, markStarted,
  };
}
