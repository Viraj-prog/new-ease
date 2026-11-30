import { boundsOf, classifyTrip, dayRange, nearestOnRoute, splitByRoute, type Pt } from '@/lib/geo';

// Points along a straight line, roughly every `stepKm` (Edmonton latitude).
function line(from: Pt, to: Pt, count: number): Pt[] {
  return Array.from({ length: count }, (_, i) => ({
    lat: from.lat + ((to.lat - from.lat) * i) / (count - 1),
    lng: from.lng + ((to.lng - from.lng) * i) / (count - 1),
  }));
}

// An east-west route about 6.6 km long.
const west = { lat: 53.5, lng: -113.6 };
const east = { lat: 53.5, lng: -113.5 };
const route = line(west, east, 67);

describe('nearestOnRoute', () => {
  it('is zero for a point on the route', () => {
    expect(nearestOnRoute({ lat: 53.5, lng: -113.55 }, route).dist).toBeCloseTo(0, 3);
  });

  it('measures the distance to the route in km', () => {
    // 0.009 degrees of latitude is about 1 km.
    expect(nearestOnRoute({ lat: 53.509, lng: -113.55 }, route).dist).toBeCloseTo(1.0, 1);
  });

  it('says how far along the route the closest spot is', () => {
    const early = nearestOnRoute({ lat: 53.501, lng: -113.59 }, route).position;
    const late = nearestOnRoute({ lat: 53.501, lng: -113.51 }, route).position;
    expect(early).toBeLessThan(late);
  });
});

describe('classifyTrip', () => {
  const near = (lng: number) => ({ lat: 53.505, lng }); // about 0.55 km off the route

  it('accepts a rider within the divergence going the same way', () => {
    const result = classifyTrip(route, near(-113.59), near(-113.51), 2);
    expect(result.zone).toBe('in_range');
    expect(result.pickupKm).toBeCloseTo(0.56, 1);
  });

  it('refuses a rider going the opposite way', () => {
    expect(classifyTrip(route, near(-113.51), near(-113.59), 2).zone).toBe('out');
  });

  it('refuses a rider whose pickup or drop-off is beyond the divergence', () => {
    expect(classifyTrip(route, near(-113.59), near(-113.51), 0.5).zone).toBe('out');
    expect(classifyTrip(route, { lat: 53.53, lng: -113.59 }, near(-113.51), 2).zone).toBe('out');
  });
});

describe('splitByRoute', () => {
  it('marks a new route that follows the current one as all shared', () => {
    const { shared, added } = splitByRoute(route, route);
    expect(added).toHaveLength(0);
    expect(shared.flat().length).toBeGreaterThanOrEqual(route.length);
  });

  it('treats everything as added when there is no current route', () => {
    expect(splitByRoute(route, [])).toEqual({ shared: [], added: [route] });
  });

  it('dashes only the detour, and draws a road driven twice only once', () => {
    // Leave the route at the middle, drive about 1 km north to a pickup and come back the same way.
    const middle = { lat: 53.5, lng: -113.55 };
    const pickup = { lat: 53.509, lng: -113.55 };
    const out = line(middle, pickup, 11);
    const back = [...out].reverse();
    const next = [...line(west, middle, 34), ...out.slice(1), ...back.slice(1), ...line(middle, east, 34).slice(1)];

    const { shared, added } = splitByRoute(next, route);
    expect(added.length).toBeGreaterThan(0);
    // Every dashed point is off the current route.
    for (const p of added.flat()) expect(nearestOnRoute(p, route).dist).toBeGreaterThan(0.03);
    // The way back retraces the way out, so fewer points are dashed than the detour has.
    expect(added.flat().length).toBeLessThan(out.length + back.length - 2);
    // The start and the end of the trip stay solid.
    expect(shared[0][0]).toEqual(west);
    expect(shared[shared.length - 1].at(-1)).toEqual(east);
  });
});

describe('boundsOf', () => {
  it('is undefined with no points', () => {
    expect(boundsOf([])).toBeUndefined();
  });

  it('pads the box around the points', () => {
    const [w, s, e, n] = boundsOf([west, east, { lat: 53.51, lng: -113.55 }])!;
    expect(w).toBeLessThan(-113.6);
    expect(e).toBeGreaterThan(-113.5);
    expect(s).toBeLessThan(53.5);
    expect(n).toBeGreaterThan(53.51);
  });
});

describe('dayRange', () => {
  it('covers the whole local day', () => {
    const { from, to } = dayRange(new Date(2026, 10, 30, 15, 30));
    const start = new Date(from);
    const end = new Date(to);
    expect([start.getHours(), start.getMinutes()]).toEqual([0, 0]);
    expect([end.getHours(), end.getMinutes()]).toEqual([23, 59]);
    expect(start.getDate()).toBe(30);
    expect(end.getDate()).toBe(30);
  });
});
