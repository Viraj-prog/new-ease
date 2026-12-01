import InlineNotice from '@/components/InlineNotice';
import MenuButton from '@/components/MenuButton';
import { useAuth } from '@/lib/auth';
import { errText } from '@/lib/places';
import { loadRideHistory } from '@/lib/previousTrips';
import { useTheme } from '@/lib/theme';
import { formatMoney, formatWalletAmount, walletSummary, type WalletEntry, type WalletSummary } from '@/lib/wallet';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from 'expo-router';
import { type DrawerNavigationProp } from 'expo-router/drawer';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// One Wallet for riders and drivers: what they earned driving and spent riding, from the fares of
// completed trips. Riders are charged through Stripe (test mode); drivers are not paid out yet.
// Who the money was with: "Drove Sam", "Rode with Alex", "Delivered for Sam", "Order from Alex".
function walletLine(e: WalletEntry) {
  if (e.role === 'driver') return `${e.delivery ? 'Delivered for' : 'Drove'} ${e.otherName ?? (e.delivery ? 'a customer' : 'a passenger')}`;
  return `${e.delivery ? 'Order from' : 'Rode with'} ${e.otherName ?? 'a driver'}`;
}

export default function WalletScreen() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<DrawerNavigationProp<Record<string, undefined>>>();
  const { session } = useAuth();
  const userId = session?.user.id;
  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [error, setError] = useState('');

  useFocusEffect(useCallback(() => {
    if (!userId) return;
    let active = true;
    loadRideHistory(userId)
      .then((trips) => {
        if (!active) return;
        setSummary(walletSummary(trips));
        setError('');
      })
      .catch((e) => active && setError(errText(e)));
    return () => {
      active = false;
    };
  }, [userId]));

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 8 + 46 + 18,
          paddingBottom: insets.bottom + 32,
          paddingHorizontal: 20,
        }}
      >
        <Text style={styles.title}>Wallet</Text>
        <Text style={styles.sub}>Fares from your completed trips. Riders are charged when a trip ends. Payouts to drivers are not set up yet.</Text>

        {!!error && <InlineNotice style={styles.notice} message={`Your trips could not load (${error}).`} />}
        {!summary && !error && <ActivityIndicator style={styles.loading} color={colors.brand} />}

        {summary && (
          <>
            <View style={styles.totals}>
              <View style={styles.total}>
                <Text style={styles.totalLabel}>Earned driving</Text>
                <Text style={[styles.totalValue, { color: colors.success }]}>{formatMoney(summary.earned)}</Text>
                <Text style={styles.totalWeek}>{formatMoney(summary.earnedThisWeek)} this week</Text>
              </View>
              <View style={styles.total}>
                <Text style={styles.totalLabel}>Spent riding</Text>
                <Text style={styles.totalValue}>{formatMoney(summary.spent)}</Text>
                <Text style={styles.totalWeek}>{formatMoney(summary.spentThisWeek)} this week</Text>
              </View>
            </View>

            <Text style={styles.heading}>Activity</Text>
            {summary.entries.length === 0 && (
              <Text style={styles.empty}>Completed trips with a fare will show up here.</Text>
            )}
            <View style={styles.list}>
              {summary.entries.map((e) => (
                <View key={e.key} style={styles.row}>
                  <View style={styles.circle}>
                    <Ionicons
                      name={e.role === 'driver' ? 'car-outline' : e.delivery ? 'bag-handle-outline' : 'person-outline'}
                      size={20}
                      color={colors.onTint}
                    />
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{e.destination}</Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {walletLine(e)}
                      {e.departAt ? ` · ${new Date(e.departAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.amount, e.role === 'driver' && { color: colors.success }]}>
                    {formatWalletAmount(e)}
                  </Text>
                </View>
              ))}
            </View>
            {summary.entries.some((e) => e.estimated) && (
              <Text style={styles.footnote}>~ Worked out from the trip’s price per km.</Text>
            )}
          </>
        )}
      </ScrollView>

      <MenuButton onPress={() => navigation.openDrawer()} />
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    title: { fontFamily: fonts.titleSemibold, fontSize: 28, color: c.text },
    sub: { fontFamily: fonts.regular, fontSize: 14, color: c.textSecondary, marginTop: 4, marginBottom: 18 },
    notice: { marginBottom: 14 },
    loading: { marginTop: 24 },
    totals: { flexDirection: 'row', gap: 12 },
    total: {
      flex: 1,
      backgroundColor: c.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      padding: 16,
      gap: 4,
    },
    totalLabel: { fontFamily: fonts.medium, fontSize: 14, color: c.textSecondary },
    totalValue: { fontFamily: fonts.titleSemibold, fontSize: 26, color: c.text },
    totalWeek: { fontFamily: fonts.regular, fontSize: 13, color: c.textSecondary },
    heading: { fontFamily: fonts.semibold, fontSize: 16, color: c.text, marginTop: 26, marginBottom: 10 },
    empty: { fontFamily: fonts.regular, fontSize: 14, color: c.textSecondary },
    list: { gap: 10 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      backgroundColor: c.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.border,
      padding: 14,
    },
    circle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: c.selected,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: { flex: 1 },
    rowTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.text },
    rowSub: { fontFamily: fonts.regular, fontSize: 13, color: c.textSecondary, marginTop: 2 },
    amount: { fontFamily: fonts.titleSemibold, fontSize: 17, color: c.text },
    footnote: { fontFamily: fonts.regular, fontSize: 12, color: c.textSecondary, marginTop: 12 },
  });
