import ConfirmDialog from '@/components/ConfirmDialog';
import InlineNotice from '@/components/InlineNotice';
import { money, type Item } from '@/lib/delivery';
import { orderBreakdown, orderStage, type ActiveOrder, type OrderEnd, type OrderStage } from '@/lib/deliveryOrders';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Props = {
  order: ActiveOrder;
  // The store's items, to name the ones in the order.
  items: Item[];
  cancelling: boolean;
  onCancel: () => void;
};

type StepState = 'done' | 'now' | 'next';
const ORDER: OrderStage[] = ['waiting', 'accepted', 'on_the_way', 'delivered'];

// Why an order that did not reach the customer is closed.
const CLOSED: Record<Exclude<OrderEnd, 'completed'>, string> = {
  driver_cancelled: 'Your driver cancelled this order. Your hold was released.',
  declined: 'Your driver could not take this order. Your hold was released. Nothing was charged.',
  closed: 'This order is closed. It is in Scheduled Trips, under History.',
};

const dayTime = (iso: string) =>
  new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// "Your order": how it is going, what is in it, the total, and Cancel order.
export default function OrderView({ order, items, cancelling, onCancel }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);
  const [confirm, setConfirm] = useState(false);
  const stage = orderStage(order);
  const at = ORDER.indexOf(stage);
  const started = order.rideStatus === 'in_progress';
  const ended = order.ended ?? null;
  const state = (s: OrderStage): StepState => {
    const i = ORDER.indexOf(s);
    return i < at || stage === 'delivered' ? 'done' : i === at ? 'now' : 'next';
  };

  const steps: { label: string; state: StepState }[] = [
    { label: stage === 'waiting' ? `Waiting on ${order.driverName}` : `Accepted by ${order.driverName}`, state: stage === 'waiting' ? 'now' : 'done' },
    {
      label: order.departAt ? `Leaves the store ${dayTime(order.departAt)}` : 'Leaves the store',
      state: state('accepted'),
    },
    { label: 'On the way to you', state: state('on_the_way') },
    { label: `Delivered${order.dropoffText ? ` to ${order.dropoffText}` : ''}`, state: state('delivered') },
  ];

  const { lines, feeCents } = orderBreakdown(order, items);

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 72, paddingBottom: insets.bottom + 32, paddingHorizontal: 20, gap: 14 }}
      >
        <Text style={styles.title}>Your order</Text>
        {!!ended && ended !== 'completed' && <InlineNotice message={CLOSED[ended]} />}

        <View style={styles.steps}>
          {steps.map((s) => (
            <View key={s.label} style={styles.step}>
              {s.state === 'done' && <Ionicons name='checkmark-circle' size={22} color={colors.success} />}
              {s.state === 'now' && <View style={styles.nowDot} />}
              {s.state === 'next' && <Ionicons name='ellipse-outline' size={22} color={colors.textSecondary} />}
              <Text style={[styles.stepText, s.state === 'next' && styles.stepNext]} numberOfLines={2}>{s.label}</Text>
            </View>
          ))}
        </View>

        {lines.map(({ line, item }) => (
          <View key={line.id} style={styles.line}>
            <View style={styles.lineText}>
              <Text style={styles.name} numberOfLines={1}>{item?.name ?? 'Item'}</Text>
              <Text style={styles.qty}>Qty {line.qty}</Text>
            </View>
            {item && <Text style={styles.price}>{money((Math.round(item.price * 100) * line.qty) / 100)}</Text>}
          </View>
        ))}
        {feeCents !== null && (
          <View style={styles.row}>
            <Text style={styles.rowText}>Delivery fee</Text>
            <Text style={styles.rowText}>{money(feeCents / 100)}</Text>
          </View>
        )}
        <View style={styles.row}>
          <Text style={styles.total}>Total</Text>
          <Text style={styles.total}>{order.total === null ? '' : money(order.total)}</Text>
        </View>
        {ended !== 'completed' && !!ended ? null : (
          <Text style={styles.hint}>
            {ended === 'completed'
              ? 'Your card was charged. The order is in Scheduled Trips, under History.'
              : stage === 'delivered'
                ? 'Your card is charged when the driver finishes the trip.'
                : 'Held on your card. You are charged once it is delivered.'}
          </Text>
        )}

        {stage !== 'delivered' && !ended && (
          <Pressable hitSlop={8} onPress={() => setConfirm(true)} disabled={cancelling} style={styles.cancel}>
            <Text style={styles.cancelText}>{cancelling ? 'Cancelling…' : 'Cancel order'}</Text>
          </Pressable>
        )}
      </ScrollView>

      <ConfirmDialog
        visible={confirm}
        title='Cancel this order?'
        message={started
          ? 'Your driver has already bought your items, so you will still be charged the full total.'
          : 'Your hold is released and nothing is charged.'}
        yesLabel='Cancel order'
        noLabel='Keep order'
        busy={cancelling}
        onYes={() => {
          setConfirm(false);
          onCancel();
        }}
        onNo={() => setConfirm(false)}
      />
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    screen: { flex: 1 },
    // The same title as the cart.
    title: { fontFamily: fonts.titleSemibold, fontSize: 21, color: c.text, textAlign: 'center', marginBottom: 6 },
    steps: {
      gap: 14,
      backgroundColor: c.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      padding: 18,
      marginBottom: 6,
    },
    step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    nowDot: { width: 14, height: 14, borderRadius: 7, marginHorizontal: 4, backgroundColor: c.brand },
    stepText: { fontFamily: fonts.medium, fontSize: 16, color: c.text, flexShrink: 1 },
    stepNext: { color: c.textSecondary },
    line: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: c.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      paddingHorizontal: 18,
      paddingVertical: 14,
    },
    lineText: { flex: 1, gap: 2 },
    name: { fontFamily: fonts.semibold, fontSize: 16, color: c.text },
    qty: { fontFamily: fonts.regular, fontSize: 13, color: c.textSecondary },
    price: { fontFamily: fonts.titleSemibold, fontSize: 17, color: c.text },
    row: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
    rowText: { fontFamily: fonts.regular, fontSize: 15, color: c.textSecondary },
    total: { fontFamily: fonts.titleSemibold, fontSize: 18, color: c.text },
    hint: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.textSecondary, textAlign: 'center' },
    cancel: { alignSelf: 'center', marginTop: 8 },
    cancelText: { fontFamily: fonts.semibold, fontSize: 15, color: c.alertText },
  });
