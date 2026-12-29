import { Colors } from '@/constants/styles';
import { NavigationAssistanceButtons } from '@/features/navigation/NavigationAssistanceButtons';
import { RideRecoveryControl } from '@/features/ride-recovery/RideRecoveryControl';
import type { useNavigationAssistance } from '@/hooks/navigation/useNavigationAssistance';
import type { useDriverNavigationController } from '@/hooks/driver-navigation/useDriverNavigationController';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { DriverNavigationPassengersBar } from './DriverNavigationPassengersBar';
import { DriverDropoffReceipts } from './DriverDropoffReceipts';
import { getDriverPendingBookingLayout } from './driverPendingBookingLayout';
import { getDriverNavigationLayout } from './driverNavigationLayout';
import { TripDriverWithdrawal } from '@/features/request-detail/WithdrawRequestDriverButton';
import { usePassengerPanelVisibility } from '@/hooks/driver-navigation/usePassengerPanelVisibility';
import { LocationAccessBanner } from '@/components/location/LocationAccessBanner';
import { DriverNearArrivalPaymentNotice } from './DriverNearArrivalPaymentNotice';
import { driverPaymentReminder, requestCashToCollect } from './driverPaymentReminder';
import { ConfirmCashReceipt } from '@/features/driver-payments/ConfirmCashReceipt';
import { RidePaymentNotice } from '@/features/ride-payment/RidePaymentNotice';
import { DriverDestinationChangeRequests } from '@/features/destination-change/DriverDestinationChangeRequests';
import { DriverRideWaiting } from '@/features/ride-waiting/DriverRideWaiting';
import { useDriverRideActions } from '@/store/api/driverRideActionsApi';

const EMPTY_BOOKINGS: NonNullable<Props['model']['session']['foundation']['data']['bookings']> = [];

interface Props {
  model: ReturnType<typeof useDriverNavigationController>;
  assistance: ReturnType<typeof useNavigationAssistance>;
  /** Every passenger is dropped off and paid, and the driver chose to continue: the end of the trip is one tap away. */
  onCompleteTrip?: () => void;
  dockHeight?: number;
}

