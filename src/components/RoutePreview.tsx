import Icon from '@/components/Icon';
import StopsList from '@/components/StopsList';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { StyleSheet, Text, View } from 'react-native';
import PressButton from '@/components/PressButton';
import InlineNotice from '@/components/InlineNotice';
import type { RidePlan } from '@/lib/rides';
import { formatDivergence } from '@/lib/divergence';

export function PlannedRouteSummary({ plan }: { plan: RidePlan }) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View style={styles.planSummary}>
      <Text style={styles.value}>Planned route</Text>
      <Text style={styles.labelEdit}>{plan.distanceKm.toFixed(1)} km · {Math.round(plan.durationMin)} min</Text>
      <View style={styles.labelRow}>
        <View style={[styles.legendDot, { backgroundColor: colors.brand }]} />
        <Text style={styles.label}>Pickup</Text>
        <View style={[styles.legendDot, { backgroundColor: colors.alert }]} />
        <Text style={styles.label}>Drop-off</Text>
      </View>
    </View>
  );
}

type Props = {
  startText: string;
  endText: string;
  // null = leave now.
  when: Date | null;
  onPickDate: () => void;
  onPickTime: () => void;
  distanceKm: number;
  durationMin: number;
  // Drivers only: how far they will go off their route, and their price. Each is changed in its
  // own popup.
  maxDivergenceKm?: number;
  pricePerKm?: number | null;
  onMaxDivergence?: () => void;
  onPrice?: () => void;
  // "Store" on a delivery trip.
  startLabel?: string;
  submitLabel: string;
  onSubmit: () => void;
  loading: boolean;
  // A problem to show above the button, such as a failed post.
  message?: string;
};

const formatDay = (d: Date) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const formatTime = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// "Your route" sheet: the trip's stops, when it leaves, distance and time, then the main button.
export default function RoutePreview(p: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const when = p.when ?? new Date();

  return (
    <View>
      <View style={styles.top}>
        <View style={styles.stopsCol}>
          <StopsList start={p.startText} end={p.endText} startLabel={p.startLabel} />
        </View>
        {/* Small black tag in the sheet's top-right corner. */}
        <View style={styles.tag}>
          <View style={styles.tagItem}>
            <Text style={styles.tagValue}>{p.distanceKm.toFixed(1)} km</Text>
            <Text style={styles.tagLabel}>Distance</Text>
          </View>
          <View style={styles.tagSep} />
          <View style={styles.tagItem}>
            <Text style={styles.tagValue}>{Math.round(p.durationMin)} min</Text>
            <Text style={styles.tagLabel}>Est. time</Text>
          </View>
        </View>
      </View>

      {/* Date on one side, time on the other; tap either to change it. */}
      <View style={styles.stats}>
        <PressButton ghost style={styles.stat} onPress={p.onPickDate}>
          <Text style={styles.value}>{formatDay(when)}</Text>
          <View style={styles.labelRow}>
            <Icon name='calendar' size={13} color={colors.text} />
            <Text style={styles.labelEdit}>Date</Text>
            <Text style={styles.dot}>·</Text>
            <Text style={styles.edit}>Edit</Text>
          </View>
        </PressButton>
        <View style={styles.sep} />
        <PressButton ghost style={styles.stat} onPress={p.onPickTime}>
          <Text style={styles.value}>{formatTime(when)}</Text>
          <View style={styles.labelRow}>
            <Icon name='clock' size={13} color={colors.text} />
            <Text style={styles.labelEdit}>Time</Text>
            <Text style={styles.dot}>·</Text>
            <Text style={styles.edit}>Edit</Text>
          </View>
        </PressButton>
      </View>

      {p.onMaxDivergence && (
        <View style={styles.stats}>
          <PressButton ghost style={styles.stat} onPress={p.onMaxDivergence}>
            <Text style={styles.value}>{formatDivergence(p.maxDivergenceKm ?? 2)}</Text>
            <View style={styles.labelRow}>
              <Text style={styles.labelEdit}>Max divergence</Text>
              <Text style={styles.dot}>·</Text>
              <Text style={styles.edit}>Edit</Text>
            </View>
          </PressButton>
          <View style={styles.sep} />
          <PressButton ghost style={styles.stat} onPress={p.onPrice}>
            <Text style={styles.value}>
              {p.pricePerKm == null ? 'Set price' : `$${p.pricePerKm.toFixed(2)}`}
            </Text>
            <View style={styles.labelRow}>
              <Text style={styles.labelEdit}>Price per km</Text>
              <Text style={styles.dot}>·</Text>
              <Text style={styles.edit}>Edit</Text>
            </View>
          </PressButton>
        </View>
      )}

      {!!p.message && <InlineNotice message={p.message} style={styles.message} />}

      <PressButton style={styles.submit} onPress={p.onSubmit} disabled={p.loading}>
        <Text style={styles.submitText}>{p.submitLabel}</Text>
      </PressButton>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    planSummary: {
      alignItems: 'center', gap: 5, padding: 12, marginVertical: 8,
      borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.card,
    },
    legendDot: { width: 10, height: 10, borderRadius: 5 },
    top: { flexDirection: 'row', alignItems: 'stretch', gap: 10, marginTop: 6 },
    // Start and end sit in their own light grey cell, like the distance / time tag.
    stopsCol: {
      flex: 1,
      backgroundColor: c.statBg,
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    tag: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.statBg,
      borderRadius: 18,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    tagItem: { alignItems: 'center', paddingVertical: 4, gap: 1 },
    tagValue: { fontFamily: fonts.titleSemibold, fontSize: 14, color: c.onStat },
    tagLabel: { fontFamily: fonts.regular, fontSize: 10, color: c.statLabel },
    tagSep: { alignSelf: 'stretch', height: 1, backgroundColor: c.statLabel, opacity: 0.4 },
    stats: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 18,
      paddingVertical: 10,
      marginTop: 12,
    },
    stat: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2, paddingHorizontal: 8, paddingVertical: 4 },
    sep: { width: 1, height: 28, backgroundColor: c.border },
    value: { fontFamily: fonts.titleSemibold, fontSize: 17, color: c.text, textAlign: 'center' },
    label: { fontFamily: fonts.regular, fontSize: 12, color: c.textSecondary },
    labelEdit: { fontFamily: fonts.regular, fontSize: 12, color: c.text },
    dot: { fontFamily: fonts.regular, fontSize: 12, color: c.text },
    edit: { fontFamily: fonts.semibold, fontSize: 12, color: c.brand },
    labelRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 4 },
    message: { marginTop: 10 },
    submit: {
      height: 54,
      borderRadius: 18,
      backgroundColor: c.brand,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 14,
    },
    submitText: { fontFamily: fonts.semibold, fontSize: 17, color: c.onBrand },
  });
