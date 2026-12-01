import PressButton from '@/components/PressButton';
import { orderStatus, type ActiveOrder } from '@/lib/deliveryOrders';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

const ICONS = {
  waiting: 'time-outline',
  accepted: 'checkmark',
  on_the_way: 'navigate',
  delivered: 'checkmark-done',
} as const;

// The customer's order at the top of the Delivery page: its stage in a word, then the detail.
// Tapping it opens the order. Drawn like the map's title chips.
export default function OrderChip({ order, onPress }: { order: ActiveOrder; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const status = orderStatus(order);
  // Waiting is still blue; once a driver has the order it is good news, in green.
  const settled = status.stage !== 'waiting';
  const tint = settled ? colors.successTint : colors.selected;
  const ink = settled ? colors.onSuccessTint : colors.onTint;

  return (
    <PressButton
      ghost
      pressScale={0.98}
      style={styles.chip}
      onPress={onPress}
      accessibilityLabel={`Your order: ${status.title}. ${status.detail}`}
    >
      <View style={[styles.bubble, { backgroundColor: tint }]}>
        <Ionicons name={ICONS[status.stage]} size={16} color={ink} />
      </View>
      <Text style={styles.text} numberOfLines={1}>
        <Text style={styles.title}>{status.title}</Text>
        <Text style={styles.detail}> · {status.detail}</Text>
      </Text>
      <Ionicons name='chevron-forward' size={18} color={colors.textSecondary} />
    </PressButton>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      height: 46,
      paddingLeft: 7,
      paddingRight: 14,
      borderRadius: 23,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    bubble: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    text: { flex: 1 },
    title: { fontFamily: fonts.semibold, fontSize: 15, color: c.text },
    detail: { fontFamily: fonts.regular, fontSize: 15, color: c.textSecondary },
  });
