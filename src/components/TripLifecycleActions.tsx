import ConfirmDialog from '@/components/ConfirmDialog';
import PressButton from '@/components/PressButton';
import { useAuth } from '@/lib/auth';
import { buildGoogleMapsLegs } from '@/lib/googleMapsRoute';
import { useNotify } from '@/lib/notify';
import { errText } from '@/lib/places';
import { finishTrip, loadDriverTrip, startTrip, type RideStatus } from '@/lib/rides';
import { bookedStops, loadStopProgress, type StopProgress } from '@/lib/stopProgress';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import * as Linking from 'expo-linking';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

type Props = {
  rideId: string;
  status: RideStatus;
  disabled?: boolean;
  // When the ride leaves. Start trip stays off until then. The check is in the app only: the
  // database does not refuse an early start.
  departAt?: Date | string | null;
  // Taller buttons, to match the ones beside them in the Home trip sheet.
  large?: boolean;
  // Under way, show only a quiet Resume: the Home sheet puts Finish trip elsewhere.
  resumeOnly?: boolean;
  onChanged: (status: 'in_progress' | 'completed') => void;
};

// Directions through the stops still to do. Google Maps takes a few stops at a time, so this is
// the next stretch; marking stops done moves it along.
async function loadDirections(rideId: string, driverId: string, resuming: boolean) {
  const trip = await loadDriverTrip(rideId, driverId);
  if (trip?.status !== 'in_progress') throw new Error('This trip is no longer in progress.');
  const remaining = bookedStops(trip.plan?.stops ?? [], await loadStopProgress(rideId))
    .filter((s) => !s.done)
    .map((s) => s.stop);
  return buildGoogleMapsLegs(trip.start, trip.destination, remaining, resuming)[0];
}

// What finishing now would do to the passengers not marked yet. `null` when the marks could not
// be read, so the driver is warned rather than told everyone is done.
export function finishWarning(progress: StopProgress[] | null) {
  if (!progress) {
    return 'Could not check who is dropped off. Anyone not marked counts as completed.';
  }
  const waiting = progress.filter((p) => !p.pickedUpAt).length;
  const inCar = progress.filter((p) => p.pickedUpAt && !p.droppedOffAt).length;
  const people = (n: number) => (n === 1 ? '1 passenger' : `${n} passengers`);
  const parts = [
    waiting ? `${people(waiting)} ${waiting === 1 ? 'has' : 'have'} not been picked up` : '',
    inCar ? `${people(inCar)} ${inCar === 1 ? 'is' : 'are'} still in your car` : '',
  ].filter(Boolean);
  if (!parts.length) return 'Everyone is dropped off. The trip will move to History.';
  return `${parts.join(' and ')}. Finishing counts them as completed.`;
}

// Finishing a trip under way: asks first, saying who is not marked as dropped off, then finishes
// it. Returns the function that asks and the dialog to render. `disabled` covers anything that
// must settle first, such as a stop being marked.
export function useFinishTrip(
  rideId: string,
  status: RideStatus,
  disabled: boolean | undefined,
  onFinished: () => void,
): { finishing: boolean; askFinish: () => void; finishDialog: ReactNode } {
  const { session } = useAuth();
  const userId = session?.user.id;
  const notify = useNotify();
  const [finishing, setFinishing] = useState(false);
  // The question on screen, once the marks are read.
  const [warning, setWarning] = useState<string | null>(null);
  // Reading the marks: a second tap meanwhile does nothing.
  const checking = useRef(false);

  async function finish() {
    if (!userId || status !== 'in_progress' || finishing) return;
    setFinishing(true);
    try {
      await finishTrip(rideId);
      setWarning(null);
      onFinished();
      notify({ kind: 'success', title: 'Trip finished' });
    } catch (error) {
      setWarning(null);
      notify({ kind: 'alert', title: 'Could not finish trip', subtitle: errText(error) });
    } finally {
      setFinishing(false);
    }
  }

  async function askFinish() {
    if (finishing || disabled || checking.current || status !== 'in_progress') return;
    checking.current = true;
    try {
      setWarning(finishWarning(await loadStopProgress(rideId).catch(() => null)));
    } finally {
      checking.current = false;
    }
  }

  const finishDialog = (
    <ConfirmDialog
      visible={warning !== null}
      title='Finish this trip?'
      message={warning ?? ''}
      yesLabel='Finish trip'
      noLabel='Keep driving'
      tone='success'
      // Stays open while finishing, so Yes cannot be sent twice and a failure keeps its context.
      busy={finishing}
      onYes={() => void finish()}
      onNo={() => setWarning(null)}
    />
  );

  return { finishing, askFinish: () => void askFinish(), finishDialog };
}

