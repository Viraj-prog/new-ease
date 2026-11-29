import { useBottomSheetSpringConfigs } from '@gorhom/bottom-sheet';
import { useMemo, useState } from 'react';
import { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

// Sheet heights: collapsed, home / route view, a driver's posted trip, and full (planning,
// typing, driver list).
export const MID_FRACTION = 0.38;
const TRIP_FRACTION = 0.46;
export const SNAP = { MID: 1, TRIP: 2, FULL: 3 };
// Height of the sheet's drag handle, above its content.
const HANDLE_HEIGHT = 24;
// The round button and title chip at the top of the map: their offset below the status bar,
// their height, and the gap the raised sheet keeps below them.
const TOP_CHROME = 8 + 46 + 12;
// The home sheet grows to show all of its rows, but never past this share of the screen.
const HOME_MAX_FRACTION = 0.6;

type Options = {
  windowHeight: number;
  topInset: number;
  bottomInset: number;
  // A driver's route preview is on screen.
  showPreview: boolean;
  // The recent and saved trips are on screen (nothing is being planned).
  showHome: boolean;
  // A title chip and back button sit at the top of the map; the full sheet stops below them.
  topChrome: boolean;
};

// How tall the Home sheet can be and how the things floating on its edge follow it.
export function useHomeSheet({ windowHeight, topInset, bottomInset, showPreview, showHome, topChrome }: Options) {
  // How tall the preview's and the home view's contents are, measured once they are on screen.
  const [previewHeight, setPreviewHeight] = useState(0);
  const [homeHeight, setHomeHeight] = useState(0);

  // Critically damped so releasing the sheet settles without bouncing.
  const animationConfigs = useBottomSheetSpringConfigs({
    damping: 80,
    stiffness: 500,
    mass: 1,
    overshootClamping: true,
  });

  // The search pill straddles the sheet's top edge; it follows the sheet as it moves.
  const sheetPosition = useSharedValue(windowHeight * (1 - MID_FRACTION));
  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sheetPosition.get() - 25 }],
  }));
  // A message from posting a trip or finding a driver floats just above the sheet's top edge.
  const noticeStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: sheetPosition.get() }],
  }));

  // The home sheet must show its last row (the saved trips' labels) above the gesture bar, so on
  // smaller phones or with larger text it rises above the usual height.
  const midDefault = windowHeight * MID_FRACTION;
  const homeNeeds = showHome && homeHeight
    ? Math.min(homeHeight + HANDLE_HEIGHT + bottomInset + 12, windowHeight * HOME_MAX_FRACTION)
    : 0;
  const midHeight = Math.ceil(Math.max(midDefault, homeNeeds));

  // A driver's route preview has an extra row, so on some phones it needs more than the usual trip
  // height to keep its main button on screen.
  const tripHeight = windowHeight * TRIP_FRACTION;
  const previewNeeds = showPreview
    ? Math.min(previewHeight + HANDLE_HEIGHT + bottomInset + 12, windowHeight * 0.9)
    : 0;
  const tallPreview = previewNeeds > tripHeight ? Math.ceil(previewNeeds) : null;

  // Raised all the way, the sheet stops below the back button and title chip when they are shown.
  const fullHeight = topChrome ? Math.floor(windowHeight - topInset - TOP_CHROME) : windowHeight * 0.94;

  const snapPoints = useMemo(
    () => ['23%', midHeight, tallPreview ?? `${TRIP_FRACTION * 100}%`, fullHeight],
    [midHeight, tallPreview, fullHeight],
  );

  return {
    animationConfigs, sheetPosition, pillStyle, noticeStyle, snapPoints,
    // The height of the sheet when it shows a trip or a route.
    raisedHeight: tallPreview ?? tripHeight,
    // The height of the sheet at its usual resting place.
    midHeight,
    setPreviewHeight,
    setHomeHeight,
  };
}