export function DriverNavigationTopPanel({ model, assistance, onCompleteTrip, dockHeight }: Props) {
  const { height, fontScale } = useWindowDimensions();
  const { data, mapState, passengers } = model.session.foundation;
  const offline = data.offlineTrip || data.offlineBookings;
  const [destinationChangePending, setDestinationChangePending] = useState(false);
  const [stopOpen, setStopOpen] = useState(false);
  const actionsActive = data.isTripOngoing && data.isScreenActive && !offline;
  const actions = useDriverRideActions(data.trip, data.bookings, actionsActive, stopOpen);
  const hasUrgentDropoff = Boolean(passengers.activePassengerInterruptionBooking);
  const hasPendingBooking = data.isTripOngoing && !hasUrgentDropoff && Boolean(passengers.activePendingBooking);
  const pendingLayout = getDriverPendingBookingLayout(height, data.insets.top, data.insets.bottom, fontScale, dockHeight);
  const layout = getDriverNavigationLayout(height, data.insets.top, data.insets.bottom, fontScale, dockHeight);
  const nextStop = mapState.waypoints[mapState.currentWaypointIndex];
  const passengerAt = nextStop && (mapState.livePassengerLocations?.[nextStop.booking.id]?.updatedAt ??
    nextStop.booking.passengerLocationUpdatedAt);
  const body = useRef<ScrollView>(null);
  const stepId = nextStop?.driverStep ? nextStop.id : undefined;
  useEffect(() => {
    if (stepId) body.current?.scrollTo({ y: 0, animated: false });
  }, [stepId]);
  const nextPaymentBooking = !nextStop?.completed && nextStop?.booking
    ? data.bookings?.find(booking => booking.id === nextStop.booking!.id) : undefined;
  const cashToCollect = requestCashToCollect(data.trip, data.driverId, data.bookings);
  // A decision or the end of the trip gets the room it needs; ordinary driving keeps a clear band of map.
  const normalHeight = stepId ? Math.max(layout.panelMaxHeight,
    Math.min(layout.priorityPanelMaxHeight, fontScale > 1.15 ? 226 : 195)) : layout.panelMaxHeight;
  const panelMaxHeight = hasPendingBooking || hasUrgentDropoff || destinationChangePending || stopOpen || cashToCollect ||
    (data.isTripOngoing && onCompleteTrip) ? pendingLayout.panelMaxHeight : normalHeight;
  const cruising = usePassengerPanelVisibility(data.tripId, nextStop, mapState.currentLocation,
    data.isTripOngoing && data.isScreenActive && !offline && !hasPendingBooking && !hasUrgentDropoff &&
    !passengers.activeDriverInterruptionRequest && !nextStop?.driverStep);
  const hidePassengerPanel = cruising && !nextStop?.driverStep;
  // The fixed dock opens the full contact list during the ride. Keep the named shortcut for shared rides.
  const contactActions = !data.isTripOngoing && <NavigationAssistanceButtons inline showSos={false} role="driver"
    onContact={assistance.openContacts} onSos={assistance.openSos} disabled={!assistance.enabled} />;
  const recovery = data.isTripOngoing && !hasUrgentDropoff && Boolean(data.bookings?.length) ? <View style={styles.confirmation}>
    <RideRecoveryControl tripId={data.tripId} tripRequestId={data.trip?.tripRequestId} bookings={data.bookings} actor="driver"
      condensed driverNavigation mapCompact hideWhenCruising={hidePassengerPanel} driverOverviewOnly={hasPendingBooking}
      preferredBookingId={!nextStop?.completed ? nextStop?.booking?.id : undefined}
      preferredStage={!nextStop?.completed ? nextStop?.type : undefined}
      counterpartFixAt={passengerAt ? new Date(passengerAt).getTime() : undefined}
      missedBookingId={mapState.waypoints.find(point => point.stopStatus === 'missed')?.booking.id}
      fix={mapState.currentLocation ? { ...mapState.currentLocation.coords, recordedAt: mapState.currentLocation.timestamp, accuracy: mapState.currentLocation.coords.accuracy ?? undefined } : null}
      destination={data.tripArrivalCoordinate} />
  </View> : null;
  const paymentNamed = hidePassengerPanel || !data.isTripOngoing;
  const paymentNotice = nextPaymentBooking ? <RidePaymentNotice compact warningsOnly={nextStop?.type === 'pickup'}
    booking={nextPaymentBooking} active={data.isScreenActive} offline={Boolean(offline)} /> : null;
  const reminder = <DriverNearArrivalPaymentNotice key="payment-reminder"
    booking={driverPaymentReminder(data.trip, data.driverId, data.bookings, nextStop, mapState.currentLocation, Date.now(), model.session.stopRoute)}
    active={data.isScreenActive && !offline && !hasUrgentDropoff && !hasPendingBooking} />;
  const urgent = data.isTripOngoing && (hasUrgentDropoff || hasPendingBooking) ? <DriverNavigationPassengersBar
    onContact={assistance.openContact} foundation={model.session.foundation}
    passengerPresentation={model.passengerPresentation} bookingActions={model.bookingActions} /> : null;
  return <View testID="driver-navigation-top-panel" pointerEvents="box-none" style={[styles.panel, {
    bottom: layout.panelBottom, left: Math.max(data.insets.left, 12), right: Math.max(data.insets.right, 12),
    maxHeight: panelMaxHeight,
  }]}>
    <View style={[styles.journey, { maxHeight: panelMaxHeight }]}>
    <LocationAccessBanner active={data.isScreenActive && data.isTripOngoing} background="ride" />
    {urgent && (fontScale > 1.3 ? <ScrollView style={styles.urgentScroll} bounces={false} showsVerticalScrollIndicator>{urgent}</ScrollView> : urgent)}
    <ScrollView ref={body} style={[styles.bodyScroll, (hasUrgentDropoff || hasPendingBooking) && styles.priorityFooter]}
      contentContainerStyle={styles.journeyContent} showsVerticalScrollIndicator bounces={false}>
    {/* The passenger's request expires after three minutes: it comes first, with room for both answers. */}
    <DriverDestinationChangeRequests bookings={data.bookings} onPendingChange={setDestinationChangePending}
      actions={actions} active={actionsActive} />
    {/* Stop requests (10 minutes to answer), running stops and paid waiting at a pickup point. */}
    <DriverRideWaiting bookings={data.bookings} trip={data.trip} onPendingChange={setStopOpen}
      actions={actions} active={actionsActive} />
    {cashToCollect && data.isScreenActive && !offline && !hasUrgentDropoff && !hasPendingBooking && <View>
      <Text style={styles.collectionTitle}>{cashToCollect.passengerName || 'Passager'} · Arrivée confirmée</Text>
      <ConfirmCashReceipt booking={cashToCollect} />
    </View>}
    {!stepId && reminder}
    {/* Who is next and where, then the action to take: never below reminders that need no answer. */}
    {(data.isTripOngoing || data.trip?.status === 'completed') && !hasUrgentDropoff && !hasPendingBooking && <View style={styles.details}>
      {data.trip?.status === 'completed' && <DriverDropoffReceipts bookings={data.bookings ?? EMPTY_BOOKINGS} tripId={data.tripId} active={data.isScreenActive} />}
      {data.isTripOngoing && !hidePassengerPanel && !(cashToCollect && mapState.waypoints.every(point => point.completed)) && <DriverNavigationPassengersBar
        compact stopRoute={model.session.stopRoute} showContactShortcut={assistance.contactCount > 1} contactDisabled={!assistance.enabled}
        onContact={assistance.openContact}
        foundation={model.session.foundation} passengerPresentation={model.passengerPresentation} bookingActions={model.bookingActions} />}
      {data.isTripOngoing && onCompleteTrip && <TouchableOpacity testID="driver-finish-trip" style={styles.finish}
        disabled={!data.isScreenActive} onPress={() => { if (data.isScreenActive) onCompleteTrip(); }}
        accessibilityRole="button" accessibilityLabel="Terminer le trajet"
        accessibilityHint="Confirmer la fin après la dépose et le paiement de tous les passagers."
        accessibilityState={{ disabled: !data.isScreenActive }}>
        <Ionicons name="checkmark-done" size={22} color={Colors.white} />
        <Text style={styles.finishLabel}>Terminer le trajet</Text>
      </TouchableOpacity>}
    </View>}
    {recovery}
    {stepId && reminder}
    {contactActions && <View style={styles.actions}>{contactActions}</View>}
    {/* One line while driving; a payment problem keeps its full explanation. The fare is settled at the dropoff:
        on the way to a pickup, only a payment problem is shown (and no empty space is left when there is none). */}
    {!hasUrgentDropoff && !hasPendingBooking && nextPaymentBooking && (paymentNamed ? <View>
      {/* Without the passenger row, the reminder says whose payment it is. */}
      <Text style={styles.collectionTitle}>{nextPaymentBooking.passengerName || 'Prochain passager'}</Text>
      {paymentNotice}
    </View> : paymentNotice)}
    {data.isTripOngoing && (model.session.locationTracking?.gpsSignalLost ?
      <Text accessibilityLiveRegion="polite" style={styles.gpsWarning}>Signal GPS en attente</Text> :
      model.session.locationTracking?.backgroundTrackingUnavailable &&
      <Text accessibilityLiveRegion="polite" style={styles.gpsWarning}>Suivi en veille indisponible · Gardez Zwanga ouvert.</Text>)}
    {data.trip?.tripRequestId && <TripDriverWithdrawal trip={data.trip} bookings={data.bookings}
      active={data.isScreenActive && !offline && !data.isRestartingTrip && !data.isPausingTrip &&
        !data.isCancellingPickupBypassBooking && !data.isRequestingDriverInterruption && !data.isCancellingDriverInterruption}
      onWithdrawn={model.session.foundation.exitActions.navigateHomeSafely} />}
    </ScrollView>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', zIndex: 40 },
  journey: { flexGrow: 0, flexShrink: 1, minHeight: 0, backgroundColor: Colors.white, borderRadius: 22, padding: 12 },
  journeyContent: { gap: 6, paddingBottom: 12 },
  bodyScroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  priorityFooter: { flexShrink: 1, minHeight: 56 },
  urgentScroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexShrink: 0 },
  confirmation: { flexShrink: 0, minWidth: 130 },
  details: { gap: 6, paddingBottom: 2 },
  gpsWarning: { color: Colors.dangerDark, fontSize: 12, lineHeight: 17 },
  // Same action orange as the boarding and arrival confirmations (white label above 4.5:1).
  finish: { minHeight: 52, borderRadius: 16, backgroundColor: '#D1430F', flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10 },
  finishLabel: { color: Colors.white, fontSize: 16, lineHeight: 21, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  collectionTitle: { color: Colors.gray[800], fontSize: 13, fontWeight: '700' },
});
