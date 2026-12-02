import { supabase } from '@/lib/supabase';
import { FunctionsHttpError } from '@supabase/supabase-js';

// The app's side of payments (docs/payments-plan.md). Every decision about money is made by the
// `payments` Edge Function from the database; the app only asks it to act.

export const STRIPE_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '';

// Google Pay settings for Stripe's test mode.
export const GOOGLE_PAY = {
  testEnv: true,
  merchantName: '@Ease',
  merchantCountryCode: 'CA',
  currencyCode: 'CAD',
} as const;

async function callPayments<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('payments', { body });
  if (error) {
    // The function answers errors as { error: "message" }; show that message.
    if (error instanceof FunctionsHttpError) {
      const details = await error.context.json().catch(() => null) as { error?: string } | null;
      throw new Error(details?.error ?? 'The payment service could not be reached.');
    }
    throw new Error('The payment service could not be reached.');
  }
  return data as T;
}

export type PreparedHold = { paymentIntentId: string; clientSecret: string; amount: number; currency: string };

// Rider: a hold for this request's fare, ready for Google Pay. Nothing is held until they confirm.
export const prepareHold = (requestId: string, rideId: string) =>
  callPayments<PreparedHold>({ action: 'prepare', requestId, rideId });

// Rider: after Google Pay confirmed the hold, send the request with it.
export const sendPaidRequest = (paymentIntentId: string) =>
  callPayments<{ status: 'held'; amount: number }>({ action: 'send', paymentIntentId });

// After any change to a booking: charge or release the holds it affects. Never blocks the user;
// if it fails, the next settle of the same trip catches up, and Stripe drops holds after 7 days.
export function settlePayments(target: { rideId?: string; requestId?: string; offerId?: string }) {
  callPayments({ action: 'settle', ...target })
    .catch((e) => console.warn('Could not settle payments', e instanceof Error ? e.message : e));
}

// "$3.83" from the cents Stripe uses.
export const formatCents = (cents: number) => `$${(cents / 100).toFixed(2)}`;
