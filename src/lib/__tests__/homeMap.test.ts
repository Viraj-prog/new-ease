import type { Preview } from '@/hooks/useRoutePreview';
import type { Pt } from '@/lib/geo';
import { homeMapContent } from '@/lib/homeMap';
import type { Trip } from '@/lib/rides';
import type { Colors } from '@/styles/theme';

// What the Home map draws in each state.
const colors = { brand: 'blue', alert: 'red' } as Colors;
const a: Pt = { lat: 53.5, lng: -113.5 };
const b: Pt = { lat: 53.52, lng: -113.6 };
const base = { shownTrip: null, trip: null, preview: null, requestMarkers: [], pickup: null, dropoff: null, colors };

describe('homeMapContent', () => {
  it('shows nothing on an empty Home', () => {
    expect(homeMapContent(base)).toMatchObject({ route: [], markers: [] });
  });

  it("shows a rider's two ends in blue and red", () => {
    const { markers } = homeMapContent({ ...base, pickup: a, dropoff: b });
    expect(markers.map((m) => [m.id, m.color])).toEqual([['pickup', 'blue'], ['dropoff', 'red']]);
  });

  it('shows a previewed route with its start and end', () => {
    const preview = { driver: true, route: [a, b], start: a, end: b, distanceKm: 1, durationMin: 2 } as Preview;
    const content = homeMapContent({ ...base, preview });
    expect(content.route).toEqual([a, b]);
    expect(content.markers.map((m) => m.id)).toEqual(['start', 'end']);
  });

  it("shows a driver's trip with its ends and a blue dot for each waiting rider", () => {
    const trip = { route: [a, b], plan: null } as unknown as Trip;
    const rider = { id: 'req-1', point: a, color: 'green' };
    const { markers } = homeMapContent({ ...base, shownTrip: trip, trip, requestMarkers: [rider] });
    expect(markers.map((m) => [m.id, m.color])).toEqual([
      ['trip-start', 'blue'], ['trip-end', 'red'], ['req-1', 'blue'],
    ]);
  });

  it('hides the dot of the rider whose detour is open and shows the detour', () => {
    const trip = { route: [a, b], plan: null } as unknown as Trip;
    const rider = { id: 'req-1', point: a, color: 'green' };
    const detour = { requestId: 'req-1', route: [a, b], stops: [] };
    const content = homeMapContent({ ...base, shownTrip: trip, trip, requestMarkers: [rider], detour });
    expect(content.markers.map((m) => m.id)).toEqual(['trip-start', 'trip-end']);
    expect(content.detour).toBeDefined();
    expect(content.plannedStops).toEqual([]);
  });

  it('ignores a detour when the sheet is not showing the trip', () => {
    const detour = { requestId: 'req-1', route: [a, b], stops: [] };
    expect(homeMapContent({ ...base, detour }).detour).toBeUndefined();
  });
});
