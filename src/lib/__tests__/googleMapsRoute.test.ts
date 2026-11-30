import { buildGoogleMapsLegs } from '@/lib/googleMapsRoute';

const start = { lat: 53.5, lng: -113.6 };
const end = { lat: 53.52, lng: -113.4 };
const stop = (i: number) => ({ lat: 53.5 + i / 100, lng: -113.55 + i / 100 });
const params = (url: string) => new URL(url).searchParams;

describe('buildGoogleMapsLegs', () => {
  it('goes from the start to the end when there are no stops', () => {
    const legs = buildGoogleMapsLegs(start, end, []);
    expect(legs).toHaveLength(1);
    const q = params(legs[0]);
    expect(q.get('origin')).toBe('53.500000,-113.600000');
    expect(q.get('destination')).toBe('53.520000,-113.400000');
    expect(q.get('waypoints')).toBeNull();
    expect(q.get('travelmode')).toBe('driving');
  });

  it('starts from the phone, with the stops in order, when there are stops', () => {
    const legs = buildGoogleMapsLegs(start, end, [stop(1), stop(2)]);
    expect(legs).toHaveLength(1);
    const q = params(legs[0]);
    expect(q.get('origin')).toBeNull();
    expect(q.get('waypoints')).toBe('53.510000,-113.540000|53.520000,-113.530000');
    expect(q.get('destination')).toBe('53.520000,-113.400000');
  });

  it('splits more than three stops into legs of three waypoints and a destination', () => {
    const legs = buildGoogleMapsLegs(start, end, [1, 2, 3, 4, 5].map(stop));
    expect(legs).toHaveLength(2);
    const first = params(legs[0]);
    expect(first.get('waypoints')!.split('|')).toHaveLength(3);
    expect(first.get('destination')).toBe('53.540000,-113.510000');
    // The second leg sets off from where the first ended and finishes at the trip's end.
    const second = params(legs[1]);
    expect(second.get('origin')).toBe('53.540000,-113.510000');
    expect(second.get('waypoints')).toBe('53.550000,-113.500000');
    expect(second.get('destination')).toBe('53.520000,-113.400000');
  });

  it('leaves out the origin when resuming from the phone', () => {
    expect(params(buildGoogleMapsLegs(start, end, [], true)[0]).get('origin')).toBeNull();
  });

  it('refuses a stop with a bad coordinate', () => {
    expect(() => buildGoogleMapsLegs(start, end, [{ lat: 95, lng: 0 }])).toThrow('invalid navigation stop');
    expect(() => buildGoogleMapsLegs(start, { lat: NaN, lng: 0 }, [])).toThrow();
  });
});
