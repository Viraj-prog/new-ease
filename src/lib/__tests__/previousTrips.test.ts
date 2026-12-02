// The History rows' wording. Nothing here reads the database.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// eslint-disable-next-line import/first
import { roleLabel } from '@/lib/previousTrips';

describe('roleLabel', () => {
  it('says how the user took part in each kind of trip', () => {
    expect(roleLabel({ role: 'driver', delivery: false })).toBe('You drove');
    expect(roleLabel({ role: 'driver', delivery: true })).toBe('You delivered');
    expect(roleLabel({ role: 'rider', delivery: false })).toBe('You rode');
    expect(roleLabel({ role: 'rider', delivery: true })).toBe('You ordered');
  });
});
