import PressButton from '@/components/PressButton';
import { categorySlot, itemsByCategory, money, type Item, type Store } from '@/lib/delivery';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// The store: its name, then a row of items for each category that scrolls sideways.
export default function StoresView({ store, top, onPick }: {
  store: Store;
  // Above the store's name: the customer's order, while one is active.
  top?: ReactNode;
  onPick: (item: Item) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);

  return (
    <ScrollView
      contentContainerStyle={[styles.page, { paddingTop: insets.top + 72, paddingBottom: insets.bottom + 24 }]}
    >
      <View style={styles.head}>
        {top && <View style={styles.top}>{top}</View>}
        <Text style={styles.title}>{store.name}</Text>
      </View>
      {itemsByCategory(store.items).map((group) => (
        <View key={group.category}>
          <Text style={styles.category}>{group.category}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {group.items.map((item) => (
              <PressButton ghost key={item.id} style={styles.card} onPress={() => onPick(item)}>
                <View style={[styles.picture, { backgroundColor: colors.avatars[categorySlot(item.category)].bg }]}>
                  <Text style={styles.emoji}>{item.emoji}</Text>
                </View>
                <View style={styles.text}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.unit} numberOfLines={1}>
                    {item.unit}
                  </Text>
                  <Text style={styles.price}>{money(item.price)}</Text>
                </View>
              </PressButton>
            ))}
          </ScrollView>
        </View>
      ))}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // The space between one category and the next.
    page: { gap: 22 },
    // The side padding stays at 20, in line with the menu and cart buttons.
    head: { paddingHorizontal: 20, marginBottom: 2 },
    // The same title as the Wallet.
    title: { fontFamily: fonts.titleSemibold, fontSize: 28, color: c.text },
    top: { marginBottom: 18 },
    category: { fontFamily: fonts.titleSemibold, fontSize: 17, color: c.text, paddingHorizontal: 20 },
    // Vertical padding leaves room for the cards' shadows.
    row: { gap: 11, paddingHorizontal: 20, paddingTop: 11, paddingBottom: 14 },
    card: {
      width: 114,
      borderRadius: 16,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      boxShadow: `0px 3px 10px ${c.shadow}`,
    },
    picture: { height: 69, alignItems: 'center', justifyContent: 'center' },
    emoji: { fontSize: 37 },
    text: { paddingHorizontal: 10, paddingVertical: 8, gap: 1 },
    name: { fontFamily: fonts.semibold, fontSize: 11, color: c.text },
    unit: { fontFamily: fonts.regular, fontSize: 10, color: c.textSecondary },
    price: { fontFamily: fonts.titleSemibold, fontSize: 14, color: c.text, marginTop: 5 },
  });
