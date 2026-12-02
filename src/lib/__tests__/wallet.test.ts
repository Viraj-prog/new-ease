import type { PreviousTrip } from '@/lib/previousTrips';
import { formatMoney, formatWalletAmount, walletSummary } from '@/lib/wallet';

const now = Date.parse('2026-11-30T18:00:00Z');
const daysAgo = (d: number) => new Date(now - d * 24 * 60 * 60 * 1000).toISOString();
const trip = (over: Partial<PreviousTrip>): PreviousTrip => ({
  key: Math.random().toString(),
  role: 'driver',
  delivery: false,
  start: 'Southgate',
  end: 'West Edmonton Mall',
  departAt: daysAgo(1),
  otherName: 'Sam',
  destination: 'West Edmonton Mall',
  destinationPoint: null,
  price: 5,
  estimated: false,
  statusLabel: 'Completed',
  ...over,
});

describe('walletSummary', () => {
  it('adds up earnings from driving and spending from riding', () => {
    const s = walletSummary([
      trip({ role: 'driver', price: 6.18 }),
      trip({ role: 'driver', price: 3.83 }),
      trip({ role: 'rider', price: 4.1 }),
    ], now);
    expect(s.earned).toBe(10.01);
    expect(s.spent).toBe(4.1);
    expect(s.entries).toHaveLength(3);
  });

  it('only counts completed trips with a fare', () => {
    const s = walletSummary([
      trip({ statusLabel: 'Cancelled' }),
      trip({ statusLabel: 'No show' }),
      trip({ price: null }),
      trip({ price: 0 }),
      trip({ price: 2 }),
    ], now);
    expect(s.entries).toHaveLength(1);
    expect(s.earned).toBe(2);
  });

  it('separates this week from older trips', () => {
    const s = walletSummary([
      trip({ price: 5, departAt: daysAgo(2) }),
      trip({ price: 7, departAt: daysAgo(10) }),
      trip({ role: 'rider', price: 3, departAt: daysAgo(30) }),
    ], now);
    expect(s.earned).toBe(12);
    expect(s.earnedThisWeek).toBe(5);
    expect(s.spentThisWeek).toBe(0);
  });

  it('lists the newest trip first', () => {
    const s = walletSummary([
      trip({ key: 'old', departAt: daysAgo(5) }),
      trip({ key: 'new', departAt: daysAgo(1) }),
    ], now);
    expect(s.entries.map((e) => e.key)).toEqual(['new', 'old']);
  });
});

describe('wallet amounts', () => {
  it('shows earnings with a plus, spending with a minus, and estimates with ~', () => {
    expect(formatWalletAmount({ role: 'driver', amount: 6.18, estimated: false })).toBe('+$6.18');
    expect(formatWalletAmount({ role: 'rider', amount: 3.8333, estimated: false })).toBe('−$3.83');
    expect(formatWalletAmount({ role: 'rider', amount: 2, estimated: true })).toBe('−~$2.00');
    expect(formatMoney(0)).toBe('$0.00');
  });
});
