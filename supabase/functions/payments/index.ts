// Ease payments (Stripe test mode). One Supabase Edge Function with four actions:
//
//   setup   rider   Start saving a card or Google Pay: returns a SetupIntent for Stripe's sheet.
//   card    rider   After the sheet succeeds, remember the saved card as the rider's default.
//   hold    driver  Right after accepting a rider: hold that booking's fare on the rider's card.
//   settle  either  After a trip finishes or a booking is cancelled: charge or release holds.
//
// Money decisions come from the database, never from the app: the fare is the booking's saved
// fare, and `settle` charges only bookings the database says were completed.
//
// Secrets (set in Supabase, never in the app): STRIPE_SECRET_KEY (sk_test_...).
// Supabase provides SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY itself.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import Stripe from 'npm:stripe@17';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? '', { httpClient: Stripe.createFetchHttpClient() });
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const CURRENCY = 'cad';
// Stripe's smallest charge in CAD.
const MIN_CENTS = 50;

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

async function customerFor(db: SupabaseClient, userId: string, email?: string) {
  const { data } = await db.from('stripe_customers').select('"customerId"').eq('userId', userId).maybeSingle();
  if (data?.customerId) return data.customerId as string;
  const customer = await stripe.customers.create({ email, metadata: { userId } });
  const { error } = await db.from('stripe_customers').insert({ userId, customerId: customer.id });
  if (error) throw error;
  return customer.id;
}

// Rider: a SetupIntent for Stripe's sheet, so the card can be charged later without them there.
async function setup(userId: string, email?: string) {
  const customerId = await customerFor(admin, userId, email);
  const intent = await stripe.setupIntents.create({
    customer: customerId,
    usage: 'off_session',
    automatic_payment_methods: { enabled: true },
    metadata: { userId },
  });
  return { customerId, setupIntentClientSecret: intent.client_secret };
}

// Rider: remember the card they just saved as the one to hold fares on.
async function rememberCard(userId: string) {
  const { data } = await admin.from('stripe_customers').select('"customerId"').eq('userId', userId).maybeSingle();
  if (!data?.customerId) throw new HttpError(400, 'No card was saved.');
  const methods = await stripe.customers.listPaymentMethods(data.customerId, { limit: 1 });
  const method = methods.data[0];
  if (!method) throw new HttpError(400, 'No card was saved.');
  await stripe.customers.update(data.customerId, { invoice_settings: { default_payment_method: method.id } });
  const card = { paymentMethodId: method.id, cardBrand: method.card?.brand ?? null, cardLast4: method.card?.last4 ?? null };
  const { error } = await admin.from('stripe_customers')
    .update({ ...card, updatedAt: new Date().toISOString() }).eq('userId', userId);
  if (error) throw error;
  return card;
}

type OfferRow = {
  id: string;
  status: string;
  fare: number | null;
  noShowAt: string | null;
  paymentIntentId: string | null;
  paymentStatus: string;
  rides: { rideId: string; driverId: string; status: string };
  ride_requests: { passengerId: string };
};
const offerFields = `id, status, fare, "noShowAt", "paymentIntentId", "paymentStatus",
  rides!inner ( "rideId", "driverId", status ), ride_requests!inner ( "passengerId" )`;

async function setPayment(offerId: string, fields: Record<string, unknown>) {
  const { error } = await admin.from('ride_offers')
    .update({ ...fields, paymentUpdatedAt: new Date().toISOString() }).eq('id', offerId);
  if (error) throw error;
}

