import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Props = {
  driverName: string;
  // How many drivers the rider is waiting on.
  count: number;
  destination: string;
  departAt: string | null;
  onView: () => void;
};

// Rider on Home: a request is still waiting on a driver. Sits beside the menu button; tapping it
// opens the waiting screen.
export default function WaitingBanner({ driverName, count, destination, departAt, onView }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const others = count - 1;
  const when = departAt
    ? new Date(departAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;

  return (
    <Pressable
      accessibilityRole='button'
      accessibilityLabel={`Waiting for ${driverName} to answer. View request`}
      onPress={onView}
      style={[styles.banner, { top: insets.top + 8 }]}
    >
      <View style={styles.dot} />
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          Waiting for {driverName || 'a driver'}{others > 0 ? ` and ${others} more` : ''}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {destination}{when ? ` · ${when}` : ''}
        </Text>
      </View>
      <Text style={styles.view}>View</Text>
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    banner: {
      position: 'absolute',
      zIndex: 1,
      // Right of the 46 pt menu button at left 20, with a 12 pt gap.
      left: 78,
      right: 20,
      minHeight: 46,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 23,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.brand },
    text: { flex: 1 },
    title: { fontFamily: fonts.semibold, fontSize: 14, color: c.text },
    sub: { fontFamily: fonts.regular, fontSize: 12, color: c.textSecondary },
    view: { fontFamily: fonts.semibold, fontSize: 14, color: c.brand },
  });
