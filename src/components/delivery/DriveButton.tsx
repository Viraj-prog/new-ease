import Icon from '@/components/Icon';
import PressButton from '@/components/PressButton';
import { useTheme } from '@/lib/theme';
import { type Colors } from '@/styles/theme';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Round driver button beside the cart: opens the delivery trip form for drivers.
export default function DriveButton({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);

  return (
    <PressButton
      ghost
      style={[styles.button, { top: insets.top + 8 }]}
      onPress={onPress}
      hitSlop={8}
      accessibilityLabel='Deliver orders as a driver'
    >
      <Icon name='steering-wheel' size={22} color={colors.text} />
    </PressButton>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // The same size and look as the cart button, one button's width and a gap to its left.
    button: {
      position: 'absolute',
      right: 20 + 46 + 10,
      width: 46,
      height: 46,
      borderRadius: 23,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
