// These modules also reach the database or the phone's location; the tests only use their pure parts.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-location', () => ({}));

/* eslint-disable import/first */
import { cartLines, categorySlot, itemsByCategory, money, oneStore, subtotalOf, type Store } from '@/lib/delivery';
import { driverExtras, formatAddedDistance } from '@/lib/driverExtras';
import { passwordProblem } from '@/lib/password';
import { formatCents } from '@/lib/payments';
import { CURRENT_LABEL, errText, isCurrentLabel } from '@/lib/places';
import type { Result } from '@/lib/rides';
import { slotItems } from '@/lib/savedSlots';
import type { SavedPlace } from '@/lib/savedTrips';
/* eslint-enable import/first */

describe('passwordProblem', () => {
  it('asks for at least 6 characters first', () => {
    expect(passwordProblem('abc', 'xyz')?.[0]).toBe('Weak password');
  });
  it('then asks for both fields to match', () => {
    expect(passwordProblem('abcdef', 'abcdeg')?.[0]).toBe('Passwords do not match');
  });
  it('accepts a matching password of 6 or more characters', () => {
    expect(passwordProblem('abcdef', 'abcdef')).toBeNull();
  });
});

describe('places', () => {
  it('reads "Current location" in any case and spacing', () => {
    expect(isCurrentLabel(CURRENT_LABEL)).toBe(true);
    expect(isCurrentLabel('  current LOCATION ')).toBe(true);
    expect(isCurrentLabel('Current location 2')).toBe(false);
  });
  it('turns errors, database errors and anything else into a message', () => {
    expect(errText(new Error('boom'))).toBe('boom');
    expect(errText({ message: 'from the database' })).toBe('from the database');
    expect(errText({ message: 42 })).toBe('Something went wrong.');
    expect(errText(null)).toBe('Something went wrong.');
  });
});

describe('formatCents', () => {
  it('shows Stripe cents as dollars', () => {
    expect(formatCents(383)).toBe('$3.83');
    expect(formatCents(50)).toBe('$0.50');
    expect(formatCents(1200)).toBe('$12.00');
  });
});

describe('saved slots', () => {
  it('always lists Home, Work and School, filled in where the user saved them', () => {
    const work = { kind: 'work', label: 'Office' } as unknown as SavedPlace;
    const items = slotItems([work]);
    expect(items.map((i) => i.label)).toEqual(['Home', 'Work', 'School']);
    expect(items.map((i) => i.place)).toEqual([null, work, null]);
  });
});

describe('delivery cart', () => {
  const item = (id: string, price: number) => ({
    id, storeId: 's', name: id, unit: 'each', category: 'c', description: '', price, emoji: '',
  });
  const stores: Store[] = [{ id: 's', name: 'Store', tint: 'blue', items: [item('milk', 1.89), item('bread', 3.1)] }];

  it('keeps items with a quantity that still exist', () => {
    const lines = cartLines({ milk: 3, bread: 0, gone: 2 }, stores);
    expect(lines.map((l) => [l.item.id, l.qty])).toEqual([['milk', 3]]);
  });
  it('sells every item as one store, in rows by category', () => {
    const other: Store = { id: 't', name: 'Other', tint: 'red', items: [{ ...item('lamp', 20), category: 'Home' }] };
    const one = oneStore([stores[0], other]);
    expect(one.name).toBe('Ease Market');
    expect(one.items.every((i) => i.storeId === one.id)).toBe(true);
    const milk = { ...item('milk', 1), category: 'Dairy' };
    const rows = itemsByCategory([milk, { ...item('lamp', 2), category: 'Home' }, { ...item('eggs', 3), category: 'Dairy' }]);
    expect(rows.map((r) => [r.category, r.items.length])).toEqual([['Dairy', 2], ['Home', 1]]);
  });
  it('gives each category a fixed colour slot', () => {
    expect(categorySlot('Produce')).toBe(1);
    expect(categorySlot('Snacks')).toBe(categorySlot('Snacks'));
    expect(categorySlot('Snacks')).toBeGreaterThanOrEqual(0);
    expect(categorySlot('Snacks')).toBeLessThan(5);
  });
  it('adds up in cents so prices do not drift', () => {
    const lines = cartLines({ milk: 3, bread: 1 }, stores);
    expect(subtotalOf(lines)).toBe(8.77);
    expect(money(subtotalOf(lines))).toBe('$8.77');
  });
});

describe('driver placeholders', () => {
  const ride = (rideId: string, pickupKm = 1) => ({ rideId, pickupKm }) as Result;

  it('are the same every time for a ride', () => {
    expect(driverExtras(ride('ride-1'))).toEqual(driverExtras(ride('ride-1')));
  });
  it('make a plate like "ABC 1234"', () => {
    expect(driverExtras(ride('ride-2')).plate).toMatch(/^[A-Z]{3} \d{4}$/);
  });
  it('put the driver at least 2 minutes away, more the farther the pickup', () => {
    expect(driverExtras(ride('r', 0)).minAway).toBe(2);
    expect(driverExtras(ride('r', 5)).minAway).toBe(12);
  });
  it('describe the added distance', () => {
    expect(formatAddedDistance(0.02)).toBe('No extra driving');
    expect(formatAddedDistance(1.26)).toBe('Adds 1.3 km');
    expect(formatAddedDistance(-0.5)).toBe('Route 0.5 km shorter');
  });
});
