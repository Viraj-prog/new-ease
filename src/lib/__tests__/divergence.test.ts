import { DIVERGENCE_STOPS, divergenceCaption, divergenceStopIndex, formatDivergence } from '@/lib/divergence';

describe('divergence steps', () => {
  it('runs from 100 m to 5 km, every 100 m up to 1 km and then every 500 m', () => {
    expect(DIVERGENCE_STOPS[0]).toBe(0.1);
    expect(DIVERGENCE_STOPS.at(-1)).toBe(5);
    expect(DIVERGENCE_STOPS.slice(0, 10)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]);
    expect(DIVERGENCE_STOPS.slice(10)).toEqual([1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]);
  });

  it('finds the step for a saved distance, or the closest one', () => {
    expect(DIVERGENCE_STOPS[divergenceStopIndex(2)]).toBe(2);
    expect(DIVERGENCE_STOPS[divergenceStopIndex(0.100000001)]).toBe(0.1);
    expect(DIVERGENCE_STOPS[divergenceStopIndex(1.2)]).toBe(1.0);
    expect(DIVERGENCE_STOPS[divergenceStopIndex(0)]).toBe(0.1);
    expect(DIVERGENCE_STOPS[divergenceStopIndex(9)]).toBe(5);
  });

  it('shows distances without float noise', () => {
    expect(formatDivergence(0.100000001)).toBe('0.1 km');
    expect(formatDivergence(2)).toBe('2 km');
    expect(formatDivergence(2.5)).toBe('2.5 km');
  });

  it('says that 100 m means riders on the route only', () => {
    expect(divergenceCaption(0.1)).toBe('only riders on your route');
    expect(divergenceCaption(0.5)).toBe('from your route');
  });
});