// Driver: hold the fare of a booking they just accepted.
async function hold(userId: string, offerId: string) {
  const { data, error } = await admin.from('ride_offers').select(offerFields).eq('id', offerId).maybeSingle();
  if (error) throw error;
  const offer = data as unknown as OfferRow | null;
  if (!offer || offer.rides.driverId !== userId) throw new HttpError(403, 'This booking is not on your trip.');
  if (offer.status !== 'accepted') throw new HttpError(409, 'Only an accepted booking can be paid for.');
  if (offer.paymentStatus === 'held' || offer.paymentStatus === 'paid') return { status: offer.paymentStatus };

  const { data: rider } = await admin.from('stripe_customers')
    .select('"customerId", "paymentMethodId"').eq('userId', offer.ride_requests.passengerId).maybeSingle();
  if (!rider?.paymentMethodId) {
    await setPayment(offerId, { paymentStatus: 'failed', paymentError: 'The rider has no saved card.' });
    return { status: 'failed', error: 'The rider has no saved card.' };
  }
  const cents = Math.round(Number(offer.fare ?? 0) * 100);
  if (cents < MIN_CENTS) {
    await setPayment(offerId, { paymentStatus: 'failed', paymentError: 'The fare is below the $0.50 card minimum.' });
    return { status: 'failed', error: 'The fare is below the $0.50 card minimum.' };
  }

  try {
    const intent = await stripe.paymentIntents.create({
      amount: cents,
      currency: CURRENCY,
      customer: rider.customerId,
      payment_method: rider.paymentMethodId,
      off_session: true,
      confirm: true,
      // Hold now; charge when the trip finishes.
      capture_method: 'manual',
      metadata: { offerId, rideId: offer.rides.rideId },
    }, { idempotencyKey: `hold-${offerId}` });
    const status = intent.status === 'requires_capture' ? 'held' : 'failed';
    await setPayment(offerId, {
      paymentIntentId: intent.id,
      paymentStatus: status,
      paymentError: status === 'failed' ? `Card hold ended as ${intent.status}.` : null,
    });
    return { status };
  } catch (e) {
    const message = e instanceof Stripe.errors.StripeError ? e.message : 'The card could not be held.';
    await setPayment(offerId, { paymentStatus: 'failed', paymentError: message });
    return { status: 'failed', error: message };
  }
}

// Charge or release every hold on a trip (or one booking), going by what the database says.
async function settle(userId: string, target: { rideId?: string; offerId?: string }) {
  let query = admin.from('ride_offers').select(offerFields).eq('paymentStatus', 'held');
  if (target.offerId) query = query.eq('id', target.offerId);
  else if (target.rideId) query = query.eq('rideId', target.rideId);
  else throw new HttpError(400, 'Say which trip or booking to settle.');
  const { data, error } = await query;
  if (error) throw error;
  const offers = (data ?? []) as unknown as OfferRow[];
  if (offers.some((o) => o.rides.driverId !== userId && o.ride_requests.passengerId !== userId)) {
    throw new HttpError(403, 'This is not your trip.');
  }

  const results: Record<string, string> = {};
  for (const offer of offers) {
    if (!offer.paymentIntentId) continue;
    const booked = offer.status === 'accepted' && !offer.noShowAt;
    const tripOver = offer.rides.status === 'completed' || offer.rides.status === 'cancelled';
    if (booked && !tripOver) {
      results[offer.id] = 'held';
      continue;
    }
    if (booked && offer.rides.status === 'completed') {
      await stripe.paymentIntents.capture(offer.paymentIntentId, {}, { idempotencyKey: `capture-${offer.id}` });
      await setPayment(offer.id, { paymentStatus: 'paid', paymentError: null });
      results[offer.id] = 'paid';
    } else {
      await stripe.paymentIntents.cancel(offer.paymentIntentId, {}, { idempotencyKey: `release-${offer.id}` });
      await setPayment(offer.id, { paymentStatus: 'released', paymentError: null });
      results[offer.id] = 'released';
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
      case 'setup':
        return json(await setup(user.id, user.email));
      case 'card':
        return json(await rememberCard(user.id));
      case 'hold':
        return json(await hold(user.id, String(body.offerId ?? '')));
      case 'settle':
        return json(await settle(user.id, { rideId: body.rideId, offerId: body.offerId }));
      default:
        return json({ error: 'Unknown action.' }, 400);
    }
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Payment service error.' }, 500);
  }
});
