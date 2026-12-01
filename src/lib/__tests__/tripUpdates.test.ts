import type { Snapshot } from '@/lib/tripUpdates';

// The notices only compare two snapshots; nothing here reads the database.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
// eslint-disable-next-line import/first
import { tripEvents } from '@/lib/tripUpdates';

type State = Snapshot[string];
const base: State = {
  side: 'rider',
  delivery: false,
  offer: 'pending',
  ride: 'scheduled',
  byDriver: false,
  noShow: false,
  endedEarly: false,
  dropped: false,
  destination: 'West Edmonton Mall',
  otherId: 'someone',
};
const rider = (over: Partial<State> = {}): Snapshot => ({ 'rider:o1': { ...base, ...over } });
const driver = (over: Partial<State> = {}): Snapshot => ({ 'driver:o1': { ...base, side: 'driver', ...over } });
const titles = (before: Snapshot, after: Snapshot) => tripEvents(before, after).map((e) => e.title);

describe('rider notices', () => {
  it('says when a driver accepts', () => {
    expect(titles(rider(), rider({ offer: 'accepted' }))).toEqual(['Trip Successfully Booked!']);
  });

  it('says when the trip starts and finishes', () => {
    const booked = rider({ offer: 'accepted' });
    expect(titles(booked, rider({ offer: 'accepted', ride: 'in_progress' }))).toEqual(['Your trip has started']);
    expect(titles(rider({ offer: 'accepted', ride: 'in_progress' }), rider({ offer: 'accepted', ride: 'completed' })))
      .toEqual(['Your trip is finished']);
  });

  it('says when a driver declines, or cancels the whole trip', () => {
    expect(titles(rider(), rider({ offer: 'declined' }))).toEqual(['{name} can’t take your request']);
    expect(titles(rider(), rider({ offer: 'declined', ride: 'cancelled' })))
      .toEqual(['A trip you asked for was cancelled']);
  });

  it('tells apart a cancellation before and after the trip started', () => {
    const booked = rider({ offer: 'accepted' });
    expect(titles(booked, rider({ offer: 'cancelled', byDriver: true }))).toEqual(['Your driver cancelled']);
    expect(titles(booked, rider({ offer: 'cancelled', byDriver: true, endedEarly: true })))
      .toEqual(['Your driver cancelled the trip']);
  });

  it('says when the rider was marked as a no show', () => {
    expect(titles(rider({ offer: 'accepted' }), rider({ offer: 'cancelled', noShow: true })))
      .toEqual(['Marked as a no show']);
  });

  it('stays quiet when nothing changed', () => {
    expect(titles(rider({ offer: 'accepted' }), rider({ offer: 'accepted' }))).toEqual([]);
  });
});

describe('driver notices', () => {
  it('says when a new request arrives', () => {
    expect(titles({}, driver())).toEqual(['New trip request']);
  });

  it('says when a rider withdraws a request or cancels a booking', () => {
    expect(titles(driver(), driver({ offer: 'cancelled' }))).toEqual(['A request was withdrawn']);
    expect(titles(driver({ offer: 'accepted' }), driver({ offer: 'cancelled' }))).toEqual(['A passenger cancelled']);
  });

  it('says nothing about a trip that is over', () => {
    expect(titles({}, driver({ ride: 'completed' }))).toEqual([]);
  });
});

it('puts the most urgent notice first', () => {
  const before: Snapshot = { ...rider({ offer: 'accepted' }), 'rider:o2': { ...base } };
  const after: Snapshot = {
    'rider:o2': { ...base, offer: 'accepted' },
    'rider:o1': { ...base, offer: 'cancelled', byDriver: true },
  };
  expect(titles(before, after)).toEqual(['Your driver cancelled', 'Trip Successfully Booked!']);
});

describe('delivery order notices', () => {
  const order = (over: Partial<State> = {}) => rider({ delivery: true, ...over });
  const trip = (over: Partial<State> = {}) => driver({ delivery: true, ...over });

  it('tells the customer each step of their order', () => {
    expect(titles(order(), order({ offer: 'accepted' }))).toEqual(['Order accepted']);
    const accepted = order({ offer: 'accepted' });
    expect(titles(accepted, order({ offer: 'accepted', ride: 'in_progress' }))).toEqual(['Your order is on the way']);
    const started = order({ offer: 'accepted', ride: 'in_progress' });
    expect(titles(started, order({ offer: 'accepted', ride: 'in_progress', dropped: true }))).toEqual(['Your order was delivered']);
  });

  it('tells the customer when the driver declines or cancels', () => {
    expect(titles(order(), order({ offer: 'declined' }))).toEqual(['{name} can’t take your order']);
    expect(titles(order({ offer: 'accepted' }), order({ offer: 'cancelled', byDriver: true })))
      .toEqual(['Your driver cancelled']);
  });

  it('tells the driver about new and cancelled orders', () => {
    expect(titles({}, trip())).toEqual(['New order']);
    expect(titles(trip({ offer: 'accepted' }), trip({ offer: 'cancelled' }))).toEqual(['An order was cancelled']);
    expect(titles(trip(), trip({ offer: 'cancelled' }))).toEqual(['An order was withdrawn']);
  });
});
