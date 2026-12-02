// Which departures a rider's search matches. Nothing here reads the database.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// eslint-disable-next-line import/first
import { matchWindow, MATCH_WINDOW_MS } from '@/lib/rides';

describe('matchWindow', () => {
  const at = (iso: string) => new Date(iso);

  it('runs from the rider\'s time to 30 minutes after it', () => {
    const w = matchWindow(at('2026-12-02T15:00:00.000Z'), '2026-12-02T09:00:00.000Z');
    expect(w).toEqual({ from: '2026-12-02T15:00:00.000Z', to: '2026-12-02T15:30:00.000Z' });
    expect(MATCH_WINDOW_MS).toBe(30 * 60 * 1000);
  });

  it('leaves out a ride hours later on the same day', () => {
    const w = matchWindow(at('2026-12-02T03:00:00.000Z'), '2026-12-02T01:00:00.000Z');
    expect(Date.parse('2026-12-02T15:00:00.000Z') <= Date.parse(w.to)).toBe(false);
  });

  it('starts at the oldest ride that has not expired when the search time has passed', () => {
    const w = matchWindow(at('2026-12-02T15:00:00.000Z'), '2026-12-02T15:10:00.000Z');
    expect(w).toEqual({ from: '2026-12-02T15:10:00.000Z', to: '2026-12-02T15:30:00.000Z' });
  });
});
