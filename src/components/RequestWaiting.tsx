import BackButton from '@/components/BackButton';
import ConfirmDialog from '@/components/ConfirmDialog';
import MapTitleChip from '@/components/MapTitleChip';
import PressButton from '@/components/PressButton';
import { driverExtras, formatDriverDeparture, formatDriverFare } from '@/lib/driverExtras';
import type { OfferStatus, Result } from '@/lib/rides';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Props = {
  driver: Result;
  status: OfferStatus | undefined;
  cancelling: boolean;
  // Back to the list of drivers, to ask another one as well.
  onAskAnother: () => void;
  // Back to Home; the request stays open and shows as a banner there.
  onHome: () => void;
  // Once the driver has accepted: open the booked trip's progress screen.
  onViewTrip: () => void;
  // Withdraws the request and closes the search.
  onCancel: () => void;
};

const initialsOf = (name: string) =>
  name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

// Rider: what happens after a request is sent. The driver's route shows on the map above; this
// card says who was asked, what happens next and how to back out.
export default function RequestWaiting({ driver, status, cancelling, onAskAnother, onHome, onViewTrip, onCancel }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const [confirm, setConfirm] = useState(false);
  const x = driverExtras(driver);
  const name = driver.driverName || 'The driver';
  // Declined, or closed because the request went elsewhere.
  const turnedDown = status === 'declined' || status === 'taken' || status === 'cancelled';
  // The driver said yes while this screen was open: it becomes the booked trip, in place.
  const booked = status === 'accepted';

  const steps: { label: string; state: 'done' | 'now' | 'next' | 'failed' }[] = [
    { label: 'Request sent', state: 'done' },
    turnedDown
      ? { label: `${name} can't take you`, state: 'failed' }
      : booked
        ? { label: `${name} accepted your request`, state: 'done' }
        : { label: `${name} is looking at your request`, state: 'now' },
    { label: 'Booked, with your pickup time', state: booked ? 'done' : 'next' },
  ];

  return (
    <>
      <MapTitleChip title={turnedDown ? 'Request declined' : booked ? 'Trip booked' : 'Request sent'} />
      <BackButton onPress={booked ? onHome : onAskAnother} />

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.person}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initialsOf(name)}</Text>
          </View>
          <View style={styles.personText}>
            <Text style={styles.name} numberOfLines={1}>{name}</Text>
            <Text style={styles.sub} numberOfLines={1}>Departs {formatDriverDeparture(driver.departAt)}</Text>
            <Text style={styles.sub} numberOfLines={1}>{x.model}</Text>
          </View>
          <Text style={styles.fare}>{formatDriverFare(driver.fare)}</Text>
        </View>

        <Text style={styles.money}>
          {turnedDown
            ? 'Your hold was released. Nothing was charged.'
            : `${formatDriverFare(driver.fare)} held on your card. You are charged when the trip ends.`}
        </Text>

        <View style={styles.steps}>
          {steps.map((s) => (
            <View key={s.label} style={styles.step}>
              {s.state === 'done' && <Ionicons name='checkmark-circle' size={22} color={colors.success} />}
              {s.state === 'now' && <View style={styles.nowDot} />}
              {s.state === 'failed' && <Ionicons name='close-circle' size={22} color={colors.alertText} />}
              {s.state === 'next' && <Ionicons name='ellipse-outline' size={22} color={colors.textSecondary} />}
              <Text style={[styles.stepText, s.state === 'next' && styles.stepNext]}>{s.label}</Text>
            </View>
          ))}
        </View>

        {booked ? (
          <PressButton key='trip' style={styles.main} onPress={onViewTrip}>
            <Text style={styles.mainText}>View trip</Text>
          </PressButton>
        ) : turnedDown ? (
          // Separate keys, so Android builds a fresh button instead of restyling the outline one.
          <PressButton key='ask' style={styles.main} onPress={onAskAnother}>
            <Text style={styles.mainText}>Ask another driver</Text>
          </PressButton>
        ) : (
          <PressButton key='home' ghost style={styles.outline} onPress={onHome}>
            <Text style={styles.outlineText}>Back to Home</Text>
          </PressButton>
        )}
        {booked ? (
          <View style={styles.links}>
            <Pressable hitSlop={8} onPress={onHome}>
              <Text style={styles.link}>Back to Home</Text>
            </Pressable>
          </View>
        ) : (
        <View style={styles.links}>
          {!turnedDown && (
            <Pressable hitSlop={8} onPress={onAskAnother}>
              <Text style={styles.link}>Ask another driver</Text>
            </Pressable>
          )}
          <Pressable hitSlop={8} onPress={() => setConfirm(true)} disabled={cancelling}>
            <Text style={[styles.link, { color: colors.alertText }]}>
              {cancelling ? 'Cancelling…' : 'Cancel request'}
            </Text>
          </Pressable>
        </View>
        )}
      </View>

      <ConfirmDialog
        visible={confirm}
        title='Cancel this request?'
        message='Your requests to drivers are withdrawn and your search closes.'
        yesLabel='Cancel request'
        noLabel='Keep waiting'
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
    fare: { fontFamily: fonts.titleSemibold, fontSize: 22, color: c.text },
    money: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: c.textSecondary, marginTop: 14, paddingHorizontal: 4 },
    steps: { gap: 14, marginTop: 18, paddingHorizontal: 4 },
    step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    nowDot: {
      width: 14,
      height: 14,
      borderRadius: 7,
      marginHorizontal: 4,
      backgroundColor: c.brand,
    },
    stepText: { fontFamily: fonts.medium, fontSize: 16, color: c.text, flexShrink: 1 },
    stepNext: { color: c.textSecondary },
    main: {
      height: 54,
      borderRadius: 18,
      backgroundColor: c.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 28,
    },
    mainText: { fontFamily: fonts.semibold, fontSize: 17, color: c.onBrand },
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
    links: { flexDirection: 'row', justifyContent: 'center', gap: 40, marginTop: 16 },
    link: { fontFamily: fonts.semibold, fontSize: 15, color: c.brand, textAlign: 'center' },
  });