export default function TripLifecycleActions({ rideId, status, disabled, departAt, large, resumeOnly, onChanged }: Props) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const { colors } = useTheme();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const { finishing, askFinish, finishDialog } = useFinishTrip(rideId, status, disabled, () => onChanged('completed'));
  // The clock, so Start trip unlocks by itself when the time comes.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (status !== 'scheduled') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status]);
  const startsAt = departAt ? new Date(departAt) : null;
  // To the minute: a 3:00 ride can be started from 3:00 on.
  const early = !!startsAt && now < Math.floor(startsAt.getTime() / 60000) * 60000;

  async function openDirections(action: 'start' | 'resume') {
    if (!userId || busy || disabled) return;
    setBusy(true);
    let started = status === 'in_progress';
    try {
      if (action === 'start') {
        await startTrip(userId, rideId);
        started = true;
        onChanged('in_progress');
      }
      await Linking.openURL(await loadDirections(rideId, userId, action === 'resume'));
    } catch (error) {
      notify({
        kind: 'alert',
        title: started ? 'Could not open Google Maps' : 'Could not start trip',
        subtitle: started ? `${errText(error)} Tap Resume to try again.` : errText(error),
      });
    } finally {
      setBusy(false);
    }
  }

  const unavailable = busy || finishing || disabled || !userId;
  const button = [styles.button, large && styles.largeButton];
  if (status === 'scheduled') {
    return (
      <View style={styles.actions}>
        <PressButton
          disabled={unavailable || early}
          style={[button, { backgroundColor: early ? colors.pill : colors.success }]}
          onPress={() => void openDirections('start')}
        >
          <Text style={[styles.label, { color: early ? colors.textSecondary : colors.onSuccess }]}>
            {busy ? 'Starting…' : 'Start trip'}
          </Text>
        </PressButton>
        {early && startsAt && (
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            Available {startsAt.toLocaleString([], {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
            })}
          </Text>
        )}
      </View>
    );
  }
  if (status !== 'in_progress') return null;

  // Resume reopens directions; the stop buttons stay the main action on the sheet.
  if (resumeOnly) {
    return (
      <PressButton
        ghost
        disabled={unavailable}
        style={[button, styles.outline, { borderColor: colors.handle }]}
        onPress={() => void openDirections('resume')}
      >
        <Text style={[styles.label, { color: colors.text }]}>{busy ? 'Opening…' : 'Resume'}</Text>
      </PressButton>
    );
  }

  return (
    <View style={styles.actions}>
      <View style={styles.row}>
        <PressButton
          disabled={unavailable}
          style={[button, { backgroundColor: colors.brand }]}
          onPress={() => void openDirections('resume')}
        >
          <Text style={[styles.label, { color: colors.onBrand }]}>Resume</Text>
        </PressButton>
        <PressButton
          disabled={unavailable}
          style={[button, { backgroundColor: colors.success }]}
          onPress={askFinish}
        >
          <Text style={[styles.label, { color: colors.onSuccess }]}>Finish trip</Text>
        </PressButton>
      </View>
      {finishDialog}
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexGrow: 1, gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  button: { flexGrow: 1, borderRadius: 22, minHeight: 44, paddingHorizontal: 12, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  largeButton: { minHeight: 54, borderRadius: 18 },
  outline: { borderWidth: 1 },
  label: { fontFamily: fonts.semibold, fontSize: 15 },
  hint: { fontFamily: fonts.regular, fontSize: 12, textAlign: 'center' },
});
