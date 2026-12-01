import { useNotify } from '@/lib/notify';
import { GOOGLE_PAY, prepareHold, sendPaidRequest, STRIPE_PUBLISHABLE_KEY } from '@/lib/payments';
import { usePlatformPay } from '@stripe/stripe-react-native';

// Hold the fare with Google Pay, then send the request (a ride request or a delivery order) with
// the hold attached. Returns the cents held, or null when nothing was sent: the rider closed
// Google Pay, or it is not set up (a notice says which). Other failures are thrown.
export function useHoldAndSend() {
  const notify = useNotify();
  const { isPlatformPaySupported, confirmPlatformPayPayment } = usePlatformPay();

  return async function holdAndSend(requestId: string, rideId: string): Promise<number | null> {
    // Without a publishable key Stripe is never set up, and opening Google Pay would crash the app.
    if (!STRIPE_PUBLISHABLE_KEY) {
      notify({ kind: 'alert', title: 'Payments are not set up', subtitle: 'The app has no Stripe key. Nothing was held.' });
      return null;
    }
    if (!(await isPlatformPaySupported({ googlePay: { testEnv: GOOGLE_PAY.testEnv } }))) {
      notify({ kind: 'alert', title: 'Google Pay is not set up', subtitle: 'Add a card to Google Wallet on this phone to send a request.' });
      return null;
    }
    const hold = await prepareHold(requestId, rideId);
    const { error } = await confirmPlatformPayPayment(hold.clientSecret, { googlePay: GOOGLE_PAY });
    if (error) {
      console.warn('Google Pay did not confirm the hold', error.code, error.message);
      // Closing Google Pay sends nothing and holds nothing.
      if (error.code !== 'Canceled') {
        notify({ kind: 'alert', title: 'Payment not confirmed', subtitle: `${error.message} Nothing was charged.` });
      }
      return null;
    }
    await sendPaidRequest(hold.paymentIntentId);
    return hold.amount;
  };
}
