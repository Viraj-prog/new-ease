import SettingPopup from '@/components/SettingPopup';
import { DIVERGENCE_STOPS, divergenceCaption, divergenceStopIndex, formatDivergence } from '@/lib/divergence';
import Slider from '@/components/Slider';
import { useTheme } from '@/lib/theme';
import { fonts } from '@/styles/fonts';
import { type Colors } from '@/styles/theme';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

type Props = {
  visible: boolean;
  value: number;
  onSave: (km: number) => void;
  onClose: () => void;
};

const LAST = DIVERGENCE_STOPS.length - 1;

// Driver: how far off their route they will go to pick up or drop off a rider.
export default function DivergenceModal({ visible, value, onSave, onClose }: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  // What the slider shows while dragging; only saved when Save is pressed. The slider moves through
  // the steps in DIVERGENCE_STOPS, which are closer together below 1 km.
  const [draft, setDraft] = useState(value);
  const index = divergenceStopIndex(draft);

  return (
    <SettingPopup
      visible={visible}
      title='Max divergence'
      onShow={() => setDraft(value)}
      onClose={onClose}
      onSave={() => onSave(draft)}
    >
      <Text style={styles.body}>
        How far you are willing to detour to pick up and drop off a rider. Riders outside this
        distance will not be matched with your trip. At 0.1 km, only riders already on your route
        match.
      </Text>

      <Text style={styles.value}>{formatDivergence(draft)}</Text>
      <Text style={styles.caption}>{divergenceCaption(draft)}</Text>

      {/* Gestures inside a Modal need their own root view. */}
      <GestureHandlerRootView style={styles.slider}>
        <Slider value={index} min={0} max={LAST} step={1} onChange={(i) => setDraft(DIVERGENCE_STOPS[i])} />
      </GestureHandlerRootView>
      <View style={styles.range}>
        <Text style={styles.rangeText}>{formatDivergence(DIVERGENCE_STOPS[0])}</Text>
        <Text style={styles.rangeText}>{formatDivergence(DIVERGENCE_STOPS[LAST])}</Text>
      </View>
    </SettingPopup>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    body: {
      fontFamily: fonts.regular,
      fontSize: 15,
      lineHeight: 22,
      color: c.textSecondary,
      marginTop: 14,
    },
    value: {
      fontFamily: fonts.titleSemibold,
      fontSize: 52,
      color: c.text,
      textAlign: 'center',
      marginTop: 18,
    },
    caption: {
      fontFamily: fonts.regular,
      fontSize: 15,
      color: c.textSecondary,
      textAlign: 'center',
      marginBottom: 6,
    },
    slider: { alignSelf: 'stretch' },
    range: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
    rangeText: { fontFamily: fonts.regular, fontSize: 13, color: c.textSecondary },
  });
