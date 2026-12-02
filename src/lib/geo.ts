export type Pt = { lat: number; lng: number };
export type Zone = "in_range" | "out";

const EARTH_KM = 6371;

// Closest distance (km) from a point to a route, and how far along the route that spot is.
export function nearestOnRoute(point: Pt, route: Pt[]) {
  const toXY = (p: Pt) => ({
    x:
      (((p.lng - point.lng) * Math.PI) / 180) *
      Math.cos((point.lat * Math.PI) / 180) *
      EARTH_KM,
    y: (((p.lat - point.lat) * Math.PI) / 180) * EARTH_KM,
  });

  let best = { dist: Infinity, position: 0 };
  for (let i = 0; i < route.length - 1; i++) {
    const a = toXY(route[i]);
    const b = toXY(route[i + 1]);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / len2));
    const d = Math.hypot(a.x + t * dx, a.y + t * dy);
    if (d < best.dist) best = { dist: d, position: i + t };
  }
  return best;
}

// Splits a new route into the stretches that follow the current route and the stretches that leave
// it (a detour). A point within `toleranceKm` of the current route counts as on it. Short stretches
// that touch the current route in the middle of a detour, such as crossing it, stay part of the
// detour. Neighbouring stretches share their end point so the drawn lines join up.
export function splitByRoute(next: Pt[], current: Pt[], toleranceKm = 0.03, minSharedKm = 0.15) {
  const shared: Pt[][] = [];
  const added: Pt[][] = [];
  if (next.length < 2) return { shared, added };
  if (current.length < 2) return { shared, added: [next] };

  const onRoute = next.map((p) => nearestOnRoute(p, current).dist <= toleranceKm);
  const stepKm = (i: number) => {
    const a = next[i];
    const b = next[i + 1];
    const x = ((b.lng - a.lng) * Math.PI) / 180 * Math.cos((a.lat * Math.PI) / 180);
    const y = ((b.lat - a.lat) * Math.PI) / 180;
    return Math.hypot(x, y) * EARTH_KM;
  };

  // Runs of points that are all on, or all off, the current route.
  type Run = { on: boolean; from: number; to: number };
  const runs: Run[] = [];
  onRoute.forEach((on, i) => {
    const last = runs[runs.length - 1];
    if (last && last.on === on) last.to = i;
    else runs.push({ on, from: i, to: i });
  });
  // A short on-route run between two detour runs is part of the detour.
  runs.forEach((run, k) => {
    if (!run.on || k === 0 || k === runs.length - 1) return;
    let km = 0;
    for (let i = run.from; i < run.to; i++) km += stepKm(i);
    if (km < minSharedKm) run.on = false;
  });

  const flags: boolean[] = [];
  runs.forEach((run) => { for (let i = run.from; i <= run.to; i++) flags[i] = run.on; });

  let start = 0;
  for (let i = 1; i <= next.length; i++) {
    if (i < next.length && flags[i] === flags[start]) continue;
    // Include the next point so this stretch meets the following one.
    const piece = next.slice(start, Math.min(i + 1, next.length));
    if (piece.length > 1) {
      if (flags[start]) shared.push(piece);
      else added.push(...dropRetraced(piece, toleranceKm));
    }
    start = i;
  }
  return { shared, added };
}

// A detour often goes out to a pickup and comes back on the same road. Drawn twice, the two dashed
// lines fill each other's gaps and look solid, so the part that retraces road already drawn is left
// out. Points within `skipKm` behind the current one are not compared, since they always lie close.
function dropRetraced(piece: Pt[], toleranceKm: number, skipKm = 0.1): Pt[][] {
  const along: number[] = [0];
  for (let i = 1; i < piece.length; i++) {
    const a = piece[i - 1];
    const b = piece[i];
    const x = ((b.lng - a.lng) * Math.PI) / 180 * Math.cos((a.lat * Math.PI) / 180);
    const y = ((b.lat - a.lat) * Math.PI) / 180;
    along.push(along[i - 1] + Math.hypot(x, y) * EARTH_KM);
  }

  const pieces: Pt[][] = [];
  let current: Pt[] = [];
  let behind = 0;
  piece.forEach((p, i) => {
    while (behind < i && along[i] - along[behind + 1] > skipKm) behind++;
    const earlier = piece.slice(0, behind + 1);
    const retraced = earlier.length > 1 && along[i] - along[behind] > skipKm
      && nearestOnRoute(p, earlier).dist <= toleranceKm;
    if (retraced) {
      if (current.length > 1) pieces.push(current);
      current = [];
    } else {
      current.push(p);
    }
  });
  if (current.length > 1) pieces.push(current);
  return pieces;
}

// Both stops must be within the driver's maximum divergence and in route order.
export function classifyTrip(
  route: Pt[],
  pickup: Pt,
  dropoff: Pt,
  mdd: number,
) {
  const p = nearestOnRoute(pickup, route);
  const d = nearestOnRoute(dropoff, route);
  const worst = Math.max(p.dist, d.dist);

  const zone: Zone = p.position < d.position && worst <= mdd ? "in_range" : "out";
  return { zone, pickupKm: p.dist, dropoffKm: d.dist };
}

// [west, south, east, north] box around some points, with a little padding.
export function boundsOf(
  points: Pt[],
): [number, number, number, number] | undefined {
  if (points.length === 0) return undefined;
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity;
  for (const p of points) {
    w = Math.min(w, p.lng);
    e = Math.max(e, p.lng);
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
  }
  const pad = 0.005;
  return [w - pad, s - pad, e + pad, n + pad];
}

export function localDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Start and end of the local day, as ISO strings for Supabase queries.
export function dayRange(d: Date) {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  const e = new Date(d);
  e.setHours(23, 59, 59, 999);
  return { from: s.toISOString(), to: e.toISOString() };
}
