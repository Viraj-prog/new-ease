// The distances a driver can pick for their maximum divergence: every 100 m up to 1 km, where a
// small change matters, then every 500 m up to 5 km.
export const DIVERGENCE_STOPS: readonly number[] = [
  0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1,
  1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5,
];

// The step closest to a distance, so a saved value from before the steps changed still fits.
export function divergenceStopIndex(km: number) {
  let best = 0;
  DIVERGENCE_STOPS.forEach((stop, i) => {
    if (Math.abs(stop - km) < Math.abs(DIVERGENCE_STOPS[best] - km)) best = i;
  });
  return best;
}

// A distance as the app shows it: "0.1 km", "2 km", "2.5 km". Rounds away float noise from the
// database, such as 0.100000001.
export function formatDivergence(km: number) {
  return `${Number(km.toFixed(1))} km`;
}

// At 100 m only riders on the driver's own road match, so the setting says so.
export function divergenceCaption(km: number) {
  return km <= 0.1 ? 'only riders on your route' : 'from your route';
}
