import BackButton from '@/components/BackButton';
import ConfirmDialog from '@/components/ConfirmDialog';
import DivergenceModal from '@/components/DivergenceModal';
import DriverList from '@/components/DriverList';
import DriverTripPanel from '@/components/home/DriverTripPanel';
import HomeSheetContent from '@/components/HomeSheetContent';
import InlineNotice from '@/components/InlineNotice';
import LoadingPopup from '@/components/LoadingPopup';
import InteractiveMap from '@/components/map';
import MapTitleChip from '@/components/MapTitleChip';
import MenuButton from '@/components/MenuButton';
import RequestWaiting from '@/components/RequestWaiting';
import RiderTripView from '@/components/RiderTripView';
import PendingCard from '@/components/PendingCard';
import PlanForm from '@/components/PlanForm';
import PriceModal from '@/components/PriceModal';
import RoutePreview from '@/components/RoutePreview';
import SearchPill from '@/components/SearchPill';
import { tripTitle } from '@/components/TripSheet';
import { useDriverFlow } from '@/hooks/useDriverFlow';
import { SNAP, useHomeSheet } from '@/hooks/useHomeSheet';
import { useWaitingRequest } from '@/hooks/useWaitingRequest';
import { useRiderTrip } from '@/hooks/useRiderTrip';
import { riderStage, riderStageNote } from '@/lib/riderTrip';
import { formatDriverFare } from '@/lib/driverExtras';
import { usePassengerFlow } from '@/hooks/usePassengerFlow';
import { usePassengerResults } from '@/hooks/usePassengerResults';
import { useRoleSwitch } from '@/hooks/useRoleSwitch';
import { useRoutePreview } from '@/hooks/useRoutePreview';
import { useSavedTrips } from '@/hooks/useSavedTrips';
import { useAuth } from '@/lib/auth';
import { homeMapContent } from '@/lib/homeMap';
import { useNotify } from '@/lib/notify';
import { pickDate, pickDateTime, pickTime } from '@/lib/pickDateTime';
import { errText } from '@/lib/places';
import { cancelBooking, cancelPostedRide, type Req, type TripKind } from '@/lib/rides';
import { useTheme } from '@/lib/theme';
import { type Colors } from '@/styles/theme';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useDrawerStatus, type DrawerNavigationProp } from 'expo-router/drawer';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  PermissionsAndroid,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Home's map and sheet, for one kind of trip. Home runs rides for drivers and riders. The delivery
// driving screen runs delivery trips: drivers only, with no role toggle and a store as the start. It has no Home view; leaving it goes back to the Delivery page.
export default function TripScreen({ kind = 'ride' }: { kind?: TripKind }) {
  const delivery = kind === 'delivery';
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const navigation = useNavigation<DrawerNavigationProp<Record<string, undefined>>>();
  const sheetRef = useRef<BottomSheet>(null);
  const { session } = useAuth();
  const role = useRoleSwitch();
  const driverMode = delivery || role.driverMode;
  const { switching, choose } = role;
  const userId = session?.user.id;

  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [when, setWhen] = useState<Date | null>(null); // null = leave now
  const [mdd, setMdd] = useState(2);
  const [pricePerKm, setPricePerKm] = useState<number | null>(null);
  // Which driver setting's popup is open, if any.
  const [editing, setEditing] = useState<'mdd' | 'price' | null>(null);
  // 'home' shows recent / saved trips; 'plan' shows the search form and results; 'trip' shows
  // the driver's ride.
  const [view, setView] = useState<'home' | 'plan' | 'trip'>(delivery ? 'plan' : 'home');
  // Where the screen rests with nothing open: Home's sheet, or the delivery trip form.
  const idleView = delivery ? 'plan' : 'home';

  // Driver side: the cancel confirmation.
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Notifications (errors and confirmations) are shown by the app-wide banner.
  const notify = useNotify();

  // Home, Work or School was tapped before an address was saved for it.
  function onUnsetSaved(label: string) {
    notify({
      kind: 'alert',
      title: 'No location saved',
      subtitle: `Set your ${label} address in Saved Trips.`,
    });
  }

  // When the driver says yes, the rider stays where they are: the trip updates check announces it
  // and the waiting screen turns into the booked trip.
  const passenger = usePassengerFlow(userId);
  const driver = useDriverFlow(userId, driverMode, kind);

  // Delivery: only drivers post delivery trips. A rider becomes a driver the first time, as when
  // they choose Driving on Home; if that fails they go back to the Delivery page.
  const { isDriver, ensureDriver } = role;
  useEffect(() => {
    if (!delivery || isDriver) return;
    void ensureDriver().then((ok) => {
      if (!ok) router.navigate('/delivery');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delivery, isDriver]);
  const drawerStatus = useDrawerStatus();
  const clearPassenger = passenger.clear;
  const clearDriverMessage = driver.clearMessage;
  const places = useSavedTrips(userId);
  const {
    preview, setPreview, loading: quickLoading, start: startPreview,
  } = useRoutePreview({
    driverMode,
    beforeLookup: () => passenger.clear(),
    onShown: () => sheetRef.current?.snapToIndex(SNAP.TRIP),
  });
  const results = usePassengerResults({ driverMode, passenger });
  const { showResults } = results;
  const resetResults = results.reset;

  // Passenger view drops any trip being shown. (Driver view re-checks it when Home opens.)
  useEffect(() => {
    if (!driverMode) driver.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverMode]);

  useEffect(() => {
    // iOS handles this via Info.plist; Android needs an explicit request.
    if (Platform.OS !== 'android') return;
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION, {
      title: 'Location Permission',
      message: 'This app needs access to your location to center the map.',
      buttonNeutral: 'Ask Me Later',
      buttonNegative: 'Cancel',
      buttonPositive: 'OK',
    }).catch((err) => console.warn(err));
  }, []);

  const tripId = driver.trip?.rideId;

  // A ride that appears while Home is idle (posted, or found when the app opens) is opened. One
  // that appears while planning stays a card, so the form is not replaced.
  const [seenTripId, setSeenTripId] = useState<string>();
  if (tripId !== seenTripId) {
    setSeenTripId(tripId);
    if (tripId && view === idleView) setView('trip');
    // The ride on screen was closed from somewhere else, such as the overdue popup.
    if (!tripId && view === 'trip') setView(idleView);
  }

  // The ride gets the taller sheet. A ride found as the app opens can arrive before the sheet has
  // been laid out, which ignores the call, so it is repeated once the sheet is on screen.
  const [sheetShown, setSheetShown] = useState(false);
  const [initialSnap] = useState(delivery ? SNAP.FULL : SNAP.MID);
  useEffect(() => {
    if (tripId && view === 'trip') sheetRef.current?.snapToIndex(SNAP.TRIP);
    else if (view === 'home') sheetRef.current?.snapToIndex(SNAP.MID);
    // The delivery screen opens on its form, as Home's search pill opens the plan.
    else if (delivery && view === 'plan' && !preview) sheetRef.current?.snapToIndex(SNAP.FULL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, view, sheetShown]);

  // The delivery screen stays loaded after it is left, so each time it comes back into view on
  // its form, the sheet is raised again. Waits a frame so the sheet has been laid out.
  useFocusEffect(useCallback(() => {
    if (!delivery || view !== 'plan' || preview) return;
    const frame = requestAnimationFrame(() => sheetRef.current?.snapToIndex(SNAP.FULL));
    return () => cancelAnimationFrame(frame);
  }, [delivery, view, preview]));

  // Rider: look for drivers on the previewed route. The list takes over the screen when found.
  async function onFind() {
    Keyboard.dismiss();
    results.startFinding();
    driver.clear();
    // Reuse the start and end the route preview already found.
    const known = preview ? { ...preview, from: preview.start, to: preview.end } : undefined;
    const found = await passenger.search(pickup, destination, when ?? new Date(), known);
    if (found === 'none') {
      // The search stays open, so a driver who posts a matching ride can still pick the rider up.
      notify({
        kind: 'alert',
        title: "No Driver's available.",
        subtitle: 'Drivers can still pick you up. Cancel in Scheduled Trips.',
      });
    }
  }

  // "Preview route" on the form.
  function onPreview() {
    startPreview(pickup, destination);
  }

  // A recent trip or saved place (Home, Work, School) was tapped on the Home sheet: start from the
  // user's current location, go to that place, and open the route preview. Back from the preview
  // returns to the Book/Plan page with that place as the destination.
  async function onPickRecentTrip(place: string) {
    setPickup('');
    setDestination(place);
    const ok = await startPreview('', place);
    if (ok) {
      setView('plan');
    } else {
      setDestination('');
    }
  }

  // "Redo" on a previous trip: same start and end, in the role the user had on that trip. Shows the
  // loading popup, then the route preview. Back goes to the Plan/Book page, and Back again to Home.
  async function redoTrip(startText: string, endText: string, asDriver: boolean) {
    setPickup(startText);
    setDestination(endText);
    if (asDriver !== driverMode) await choose(asDriver);
    const ok = await startPreview(startText, endText, asDriver);
    if (ok) {
      setView('plan');
    } else {
      setPickup('');
      setDestination('');
    }
  }

  // The History tab sends a trip here to redo. It is read once, then cleared.
  const redoParams = useLocalSearchParams<{
    redo?: string; from?: string; to?: string; role?: string; resumeRequest?: string;
  }>();
  useFocusEffect(
    useCallback(() => {
      if (delivery) return;
      if (redoParams.resumeRequest) {
        const requestId = redoParams.resumeRequest;
        router.setParams({ resumeRequest: undefined });
        setPreview(null);
        results.openFromHistory();
        setView('plan');
        if (driverMode) void choose(false);
        void passenger.resume(requestId);
        return;
      }
      if (!redoParams.redo || !redoParams.to) return;
      const { from, to, role } = redoParams;
      router.setParams({ redo: undefined, from: undefined, to: undefined, role: undefined });
      redoTrip(from ?? '', to, role !== 'rider');
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [redoParams.redo, redoParams.resumeRequest]),
  );

  // Post the trip being previewed. The preview goes away once it is posted.
  async function onPost() {
    Keyboard.dismiss();
    if (pricePerKm === null) {
      setEditing('price');
      return;
    }
    passenger.clear();
    const ok = await driver.post(pickup, destination, when ?? new Date(), mdd, pricePerKm);
    if (ok) {
      setPreview(null);
      // The ride is saved, so the form starts empty next time.
      setPickup('');
      setDestination('');
      setView('trip');
    }
  }

  // Empty the form and anything it produced, leaving the sheet where it is.
  const clearFields = useCallback(() => {
    resetResults();
    clearPassenger();
    clearDriverMessage();
    setPreview(null);
    setPickup('');
    setDestination('');
  }, [clearDriverMessage, clearPassenger, resetResults, setPreview]);
  // Same, but also closes the keyboard and lowers the sheet (used when leaving the plan view).
  const clearAll = useCallback(() => {
    Keyboard.dismiss();
    clearFields();
    sheetRef.current?.snapToIndex(SNAP.MID);
  }, [clearFields]);

  const previewNow = preview && preview.driver === driverMode && !showResults ? preview : null;
  const showTrip = view === 'trip' && !!driver.trip && !previewNow;
  const showPreview = !!previewNow;

  // A ride, a route preview or a set of results is shown over the plan view.
  const active = passenger.results.length > 0 || !!passenger.msg || (view !== 'home' && !!driver.msg);
  const showPlan = delivery || view === 'plan' || showTrip || active || showPreview;

  const {
    animationConfigs, sheetPosition, pillStyle, noticeStyle, snapPoints, raisedHeight, midHeight,
    setPreviewHeight, setHomeHeight,
  } = useHomeSheet({
    windowHeight,
    topInset: insets.top,
    bottomInset: insets.bottom,
    showPreview,
    showHome: !showPlan,
    topChrome: showTrip || showPreview,
  });

  // Back from the driver list returns to the route preview.
  const { setChosenId, setListOpen, reopened } = results;
  const abandonSearch = passenger.abandon;
  const backToPreview = useCallback(() => {
    abandonSearch();
    clearPassenger();
    setChosenId(null);
    setListOpen(false);
  }, [abandonSearch, clearPassenger, setChosenId, setListOpen]);

  function openPlan(place?: string) {
    if (place) setDestination(place);
    setView('plan');
    sheetRef.current?.snapToIndex(SNAP.FULL);
  }

  function closePlan() {
    clearAll();
    if (delivery) router.navigate('/delivery');
    else setView('home');
  }

  // Back from the driver's ride to Home, where it stays as a card (or to the Delivery page).
  const leaveTrip = useCallback(() => {
    clearAll();
    if (delivery) router.navigate('/delivery');
    else setView('home');
  }, [clearAll, delivery]);

  // The card for the driver's ride was tapped.
  function openTrip() {
    clearFields();
    setView('trip');
  }

  // The ride was finished or cancelled: go Home and bring up the next one, if any.
  function tripEnded() {
    driver.clear();
    closePlan();
    void driver.sync();
  }

  // Set while a search is open because the waiting banner on Home was tapped, so Back returns Home.
  const [fromBanner, setFromBanner] = useState(false);
  const backFromDrivers = useCallback(() => {
    setListOpen(false);
    if (reopened) {
      clearAll();
      setView('home');
      if (!fromBanner) router.navigate('/rides');
      setFromBanner(false);
      return;
    }
    backToPreview();
  }, [backToPreview, clearAll, fromBanner, reopened, setListOpen]);

  // Rider: the fare of the driver picked in the list, for the "Hold $X and send request" button.
  const chosenFare = passenger.results.find((r) => r.rideId === results.chosenId)?.fare ?? null;

  // Rider: the waiting screen, shown after a request is sent.
  const { waitingId, setWaitingId } = results;
  const waitingDriver = showResults && waitingId
    ? passenger.results.find((r) => r.rideId === waitingId) ?? null
    : null;
  const backToDriverList = useCallback(() => setWaitingId(null), [setWaitingId]);

  // Rider on Home: a request still waiting on a driver shows as a banner.
  const { waiting, count: waitingCount } = useWaitingRequest(userId, !driverMode && !showPlan);

  // Rider: their booked trip, as a card on Home that opens a progress screen over the map.
  const { trip: riderTrip, ended: endedRiderTrip, clearEnded: clearEndedRiderTrip } = useRiderTrip(userId, !driverMode);
  const [riderTripOpen, setRiderTripOpen] = useState(false);
  // An open trip screen keeps showing the trip once it is over for the rider, until they leave it.
  const shownRiderTrip = riderTrip ?? (riderTripOpen ? endedRiderTrip : null);
  const showRiderTrip = riderTripOpen && !!shownRiderTrip && !driverMode;
  const closeRiderTrip = useCallback(() => {
    setRiderTripOpen(false);
    clearEndedRiderTrip();
  }, [clearEndedRiderTrip]);
  // Rider: cancel their booking from the trip screen. The payments function charges or releases
  // the hold, depending on whether the trip had started.
  const [cancellingBooking, setCancellingBooking] = useState(false);
  async function cancelRiderBooking(requestId: string) {
    setCancellingBooking(true);
    try {
      await cancelBooking(requestId);
      setRiderTripOpen(false);
      notify({ kind: 'success', title: 'Trip cancelled' });
    } catch (e) {
      notify({ kind: 'alert', title: 'Could not cancel the trip', subtitle: errText(e) });
    } finally {
      setCancellingBooking(false);
    }
  }
  function openWaiting() {
    if (!waiting) return;
    setFromBanner(true);
    setPreview(null);
    results.openFromHistory(waiting.rideId);
    setView('plan');
    void passenger.resume(waiting.requestId);
  }

  const backFromPreview = useCallback(() => {
    setPreview(null);
    sheetRef.current?.snapToIndex(SNAP.FULL);
  }, [setPreview]);

  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (drawerStatus === 'open') return false;
      if (showRiderTrip) closeRiderTrip();
      else if (waitingDriver) backToDriverList();
      else if (showResults) backFromDrivers();
      else if (showPreview) backFromPreview();
      else if (showTrip) leaveTrip();
      else if (showPlan) {
        clearAll();
        if (delivery) router.navigate('/delivery');
        else setView('home');
      }
      else return false;
      return true;
    });
    return () => subscription.remove();
  }, [backFromDrivers, backFromPreview, backToDriverList, clearAll, drawerStatus, leaveTrip, showPlan,
    showPreview, showResults, showTrip, waitingDriver, showRiderTrip, closeRiderTrip, delivery]));

  // Driver answered a request.
  async function answer(accept: boolean, req: Req | null = driver.popup) {
    if (req) await driver.respond(req, accept);
  }

  // "Yes" on the cancel confirmation: remove the trip from rider search.
  async function cancelTrip() {
    if (driver.trip?.status !== 'scheduled') {
      setConfirmCancel(false);
      return;
    }
    setCancelling(true);
    try {
      await cancelPostedRide(driver.trip.rideId);
      setConfirmCancel(false);
      tripEnded();
    } catch (e) {
      console.error(e);
      setConfirmCancel(false);
      notify({ kind: 'alert', title: 'Could not cancel', subtitle: errText(e) });
    } finally {
      setCancelling(false);
    }
  }

  const inProgress = driver.trip?.status === 'in_progress';
  // The trip as it would be with the passenger in the popup, once their route has been checked.
  const popupEstimate = driver.popupEstimate;
  const map = homeMapContent({
    shownTrip: showTrip ? driver.trip : null,
    trip: showTrip ? driver.trip : null,
    preview: previewNow,
    requestMarkers: driver.markers,
    riderRoute: waitingDriver?.route ?? (showRiderTrip ? shownRiderTrip?.route : undefined),
    detour: driver.popup && popupEstimate?.kind === 'available'
      ? { requestId: driver.popup.id, route: popupEstimate.route, stops: popupEstimate.stops }
      : null,
    pickup: passenger.pickup,
    dropoff: passenger.dropoff,
    colors,
  });

  const message = driver.msg || passenger.msg;

  // Rider: a request still waiting on a driver, as a card above Recent trips. It sits in the sheet
  // so nothing covers the map's compass at the top. Tapping it opens the waiting screen.
  const riderTripCard = !driverMode && riderTrip ? (
    <PendingCard
      role='rider'
      status={riderStage(riderTrip) === 'booked' ? 'booked' : 'in_progress'}
      title={riderTrip.destination}
      note={riderStageNote(riderTrip)}
      when={riderTrip.departAt ? new Date(riderTrip.departAt).toLocaleString([], {
        weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      }) : null}
      onPress={() => setRiderTripOpen(true)}
    />
  ) : null;

  const waitingCard = !driverMode && waiting ? (
    <PendingCard
      role='rider'
      status='waiting'
      title={waiting.end}
      note={`Waiting for ${waiting.driver.name || 'a driver'}${waitingCount > 1 ? ` and ${waitingCount - 1} more` : ''}`}
      when={waiting.departAt ? new Date(waiting.departAt).toLocaleString([], {
        weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      }) : null}
      onPress={openWaiting}
    />
  ) : null;

  // The driver's ride while the sheet shows something else.
  const tripCard = driverMode && driver.trip && !showTrip ? (
    <PendingCard
      role='driver'
      status={inProgress ? 'in_progress' : driver.passengers.length ? 'booked' : 'scheduled'}
      title={driver.trip.endText}
      when={driver.trip.when.toLocaleString([], {
        weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      })}
      onPress={openTrip}
    />
  ) : null;

  return (
    <GestureHandlerRootView style={styles.container}>
      <InteractiveMap
        route={map.route}
        detour={map.detour}
        markers={map.markers}
        plannedStops={(showTrip ? driver.liveStops : undefined)
          ?? (showRiderTrip ? shownRiderTrip?.stops : undefined) ?? map.plannedStops}
        // Fit the route into the map area left visible above the sheet.
        padding={{
          top: insets.top + 90,
          right: 40,
          bottom: (waitingDriver || showRiderTrip ? windowHeight * 0.55 : showTrip || showPreview ? raisedHeight : midHeight) + 20,
          left: 40,
        }}
      />

      {showRiderTrip && shownRiderTrip ? (
        <RiderTripView
          trip={shownRiderTrip}
          cancelling={cancellingBooking}
          onClose={closeRiderTrip}
          onCancel={() => void cancelRiderBooking(shownRiderTrip.requestId)}
        />
      ) : waitingDriver ? (
        <RequestWaiting
          driver={waitingDriver}
          status={passenger.offerStatuses[waitingDriver.rideId]}
          cancelling={passenger.cancelling}
          onAskAnother={backToDriverList}
          onHome={() => {
            setFromBanner(false);
            closePlan();
          }}
          onViewTrip={() => {
            setFromBanner(false);
            closePlan();
            setRiderTripOpen(true);
          }}
          onCancel={async () => {
            if (await passenger.cancelSearch()) {
              setFromBanner(false);
              closePlan();
            }
          }}
        />
      ) : showResults ? (
        <DriverList
          drivers={passenger.results}
          emptyMessage={reopened && !passenger.loading ? passenger.msg : undefined}
          chosenId={results.chosenId}
          offerStatuses={passenger.offerStatuses}
          sendingRideId={passenger.sendingRideId}
          onChoose={setChosenId}
          onBack={backFromDrivers}
          onConfirm={results.confirmChosen}
          confirmLabel={chosenFare !== null ? `Hold ${formatDriverFare(chosenFare)} and send request` : undefined}
          confirmNote='The fare is held on your card, not charged. You are charged when the trip ends.'
        />
      ) : (
        <>
          {/* The plan view dims the map; a posted trip keeps it clear with a title chip on top. */}
          {showPlan && !showTrip && !showPreview && (
            <View pointerEvents='none' style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
          )}
          {!showPlan && <MenuButton onPress={() => navigation.openDrawer()} />}
          {showTrip && <BackButton onPress={leaveTrip} />}
          {showTrip && (
            <MapTitleChip
              title={inProgress ? 'Trip in progress' : tripTitle(driver.popup, driver.passengers.length, kind)}
            />
          )}
          {showPreview && <MapTitleChip title='Your route' />}

          <BottomSheet
            ref={sheetRef}
            // Only where the sheet starts: a new value would move it. The delivery screen opens
            // straight onto its form, at full height.
            index={initialSnap}
            onChange={() => setSheetShown(true)}
            snapPoints={snapPoints}
            animatedPosition={sheetPosition}
            enableDynamicSizing={false}
            enableOverDrag={false}
            keyboardBehavior='extend'
            animationConfigs={animationConfigs}
            backgroundStyle={{
              borderTopLeftRadius: 30,
              borderTopRightRadius: 30,
              backgroundColor: showPlan ? colors.surface : colors.homeSheet,
              // Thin outline along the sheet's curved top edge.
              borderWidth: 1,
              borderColor: showPlan ? colors.border : colors.homeSheetBorder,
            }}
            // The home sheet has no visible handle; the plan view does.
            handleIndicatorStyle={[styles.handle, !showPlan && styles.handleHidden]}
          >
            <BottomSheetScrollView
              contentContainerStyle={styles.sheetContent}
              keyboardShouldPersistTaps='handled'
            >
              {!showPlan ? (
                // Measured so the sheet can rest tall enough to show every row above the gesture bar.
                <View style={styles.homeContent} onLayout={(e) => setHomeHeight(e.nativeEvent.layout.height)}>
                  <HomeSheetContent
                    activeTrip={tripCard ?? riderTripCard ?? waitingCard}
                    recent={places.recent}
                    saved={places.saved}
                    onPickRecent={onPickRecentTrip}
                    onPickSaved={onPickRecentTrip}
                    onUnsetSaved={onUnsetSaved}
                  />
                </View>
              ) : showTrip && driver.trip ? (
                <DriverTripPanel
                  driver={driver}
                  trip={driver.trip}
                  message={message}
                  cancelling={cancelling}
                  onAnswer={(accept, request) => void answer(accept, request)}
                  onStarted={() => {
                    setConfirmCancel(false);
                    driver.markStarted();
                  }}
                  onFinished={tripEnded}
                  onCancel={() => setConfirmCancel(true)}
                  onScheduleAnother={() => {
                    clearFields();
                    setWhen(null);
                    openPlan();
                  }}
                />
              ) : previewNow ? (
                <View onLayout={(e) => setPreviewHeight(e.nativeEvent.layout.height)}>
                  <RoutePreview
                    startText={pickup}
                    endText={destination}
                    startLabel={delivery ? 'Store' : undefined}
                    when={when}
                    onPickDate={() => pickDate(when ?? new Date(), setWhen)}
                    onPickTime={() => pickTime(when ?? new Date(), setWhen)}
                    distanceKm={previewNow.distanceKm}
                    durationMin={previewNow.durationMin}
                    maxDivergenceKm={driverMode ? mdd : undefined}
                    pricePerKm={driverMode ? pricePerKm : undefined}
                    onMaxDivergence={driverMode ? () => setEditing('mdd') : undefined}
                    onPrice={driverMode ? () => setEditing('price') : undefined}
                    submitLabel={delivery ? 'Post delivery trip' : driverMode ? 'Schedule Trip' : 'Find driver'}
                    onSubmit={driverMode ? onPost : onFind}
                    loading={driverMode ? driver.loading : passenger.loading}
                  />
                </View>
              ) : (
                <>
                  <PlanForm
                    activeTrip={tripCard}
                    onBack={closePlan}
                    driverMode={driverMode}
                    switching={switching}
                    onRole={choose}
                    title={delivery ? 'Delivery trip' : undefined}
                    when={when}
                    onPickDate={() => pickDateTime(when ?? new Date(), setWhen)}
                    driverOptions={driverMode ? {
                      mdd,
                      pricePerKm,
                      onEditMdd: () => setEditing('mdd'),
                      onEditPrice: () => setEditing('price'),
                    } : undefined}
                    pickup={pickup}
                    onPickup={setPickup}
                    destination={destination}
                    onDestination={setDestination}
                    onFocusField={() => sheetRef.current?.snapToIndex(SNAP.FULL)}
                    onClear={clearFields}
                    submitLabel='Preview Route'
                    onSubmit={onPreview}
                    loading={quickLoading}
                    recent={places.recent}
                    saved={places.saved}
                    onUnsetSaved={onUnsetSaved}
                    message={message}
                  />
                </>
              )}
            </BottomSheetScrollView>
          </BottomSheet>

          {showPreview && <BackButton onPress={backFromPreview} />}

          {/* Post trip / Find driver problems: a card above the sheet, outside it. */}
          {showPreview && !!message && (
            <Animated.View pointerEvents='box-none' style={[styles.notice, noticeStyle]}>
              <InlineNotice message={message} style={styles.noticeCard} />
            </Animated.View>
          )}

          {/* Drawn after the sheet so they sit on top of its edge. */}
          {!showPlan && (
            <>
              <Animated.View style={[styles.pill, pillStyle]}>
                <SearchPill onPress={() => openPlan()} />
              </Animated.View>
            </>
          )}
        </>
      )}

      {/* Passenger: spinner while waiting for the driver, then accepted or declined. */}
      {/* Looking for drivers after Find driver. */}
      <LoadingPopup visible={quickLoading} title='Getting Trip Ready' />
      <LoadingPopup visible={driverMode && driver.loading} title='Scheduling Trip' />

      <LoadingPopup
        visible={passenger.loading && !driverMode}
        title='Finding drivers'
        subtitle='Matching you with nearby drivers'
      />


      <ConfirmDialog
        visible={confirmCancel}
        title='Cancel this trip?'
        yesLabel='Cancel trip'
        noLabel='Keep trip'
        message={
          !driver.passengers.length
            ? 'This trip will move to History and any pending offers will close.'
            : delivery
              ? 'Orders on this trip will be cancelled and those customers refunded. This trip will move to History.'
              : 'Accepted passengers will return to searching. This trip will move to History.'
        }
        busy={cancelling}
        onYes={cancelTrip}
        onNo={() => setConfirmCancel(false)}
      />

      <DivergenceModal
        visible={editing === 'mdd'}
        value={mdd}
        onSave={(km) => {
          setMdd(km);
          setEditing(null);
        }}
        onClose={() => setEditing(null)}
      />
      <PriceModal
        visible={editing === 'price'}
        value={pricePerKm}
        onSave={(price) => {
          setPricePerKm(price);
          setEditing(null);
          // A notice such as "Enter a price per kilometre." no longer applies once a price is set.
          clearDriverMessage();
        }}
        onClose={() => setEditing(null)}
      />
    </GestureHandlerRootView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    handle: {
      width: 36,
      height: 4,
      backgroundColor: c.handle,
    },
    handleHidden: { opacity: 0 },
    sheetContent: {
      paddingHorizontal: 20,
      paddingBottom: 40,
    },
    // Room for the pill that overlaps the top of the sheet.
    homeContent: { paddingTop: 21 },
    pill: { position: 'absolute', top: 0, left: 16, right: 16 },
    // Zero-height row at the sheet's top edge; the card hangs upward from it.
    notice: { position: 'absolute', top: 0, left: 16, right: 16, height: 0 },
    noticeCard: { position: 'absolute', left: 0, right: 0, bottom: 12 },
  });
