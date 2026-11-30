import {
  pickupPlanMatches, planPickupOrder, pickupPlanPoints, type DrivingTimeMatrix, type PickupPassenger, type PickupStop,
} from '@/lib/pickupPlanner';

const start = { lat: 53.5, lng: -113.6 };
const end = { lat: 53.5, lng: -113.5 };
const rider = (id: string, directMin: number, lng: number): PickupPassenger => ({
  requestId: id,
  pickup: { lat: 53.5, lng },
  dropoff: { lat: 53.5, lng: lng + 0.01 },
  directMin,
});

// Every pickup comes before its drop-off.
function pickupsFirst(stops: PickupStop[]) {
  return stops.every((stop, i) =>
    stop.type === 'pickup' || stops.slice(0, i).some((s) => s.type === 'pickup' && s.requestId === stop.requestId));
}

describe('planPickupOrder', () => {
  it('plans one rider as pickup then drop-off', () => {
    // Points: start, pickup, drop-off, end.
    const times: DrivingTimeMatrix = [
      [0, 5, 15, 25],
      [5, 0, 10, 20],
      [15, 10, 0, 10],
      [25, 20, 10, 0],
    ];
    const result = planPickupOrder(start, end, [rider('a', 10, -113.58)], times);
    expect(result.kind).toBe('planned');
    if (result.kind !== 'planned') return;
    expect(result.stops.map((s) => s.type)).toEqual(['pickup', 'dropoff']);
    expect(result.durationMin).toBe(25);
    expect(result.method).toBe('exact');
  });

  it('refuses a rider whose time in the car would pass 1.5 times their direct trip', () => {
    // Their direct trip is 10 min, so 15 is the cap; the only way takes 20.
    const times: DrivingTimeMatrix = [
      [0, 5, 25, 35],
      [5, 0, 20, 30],
      [25, 20, 0, 10],
      [35, 30, 10, 0],
    ];
    const result = planPickupOrder(start, end, [rider('a', 10, -113.58)], times);
    expect(result).toMatchObject({ kind: 'unavailable', reason: 'no_feasible_order' });
  });

  it('orders two riders with every pickup before its drop-off', () => {
    const passengers = [rider('a', 20, -113.58), rider('b', 20, -113.56)];
    const points = pickupPlanPoints(start, end, passengers);
    // Driving time is proportional to the distance along the line.
    const times = points.map((p) => points.map((q) => Math.round(Math.abs(p.lng - q.lng) * 1000)));
    const result = planPickupOrder(start, end, passengers, times);
    expect(result.kind).toBe('planned');
    if (result.kind !== 'planned') return;
    expect(result.stops).toHaveLength(4);
    expect(pickupsFirst(result.stops)).toBe(true);
    // Straight along the line is the least driving: start to end, 100 min.
    expect(result.durationMin).toBe(100);
  });

  it('rejects a road that cannot be driven', () => {
    const times: DrivingTimeMatrix = [
      [0, 5, null, 25],
      [5, 0, null, 20],
      [15, 10, 0, 10],
      [25, 20, 10, 0],
    ];
    expect(planPickupOrder(start, end, [rider('a', 10, -113.58)], times).kind).toBe('unavailable');
  });

  it('reports bad input instead of planning', () => {
    const times: DrivingTimeMatrix = [[0, 1], [1, 0]];
    expect(planPickupOrder(start, end, [rider('a', 10, -113.58)], times).kind).toBe('error');
    const square = Array.from({ length: 6 }, () => Array(6).fill(1));
    expect(planPickupOrder(start, end, [rider('a', 10, -113.58), rider('a', 10, -113.56)], square).kind)
      .toBe('error');
  });
});

describe('pickupPlanMatches', () => {
  const stops: PickupStop[] = [
    { ...start, type: 'pickup', requestId: 'r1' },
    { ...end, type: 'dropoff', requestId: 'r1' },
  ];

  it('matches a plan with exactly the accepted requests', () => {
    expect(pickupPlanMatches({ passengerIds: ['p1'], stops }, [{ id: 'r1', passengerId: 'p1' }])).toBe(true);
  });

  it('notices a request missing from the plan', () => {
    expect(pickupPlanMatches({ passengerIds: ['p1'], stops }, [
      { id: 'r1', passengerId: 'p1' },
      { id: 'r2', passengerId: 'p2' },
    ])).toBe(false);
  });

  it('treats no plan as right only when nobody is booked', () => {
    expect(pickupPlanMatches(null, [])).toBe(true);
    expect(pickupPlanMatches(null, [{ id: 'r1', passengerId: 'p1' }])).toBe(false);
  });
});
