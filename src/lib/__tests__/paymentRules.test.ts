import { decide, SEARCH_GRACE_MS, type HeldBooking } from '../../../supabase/functions/payments/rules';
import { SEARCH_GRACE_MS as APP_SEARCH_GRACE_MS } from '@/lib/expiry';

// The rules the payments Edge Function uses to charge or release each held fare
// (docs/payments-plan.md).
const now = Date.parse('2026-11-30T18:00:00Z');
const soon = new Date(now + 60 * 60 * 1000).toISOString();

const booking = (over: Partial<HeldBooking> & { ride?: string; request?: string | null; departAt?: string | null } = {}): HeldBooking => ({
  status: over.status ?? 'accepted',
  noShowAt: over.noShowAt ?? null,
  riderCancelledAt: over.riderCancelledAt ?? null,
  rides: { status: over.ride ?? 'scheduled' },
  ride_requests: {
    status: over.request === undefined ? 'accepted' : over.request,
    departAt: over.departAt === undefined ? soon : over.departAt,
  },
});

describe('payment rules', () => {
  it('uses the same search grace as the app', () => {
    expect(SEARCH_GRACE_MS).toBe(APP_SEARCH_GRACE_MS);
  });

  describe('charges', () => {
    it('when the trip finishes', () => {
      expect(decide(booking({ ride: 'completed' }), now)).toBe('charge');
    });
    it('when the rider is a no-show, even if the driver later cancels the trip', () => {
      expect(decide(booking({ ride: 'in_progress', noShowAt: soon }), now)).toBe('charge');
      expect(decide(booking({ ride: 'cancelled', noShowAt: soon }), now)).toBe('charge');
    });
    it('when the rider cancels after the start', () => {
      expect(decide(booking({ status: 'cancelled', ride: 'in_progress', riderCancelledAt: soon }), now)).toBe('charge');
    });
  });

  describe('keeps holding', () => {
    it('a booking before and during the trip', () => {
      expect(decide(booking({ ride: 'scheduled' }), now)).toBe('keep');
      expect(decide(booking({ ride: 'in_progress' }), now)).toBe('keep');
    });
    it('a request the driver has not answered on an open search', () => {
      expect(decide(booking({ status: 'pending', request: 'open' }), now)).toBe('keep');
      expect(decide(booking({ status: 'pending', request: 'pending' }), now)).toBe('keep');
    });
    it('a request whose search is less than an hour past its time', () => {
      const late = new Date(now - SEARCH_GRACE_MS + 60_000).toISOString();
      expect(decide(booking({ status: 'pending', request: 'open', departAt: late }), now)).toBe('keep');
    });
  });

  describe('releases', () => {
    it('when the driver cancels, before or after the start', () => {
      expect(decide(booking({ ride: 'cancelled' }), now)).toBe('release');
      expect(decide(booking({ status: 'cancelled', ride: 'cancelled', request: 'open' }), now)).toBe('release');
    });
    it('when the driver declines or another driver accepts first', () => {
      expect(decide(booking({ status: 'declined', request: 'open' }), now)).toBe('release');
      expect(decide(booking({ status: 'taken', request: 'accepted' }), now)).toBe('release');
    });
    it('when the rider cancels before the start', () => {
      expect(decide(booking({ status: 'cancelled', ride: 'scheduled', request: 'cancelled' }), now)).toBe('release');
    });
    it('a request whose search was closed or expired', () => {
      expect(decide(booking({ status: 'pending', request: 'cancelled' }), now)).toBe('release');
      const old = new Date(now - SEARCH_GRACE_MS - 60_000).toISOString();
      expect(decide(booking({ status: 'pending', request: 'open', departAt: old }), now)).toBe('release');
    });
    it('a request on a trip that already started or ended', () => {
      expect(decide(booking({ status: 'pending', request: 'open', ride: 'in_progress' }), now)).toBe('release');
      expect(decide(booking({ status: 'pending', request: 'open', ride: 'completed' }), now)).toBe('release');
    });
  });
});
