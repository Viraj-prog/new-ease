import PopupShell from '@/components/PopupShell';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import PressButton from '@/components/PressButton';

type Props = {
  visible: boolean;
  title: string;
  message: string;
  // The buttons say what they do: "Finish trip" and "Keep driving", never Yes and No.
  yesLabel: string;
  noLabel: string;
  // Coral for cancelling or removing something; green for finishing.
  tone?: 'danger' | 'success';
  // Shows a spinner on the confirm button and ignores taps while the action runs.
  busy?: boolean;
  onYes: () => void;
  onNo: () => void;
};

// "Are you sure?" popup: a quiet button that keeps things as they are, and one that acts.
export default function ConfirmDialog({
  visible, title, message, yesLabel, noLabel, tone = 'danger', busy, onYes, onNo,
}: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const fill = tone === 'success' ? colors.success : colors.alert;
  const onFill = tone === 'success' ? colors.onSuccess : colors.onAlert;

  return (
    <PopupShell visible={visible} onClose={busy ? undefined : onNo} style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      <View style={styles.row}>
        <PressButton ghost style={[styles.button, styles.no]} onPress={onNo} disabled={busy}>
          <Text style={styles.noText} numberOfLines={1} adjustsFontSizeToFit>{noLabel}</Text>
        </PressButton>
        <PressButton style={[styles.button, { backgroundColor: fill }]} onPress={onYes} disabled={busy}>
          {busy
            ? <ActivityIndicator color={onFill} />
            : <Text style={[styles.yesText, { color: onFill }]} numberOfLines={1} adjustsFontSizeToFit>{yesLabel}</Text>}
        </PressButton>
      </View>
    </PopupShell>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: { borderRadius: 28, padding: 22, gap: 10, alignItems: 'center' },
    title: { fontFamily: fonts.titleSemibold, fontSize: 24, color: c.text, textAlign: 'center' },
    message: {
      fontFamily: fonts.regular,
      fontSize: 16,
      lineHeight: 23,
      color: c.textSecondary,
      textAlign: 'center',
    },
    row: { flexDirection: 'row', gap: 12, marginTop: 12, alignSelf: 'stretch' },
    button: {
      flex: 1,
      height: 52,
      borderRadius: 18,
      paddingHorizontal: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    no: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.handle },
    noText: { fontFamily: fonts.semibold, fontSize: 17, color: c.text },
    yesText: { fontFamily: fonts.semibold, fontSize: 17 },
  });
