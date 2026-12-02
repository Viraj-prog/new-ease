import type { MapMarker } from '@/components/map';
import type { Preview } from '@/hooks/useRoutePreview';
import { splitByRoute, type Pt } from '@/lib/geo';
import type { PickupStop } from '@/lib/pickupPlanner';
import type { Trip } from '@/lib/rides';
import type { Colors } from '@/styles/theme';

// The trip as it would be with the passenger in the request popup.
export type Detour = { requestId: string; route: Pt[]; stops: PickupStop[] };

type Input = {
  // The driver's trip, when it is what the sheet is showing.
  shownTrip: Trip | null;
  // The driver's trip even when the sheet shows something else.
  trip: Trip | null;
  preview: Preview | null;
  requestMarkers: MapMarker[];
  // Rider: the route of the driver they are waiting on.
  riderRoute?: Pt[];
  // Set while a request popup is open and its route has been checked.
  detour?: Detour | null;
  pickup: Pt | null;
  dropoff: Pt | null;
  colors: Colors;
};

// What the Home map draws: the posted trip, the route being previewed, or the rider's two ends.
export function homeMapContent(input: Input) {
  const { shownTrip, preview, colors } = input;
  const plan = shownTrip?.plan ?? null;
  const route = preview?.route ?? plan?.points ?? input.trip?.route ?? input.riderRoute ?? [];
  const detour = shownTrip ? input.detour ?? null : null;

  let markers: MapMarker[];
  if (shownTrip) {
    // A posted trip shows its own start and end like the preview does, then a blue dot at each waiting rider's pickup,
    // the same blue the numbered pickup stops use.
    const ends: MapMarker[] = route.length > 1
      ? [
          { id: 'trip-start', point: route[0], color: colors.brand },
          { id: 'trip-end', point: route[route.length - 1], color: colors.alert },
        ]
      : [];
    // While a request is open, its rider shows as numbered stops on the detour instead of a dot.
    const waiting = input.requestMarkers.filter((m) => m.id !== detour?.requestId);
    markers = [...ends, ...waiting.map((m) => ({ ...m, color: colors.brand }))];
  } else if (preview) {
    markers = [
      { id: 'start', point: preview.start, color: colors.brand },
      { id: 'end', point: preview.end, color: colors.alert },
    ];
  } else {
    markers = [
      ...(input.pickup ? [{ id: 'pickup', point: input.pickup, color: colors.brand }] : []),
      ...(input.dropoff ? [{ id: 'dropoff', point: input.dropoff, color: colors.alert }] : []),
    ];
  }

  return {
    route,
    markers,
    // The new route, solid where it follows the current one and dashed where it leaves it, with
    // every stop numbered in its new order.
    detour: detour ? splitByRoute(detour.route, route) : undefined,
    plannedStops: detour?.stops ?? plan?.stops,
  };
}
