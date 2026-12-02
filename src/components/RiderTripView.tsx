import BackButton from '@/components/BackButton';
import ConfirmDialog from '@/components/ConfirmDialog';
import InlineNotice from '@/components/InlineNotice';
import MapTitleChip from '@/components/MapTitleChip';
import PressButton from '@/components/PressButton';
import { formatDriverDeparture } from '@/lib/driverExtras';
import { pickupStopNumber, riderStage, type RiderTrip, type RiderTripEnd } from '@/lib/riderTrip';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Props = {
  trip: RiderTrip;
  cancelling: boolean;
  onClose: () => void;
  // Cancels the booking. Free before the trip starts; the full fare is charged after.
  onCancel: () => void;
};

const initialsOf = (name: string) =>
  name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

type StepState = 'done' | 'now' | 'next';

// Why a booking that did not reach its drop-off is over.
const CLOSED: Record<Exclude<RiderTripEnd, 'finished'>, string> = {
  no_show: 'You were marked as a no show, so this booking was cancelled.',
  driver_cancelled: 'Your driver cancelled this trip.',
  cancelled: 'This booking was cancelled. It is in Scheduled Trips, under History.',
};

// Rider: how their booked trip is going, over the map with the driver's route. Opened from the
// trip card on Home; it updates by itself as the driver starts the trip and marks the pickup.
export default function RiderTripView({ trip, cancelling, onClose, onCancel }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const stage = riderStage(trip);
  const stop = pickupStopNumber(trip.stops, trip.requestId);
  const pickedUp = stage === 'in_car' || stage === 'dropped_off';
  const started = stage !== 'booked';
  const ended = trip.ended ?? null;
  const [confirm, setConfirm] = useState(false);

  const steps: { label: string; state: StepState }[] = [
    { label: `Booked with ${trip.driverName}`, state: 'done' },
    {
      label: stage === 'booked' && trip.rideStatus === 'scheduled'
        ? `${trip.driverName} has not started the trip yet`
        : `${trip.driverName} is on the way to you`,
      state: pickedUp ? 'done' : 'now',
    },
    { label: 'Picked up', state: pickedUp ? 'done' : 'next' },
    {
      label: `Dropped off at ${trip.destination}`,
      state: stage === 'dropped_off' ? 'done' : stage === 'in_car' ? 'now' : 'next',
    },
  ];

  const title = ended === 'no_show'
    ? 'No show'
    : ended && ended !== 'finished'
      ? 'Trip cancelled'
      : ended === 'finished' && trip.rideStatus === 'completed'
        ? 'Trip finished'
        : {
            booked: 'Trip booked',
            driver_on_way: 'Driver on the way',
            in_car: 'On your way',
            dropped_off: 'Dropped off',
          }[stage];
  // What the card says about the fare, which depends on how far the trip got.
  const money = ended === 'finished' && trip.rideStatus === 'completed'
    ? 'Your card was charged. The trip is in Scheduled Trips, under History.'
    : stage === 'dropped_off'
      ? 'You are charged when the driver finishes the trip.'
      : ended
        ? null
        : 'Your fare is held on your card. You are charged when the trip ends.';

  return (
    <>
      <MapTitleChip title={title} />
      <BackButton onPress={onClose} />

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.person}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initialsOf(trip.driverName)}</Text>
          </View>
          <View style={styles.personText}>
            <Text style={styles.name} numberOfLines={1}>{trip.driverName}</Text>
            {!!trip.departAt && (
              <Text style={styles.sub} numberOfLines={1}>Departs {formatDriverDeparture(trip.departAt)}</Text>
            )}
            {!!stop && !ended && (stage === 'booked' || stage === 'driver_on_way') && (
              <Text style={styles.sub} numberOfLines={1}>Your pickup is stop {stop.number} of {stop.of}</Text>
            )}
          </View>
        </View>

        {!!ended && ended !== 'finished' && <InlineNotice style={styles.notice} message={CLOSED[ended]} />}
        {!!money && <Text style={styles.money}>{money}</Text>}

        <View style={styles.steps}>
          {steps.map((s) => (
            <View key={s.label} style={styles.step}>
              {s.state === 'done' && <Ionicons name='checkmark-circle' size={22} color={colors.success} />}
              {s.state === 'now' && <View style={styles.nowDot} />}
              {s.state === 'next' && <Ionicons name='ellipse-outline' size={22} color={colors.textSecondary} />}
              <Text style={[styles.stepText, s.state === 'next' && styles.stepNext]} numberOfLines={2}>
                {s.label}
              </Text>
            </View>
          ))}
        </View>

        <PressButton ghost style={styles.outline} onPress={onClose}>
          <Text style={styles.outlineText}>Back to Home</Text>
        </PressButton>
        {stage !== 'dropped_off' && !ended && (
          <Pressable hitSlop={8} onPress={() => setConfirm(true)} disabled={cancelling} style={styles.cancel}>
            <Text style={styles.cancelText}>{cancelling ? 'Cancelling…' : 'Cancel trip'}</Text>
          </Pressable>
        )}
      </View>

      <ConfirmDialog
        visible={confirm}
        title='Cancel this trip?'
        message={started
          ? 'Your driver has started the trip, so you will still be charged the full fare.'
          : 'Your hold is released and nothing is charged.'}
        yesLabel='Cancel trip'
        noLabel='Keep trip'
        busy={cancelling}
        onYes={() => {
          setConfirm(false);
          onCancel();
        }}
        onNo={() => setConfirm(false)}
      />
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    sheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: c.surface,
      borderTopLeftRadius: 30,
      borderTopRightRadius: 30,
      borderWidth: 1,
      borderColor: c.border,
      paddingTop: 22,
      paddingHorizontal: 20,
    },
    person: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      backgroundColor: c.card,
      borderRadius: 22,
      padding: 14,
    },
    avatar: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: c.avatars[0].bg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { fontFamily: fonts.titleSemibold, fontSize: 18, color: c.avatars[0].fg },
    personText: { flex: 1, gap: 2 },
    name: { fontFamily: fonts.semibold, fontSize: 18, color: c.text },
    sub: { fontFamily: fonts.regular, fontSize: 14, color: c.textSecondary },
    notice: { marginTop: 14 },
    money: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.textSecondary, marginTop: 14, paddingHorizontal: 4 },
    steps: { gap: 14, marginTop: 18, paddingHorizontal: 4 },
    step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    nowDot: { width: 14, height: 14, borderRadius: 7, marginHorizontal: 4, backgroundColor: c.brand },
    stepText: { fontFamily: fonts.medium, fontSize: 16, color: c.text, flexShrink: 1 },
    stepNext: { color: c.textSecondary },
    outline: {
      height: 54,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.handle,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 28,
    },
    outlineText: { fontFamily: fonts.semibold, fontSize: 17, color: c.text },
    cancel: { alignSelf: 'center', marginTop: 16 },
    cancelText: { fontFamily: fonts.semibold, fontSize: 15, color: c.alertText },
  });
