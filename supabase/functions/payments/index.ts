// Ease payments (Stripe test mode, Google Pay). One Supabase Edge Function with three actions:
//
//   prepare  rider  Before sending a request: a card hold for that request's fare, for Google Pay.
//   send     rider  After Google Pay confirms the hold: send the request with its hold attached.
//   settle   any person on the trip  After a decline, accept, cancel, no-show or finish: charge or
//                   release each hold, by the rules below.
//
// Nothing is saved: Google Pay confirms one hold for one request, and no card or customer is kept.
// Money decisions come from the database, never from the app: the amount is the database's quote
// for the request, and `settle` reads what happened to each booking.
//
// Charged:  the trip finished; the rider was a no-show; the rider cancelled after the start.
// Released: declined; another driver accepted first; withdrawn or cancelled before the start;
//           the search expired; the driver cancelled (before or after the start).
//
// Secret (set in Supabase, never in the app): STRIPE_SECRET_KEY (sk_test_...).
// Supabase provides SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY itself.
import { createClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@17';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? '', { httpClient: Stripe.createFetchHttpClient() });
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CURRENCY = 'cad';
// Stripe's smallest charge in CAD.
const MIN_CENTS = 50;
const SEARCH_GRACE_MS = 60 * 60 * 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function signedInUser(req: Request) {
  const token = req.headers.get('Authorization')?.replace('Bearer ', '');
  if (!token) throw new HttpError(401, 'Sign in again.');
  const anon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!);
  const { data, error } = await anon.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Sign in again.');
  return data.user;
}

// The database's message, such as "You can request trips leaving within the next 7 days."
const dbMessage = (e: { message?: string } | null) => e?.message ?? 'The request could not be sent.';

// Rider: a hold for this request's fare, ready for Google Pay. Nothing is held until they confirm.
async function prepare(riderId: string, requestId: string, rideId: string) {
  const { data: quote, error } = await admin.rpc('request_quote', { request_id: requestId, ride_id: rideId, rider: riderId });
  if (error) throw new HttpError(409, dbMessage(error));
  const cents = Math.round(Number(quote) * 100);
  if (!Number.isFinite(cents) || cents < MIN_CENTS) {
    throw new HttpError(409, 'This fare is below the $0.50 card minimum.');
  }
  const intent = await stripe.paymentIntents.create({
    amount: cents,
    currency: CURRENCY,
    payment_method_types: ['card'],
    // Hold now; charge only when the trip ends.
    capture_method: 'manual',
    metadata: { requestId, rideId, riderId },
    description: 'Ease trip fare (held until the trip ends)',
  });
  return { paymentIntentId: intent.id, clientSecret: intent.client_secret, amount: cents, currency: CURRENCY };
}

// Rider: Google Pay confirmed the hold; send the request with it. If sending fails, release it.
async function send(riderId: string, paymentIntentId: string) {
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (intent.metadata.riderId !== riderId) throw new HttpError(403, 'This payment is not yours.');
  if (intent.status !== 'requires_capture') {
    throw new HttpError(409, 'The payment was not confirmed. Nothing was charged.');
  }
  const { requestId, rideId } = intent.metadata;
  const { data: quote, error } = await admin.rpc('send_offer_paid', {
    request_id: requestId, ride_id: rideId, rider: riderId, payment_intent: intent.id,
  });
  if (error || Math.round(Number(quote) * 100) !== intent.amount) {
    await stripe.paymentIntents.cancel(intent.id).catch(() => undefined);
    throw new HttpError(409, error ? dbMessage(error) : 'The fare changed. Nothing was charged; try again.');
  }
  return { status: 'held', amount: intent.amount };
}

type OfferRow = {
  id: string;
  status: string;
  noShowAt: string | null;
  riderCancelledAt: string | null;
  paymentIntentId: string | null;
  rides: { rideId: string; driverId: string; status: string };
  ride_requests: { passengerId: string; status: string | null; departAt: string | null };
};
const offerFields = `id, status, "noShowAt", "riderCancelledAt", "paymentIntentId",
  rides!inner ( "rideId", "driverId", status ),
  ride_requests!inner ( "passengerId", status, "departAt" )`;

// What should happen to one held booking now: keep holding, charge, or release.
function decide(o: OfferRow, now = Date.now()): 'keep' | 'charge' | 'release' {
  if (o.noShowAt || o.riderCancelledAt) return 'charge';
  const ride = o.rides.status;
  if (o.status === 'accepted') {
    if (ride === 'completed') return 'charge';
    if (ride === 'scheduled' || ride === 'in_progress') return 'keep';
    return 'release';
  }
  if (o.status === 'pending') {
    const expired = !!o.ride_requests.departAt && Date.parse(o.ride_requests.departAt) < now - SEARCH_GRACE_MS;
    const open = o.ride_requests.status === 'open' || o.ride_requests.status === 'pending';
    return ride === 'scheduled' && open && !expired ? 'keep' : 'release';
  }
  // Declined, taken by another driver, cancelled by the rider before the start, or by the driver.
  return 'release';
}

async function setPayment(offerId: string, paymentStatus: string, paymentError: string | null = null) {
  const { error } = await admin.from('ride_offers')
    .update({ paymentStatus, paymentError, paymentUpdatedAt: new Date().toISOString() }).eq('id', offerId);
  if (error) throw error;
}

// Charge or release every hold on a trip, a search, or one booking.
async function settle(userId: string, target: { rideId?: string; requestId?: string; offerId?: string }) {
  let query = admin.from('ride_offers').select(offerFields).eq('paymentStatus', 'held');
  if (target.offerId) query = query.eq('id', target.offerId);
  else if (target.requestId) query = query.eq('requestId', target.requestId);
  else if (target.rideId) query = query.eq('rideId', target.rideId);
  else throw new HttpError(400, 'Say which trip, search or booking to settle.');
  const { data, error } = await query;
  if (error) throw error;
  const offers = (data ?? []) as unknown as OfferRow[];

  // Anyone on the trip or search may ask; the rules decide, not the caller.
  const involved = offers.some((o) => o.rides.driverId === userId || o.ride_requests.passengerId === userId);
  if (offers.length && !involved) throw new HttpError(403, 'This is not your trip.');

  const results: Record<string, string> = {};
  for (const offer of offers) {
    if (!offer.paymentIntentId) continue;
    const action = decide(offer);
    try {
      if (action === 'charge') {
        await stripe.paymentIntents.capture(offer.paymentIntentId, {}, { idempotencyKey: `capture-${offer.id}` });
        await setPayment(offer.id, 'paid');
      } else if (action === 'release') {
        await stripe.paymentIntents.cancel(offer.paymentIntentId, {}, { idempotencyKey: `release-${offer.id}` });
        await setPayment(offer.id, 'released');
      }
      results[offer.id] = action;
    } catch (e) {
      // An expired hold (after 7 days) can no longer be charged or released.
      const message = e instanceof Stripe.errors.StripeError ? e.message : 'Payment could not be settled.';
      await setPayment(offer.id, 'failed', message);
      results[offer.id] = 'failed';
    }
  }
  return { results };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    const user = await signedInUser(req);
    const body = await req.json().catch(() => ({}));
    switch (body.action) {
      case 'prepare':
        return json(await prepare(user.id, String(body.requestId ?? ''), String(body.rideId ?? '')));
      case 'send':
        return json(await send(user.id, String(body.paymentIntentId ?? '')));
      case 'settle':
        return json(await settle(user.id, { rideId: body.rideId, requestId: body.requestId, offerId: body.offerId }));
      default:
        return json({ error: 'Unknown action.' }, 400);
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Payment service error.' }, 500);
  }
});
