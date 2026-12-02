import { avatarSlot, formatAddedDistance, formatDriverFare } from '@/lib/driverExtras';
import { isExpired, laterOf, OVERDUE_MS, SEARCH_GRACE_MS } from '@/lib/expiry';
import type { PickupStop } from '@/lib/pickupPlanner';

// stopProgress also talks to the database; the tests only use its pure helper.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// eslint-disable-next-line import/first
import { bookedStops } from '@/lib/stopProgress';

describe('expiry', () => {
  const now = Date.parse('2026-11-30T18:00:00Z');
  beforeEach(() => jest.useFakeTimers().setSystemTime(now));
  afterEach(() => jest.useRealTimers());

  it('keeps a search for an hour after its time, then expires it', () => {
    expect(SEARCH_GRACE_MS).toBe(60 * 60 * 1000);
    expect(isExpired(new Date(now - 59 * 60 * 1000).toISOString())).toBe(false);
    expect(isExpired(new Date(now - 61 * 60 * 1000).toISOString())).toBe(true);
  });

  it('never expires a trip without a time', () => {
    expect(isExpired(null)).toBe(false);
    expect(isExpired(undefined)).toBe(false);
  });

  it('asks about a trip 3 hours late', () => {
    expect(OVERDUE_MS).toBe(3 * 60 * 60 * 1000);
  });

  it('picks the later of two times', () => {
    expect(laterOf('2026-11-30T10:00:00Z', '2026-11-30T11:00:00Z')).toBe('2026-11-30T11:00:00Z');
    expect(laterOf('2026-11-30T12:00:00Z', '2026-11-30T11:00:00Z')).toBe('2026-11-30T12:00:00Z');
  });
});

describe('request card text', () => {
  it('says how much a rider adds to the drive', () => {
    expect(formatAddedDistance(3.74)).toBe('Adds 3.7 km');
    expect(formatAddedDistance(0.04)).toBe('No extra driving');
    expect(formatAddedDistance(-0.04)).toBe('No extra driving');
    expect(formatAddedDistance(-1.25)).toBe('Route 1.3 km shorter');
  });

  it('shows the fare in dollars, or says it is missing', () => {
    expect(formatDriverFare(3.8333)).toBe('$3.83');
    expect(formatDriverFare(null)).toBe('Fare unavailable');
  });

  it('colours avatars in a repeating order', () => {
    expect([0, 1, 2, 3, 4, 5].map(avatarSlot)).toEqual([2, 4, 1, 0, 3, 2]);
  });
});

describe('bookedStops', () => {
  const at = { lat: 53.5, lng: -113.5 };
  const stops: PickupStop[] = [
    { ...at, type: 'pickup', requestId: 'a' },
    { ...at, type: 'pickup', requestId: 'b' },
    { ...at, type: 'dropoff', requestId: 'a' },
    { ...at, type: 'dropoff', requestId: 'b' },
  ];

  it('marks stops done as riders are picked up and dropped off', () => {
    const result = bookedStops(stops, [
      { requestId: 'a', pickedUpAt: '2026-11-30T18:00:00Z', droppedOffAt: null },
      { requestId: 'b', pickedUpAt: null, droppedOffAt: null },
    ]);
    expect(result.map((s) => [s.stop.requestId, s.stop.type, s.done])).toEqual([
      ['a', 'pickup', true],
      ['b', 'pickup', false],
      ['a', 'dropoff', false],
      ['b', 'dropoff', false],
    ]);
    expect(result[2].pickedUp).toBe(true);
  });

  it('drops both stops of a rider who is no longer booked, such as a no-show', () => {
    const result = bookedStops(stops, [{ requestId: 'a', pickedUpAt: null, droppedOffAt: null }]);
    expect(result.map((s) => s.stop.requestId)).toEqual(['a', 'a']);
  });
});
