import { usePassengerNavigationData } from '../../hooks/passenger-navigation/usePassengerNavigationData';
import { usePassengerNavigationState } from '../../hooks/passenger-navigation/usePassengerNavigationState';
import {
  usePassengerNavigationPresentation,
} from '../../hooks/passenger-navigation/usePassengerNavigationPresentation';
import {
  usePassengerNavigationInterruption,
} from '../../hooks/passenger-navigation/usePassengerNavigationInterruption';
import { styles } from '../screen-styles/app/booking/navigate/detail/index';
import { RideRecoveryControl } from '@/features/ride-recovery/RideRecoveryControl';
import { PausedPassengerRideNotice } from '@/components/trip/PausedPassengerRideNotice';
import { isAwaitingPassengerPickup, type PickupArrivalEstimate } from './pickupArrivalEstimate';
import { PassengerPickupEstimateBanner } from './PassengerPickupEstimateBanner';
import { PassengerCoPassengersAccess } from './PassengerCoPassengersAccess';
import { PassengerRideDriverCard, PassengerRideSteps, RideOptionRow, RideQuickAction, rideQuickStyles, type RideOption } from './PassengerRideOverview';
import { PassengerRideOptionsSheet } from './PassengerRideOptionsSheet';
import { useTripShareAction } from '@/components/trip/TripShareAction';
import { canSeeCoPassengers } from '@/features/trip-detail/coPassengerEligibility';
import { RidePaymentNotice } from '@/features/ride-payment/RidePaymentNotice';
import { PickupDriverChange } from '../request-detail/ChangeRequestDriverButton';
import { PassengerDestinationChange } from '@/features/destination-change/PassengerDestinationChange';
import { usePassengerDestinationChange } from '@/hooks/destination-change/usePassengerDestinationChange';
import { PassengerRideWaitingActions, PassengerRideWaitingStatus } from '@/features/ride-waiting/PassengerRideWaiting';
import { usePassengerRideWaiting } from '@/hooks/ride-waiting/usePassengerRideWaiting';
import { Colors } from '@/constants/styles';
import { getTripInterruptionReasonLabel } from '@/utils/tripInterruption';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInUp } from '@/utils/reanimated';

interface PassengerNavigationInfoCardProps {
  data: ReturnType<typeof usePassengerNavigationData>;
  state: ReturnType<typeof usePassengerNavigationState>;
  presentation: ReturnType<typeof usePassengerNavigationPresentation>;
  interruption: ReturnType<typeof usePassengerNavigationInterruption>;
  tripActions: { handleShareTrip: () => Promise<void>; confirmCancelPassengerTrip: () => void; };
  /** Road estimate of the driver's arrival, shown as the headline of the panel before boarding. */
  pickupEstimate?: PickupArrivalEstimate | null;
  onContact?: () => void;
  contactDisabled?: boolean;
  /** Another sheet of the ride screen is open (assistance, pickup notice): the ride details and the passenger list stay closed. */
  overlayOpen?: boolean;
}

/** Beyond this distance the arrival confirmation stays available but is no longer the main action of the panel. */
const QUIET_ARRIVAL_METERS = 500;
/**
 * Share of the screen height. At rest the panel holds the ride status, what awaits an answer, the confirmation,
 * one row of actions and the payment line: it is laid out to be read whole, without scrolling.
 */
const PANEL_REST = 0.5;
/** Only the stop request form, opened on demand, takes more room. */
const PANEL_OPEN = 0.6;
/** Actions shown in the row under the status; the others, the route and leaving the ride are behind « Plus ». */
const QUICK_ACTIONS = 3;

export function PassengerNavigationInfoCard({
  data,
  state,
  presentation,
  interruption,
  tripActions,
  pickupEstimate,
  onContact,
  contactDisabled,
  overlayOpen,
}: PassengerNavigationInfoCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [passengersOpen, setPassengersOpen] = useState(false);
  const { height } = useWindowDimensions();
  const trip = data.trip;
  const booking = data.booking;
  const live = Boolean(data.isScreenActive && data.isOnline && !data.offlineBooking && !data.offlineTrip);
  // Paid waiting: the driver at the pickup point, then stops requested onboard.
  const waiting = usePassengerRideWaiting({ booking, trip, active: live, refetchBooking: data.refetchBooking });
  const destination = usePassengerDestinationChange({ booking, trip, active: live, refetchBooking: data.refetchBooking, refetchTrip: data.refetchTrip });
  // One share at a time, wherever it is started from (the action row or the ride details).
  const share = useTripShareAction(tripActions.handleShareTrip, Boolean(data.isCreatingTripShareLink));
  // The stop request shows its conditions and both answers at once: more room, and the panel moves to the form.
  const exitPreview = interruption.exitPreview;
  const formOpen = Boolean(waiting.confirming || exitPreview);
  const scroll = useRef<ScrollView>(null);
  const actionsTop = useRef(0);
  useEffect(() => { scroll.current?.scrollTo({ y: formOpen ? actionsTop.current : 0, animated: true }); }, [formOpen]);
  const arrived = Boolean(booking && (booking.status === 'completed' || booking.droppedOff || booking.droppedOffConfirmedByPassenger));
  const step: 0 | 1 | 2 = arrived ? 2 : booking?.pickedUp ? 1 : 0;
  // The details describe one moment of the ride: another sheet, the background or the next step closes them.
  useEffect(() => { setDetailsOpen(false); }, [step, overlayOpen, data.isScreenActive]);
  if (!trip) return null;
  if (!booking) return null;
  const awaitingPickup = isAwaitingPassengerPickup(booking, trip);
  const ongoing = trip.status === 'ongoing';
  const { displayedRouteDistance: distance, displayedRouteDuration: duration } = presentation;
  const hasProgress = !awaitingPickup && !arrived && Boolean(distance || duration);
  const farFromDestination = Boolean(booking.pickedUp && typeof presentation.remainingDistanceMeters === 'number' &&
    presentation.remainingDistanceMeters > QUIET_ARRIVAL_METERS);
  // Boarding is only worth a main button once the driver is recorded at the pickup point (booking or waiting status, whichever is read first).
  const quietConfirmation = awaitingPickup ? !(booking.driverPickupArrivedAt || waiting.pickup) : farFromDestination;
  const offline = Boolean(data.offlineBooking || data.offlineTrip);
  const origin = booking.passengerOrigin || trip.departure?.address || 'Point de départ';
  const destinationLabel = booking.passengerDestination || trip.arrival?.address || 'Destination';
  const openDetails = () => setDetailsOpen(true);
  const closeDetails = () => setDetailsOpen(false);
  // Before boarding the first thing to read is when the driver arrives; the waiting banner replaces it once he is there.
  const headline = awaitingPickup && !waiting.pickup && pickupEstimate
    ? <PassengerPickupEstimateBanner key="headline" headline estimate={pickupEstimate} /> : null;
  const pendingDriverInterruption = interruption.pendingDriverInterruptionRequest;
  const respondingToDriver = data.isConfirmingDriverInterruption || data.isRejectingDriverInterruption;

  // Where the ride stands: the header and the steps already say « en route »; time left, then the destination.
  const summary = <View key="summary">
    {booking.pickedUp && arrived && <Text style={compact.caption} accessibilityLiveRegion="polite">
      {booking.interruptionFareLocked ? 'Votre arrêt est confirmé' : booking.droppedOff ? 'Vous êtes arrivé' : 'Votre arrivée est enregistrée'}
    </Text>}
    {hasProgress && <View style={compact.progress} accessible
      accessibilityLabel={`${duration ? `Environ ${duration}. ` : ''}${distance ? `${distance} restants.` : ''}`}>
      <Text style={compact.progressValue}>{duration ? `Environ ${duration}` : distance}</Text>
      {duration && distance && <Text style={compact.progressDetail}>· {distance} restants</Text>}
      {!duration && <Text style={compact.progressDetail}>{presentation.isRoadRouteAvailable ? 'restants' : 'à vol d’oiseau'}</Text>}
    </View>}
    {hasProgress && !presentation.isRoadRouteAvailable && <Text style={compact.caption}>Itinéraire indisponible · durée non estimée</Text>}
    <TouchableOpacity style={compact.summary} accessibilityRole="button" accessibilityLabel="Détails du trajet"
      accessibilityHint="Affiche l’itinéraire complet, le conducteur, le paiement et les autres actions."
      accessibilityState={{ expanded: detailsOpen }} onPress={openDetails} activeOpacity={0.7}>
      <Ionicons name="flag-outline" size={18} color={Colors.primaryDark} />
      <View style={compact.destination}>
        <Text style={compact.caption}>Destination</Text>
        <Text style={compact.address} numberOfLines={1}>{destinationLabel}</Text>
      </View>
      <Text style={compact.link}>Détails</Text>
      <Ionicons name="chevron-forward" size={18} color={Colors.gray[600]} />
    </TouchableOpacity>
  </View>;

  // What costs money or awaits an answer comes before the ordinary actions, never below the fold.
  const urgent = <View key="urgent" style={compact.block}>
    {ongoing && !arrived && <PassengerRideWaitingStatus model={waiting} />}
    {(ongoing || booking.status === 'completed') && <PassengerDestinationChange model={destination} booking={booking} trip={trip} bottomInset={data.insets.bottom} active={live} />}
    {/* This choice must remain reachable after the server pauses the trip. */}
    <PausedPassengerRideNotice booking={booking} />
    {ongoing && pendingDriverInterruption && (
      <View style={styles.driverInterruptionCard}>
        <View style={styles.driverInterruptionHeader}>
          <Ionicons name="stop-circle-outline" size={22} color={Colors.danger} />
          <View style={styles.interruptionStatusCopy}>
            <Text style={styles.driverInterruptionTitle}>
              Le conducteur veut arrêter le trajet
            </Text>
            <Text style={styles.driverInterruptionText}>
              Motif: {getTripInterruptionReasonLabel(pendingDriverInterruption.reason)}
            </Text>
          </View>
        </View>

        {interruption.hasRespondedToDriverInterruption ? (
          <Text style={styles.driverInterruptionResponseText}>
            Réponse envoyée : {interruption.driverInterruptionConfirmation?.status === 'confirmed' ? 'confirmée' : 'refusée'}.
          </Text>
        ) : interruption.canRespondToDriverInterruption ? (
          <View style={styles.driverInterruptionActions}>
            <TouchableOpacity
              style={[styles.driverInterruptionSecondaryButton, respondingToDriver && styles.actionButtonDisabled]}
              onPress={interruption.handleRejectDriverInterruption}
              disabled={respondingToDriver}
              activeOpacity={0.85}
            >
              {data.isRejectingDriverInterruption ? (
                <ActivityIndicator size="small" color={Colors.danger} />
              ) : (
                <Text style={styles.driverInterruptionSecondaryText}>Refuser</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.driverInterruptionPrimaryButton, respondingToDriver && styles.actionButtonDisabled]}
              onPress={interruption.handleConfirmDriverInterruption}
              disabled={respondingToDriver}
              activeOpacity={0.85}
            >
              {data.isConfirmingDriverInterruption ? (
                <ActivityIndicator size="small" color={Colors.white} />
              ) : (
                <Text style={styles.driverInterruptionPrimaryText}>Confirmer</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <Text style={styles.driverInterruptionResponseText}>
            Aucune confirmation requise pour votre réservation.
          </Text>
        )}
      </View>
    )}
    {ongoing && !arrived && interruption.pendingPassengerInterruptionRequest && (
      <View style={styles.interruptionStatusCard}>
        <Ionicons name="hourglass-outline" size={22} color={Colors.warning} />
        <View style={styles.interruptionStatusCopy}>
          <Text style={styles.interruptionStatusTitle}>
            Arrêt demandé
          </Text>
          <Text style={styles.interruptionStatusText}>
            En attente de confirmation du conducteur.
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Annuler ma demande d’arrêt"
            accessibilityState={{ disabled: !live || !interruption.canCancelPassengerInterruption,
              busy: interruption.isCancellingPassengerInterruption }}
            style={compact.cancelStop} activeOpacity={0.7}
            disabled={!live || !interruption.canCancelPassengerInterruption}
            onPress={interruption.openCancelPassengerInterruptionDialog}>
            {interruption.isCancellingPassengerInterruption
              ? <ActivityIndicator size="small" color={Colors.primaryDark} />
              : <Text style={[compact.cancelStopText, (!live || !interruption.canCancelPassengerInterruption) && compact.disabled]}>Annuler ma demande d’arrêt</Text>}
          </TouchableOpacity>
        </View>
      </View>
    )}
  </View>;

  // Boarding and arrival confirmations: the main action near a stop, a quiet row while the destination is still far.
  const confirmation = data.isTripOngoing ? <View key="confirmation" style={compact.confirmation}>
    <RideRecoveryControl condensed subdued={quietConfirmation} tripId={data.tripId} tripRequestId={trip.tripRequestId} booking={booking}
      actor="passenger" fix={state.recoveryFix} counterpartFixAt={state.lastUpdate?.getTime()}
      destination={booking.passengerDestinationCoordinates} />
  </View> : null;

  // Every action is described once, in order of use during the ride. The first ones fill the row under the status;
  // the others are listed in the ride details with what they do. Only the optional stop reason opens the inline editor.
  const changing = ongoing && !arrived;
  const coPassengers = canSeeCoPassengers(trip, booking, data.passengerId);
  const passengersActive = Boolean(data.isScreenActive && !offline);
  const candidates: (RideOption | false | null | undefined)[] = [
    changing && waiting.canRequest && !formOpen && { key: 'stop', icon: 'pause-circle-outline', label: 'Arrêt', title: 'Faire un arrêt',
      description: 'Envoie la demande au conducteur. Il lance le compteur à l’arrêt.',
      accessibilityLabel: 'Demander un arrêt temporaire', busy: waiting.busy === 'request', disabled: Boolean(waiting.busy),
      onPress: () => { void waiting.confirmRequest(); } },
    changing && destination.canRequest && { key: 'destination', icon: 'swap-horizontal-outline', label: 'Destination', title: 'Changer de destination',
      description: 'Choisir un nouveau lieu et voir le nouveau prix avant de confirmer.',
      accessibilityLabel: 'Modifier ma destination', onPress: destination.openPicker },
    changing && interruption.canRequestPassengerInterruption && { key: 'leave', danger: true, icon: 'walk-outline',
      label: data.isRequestingPassengerInterruption ? 'Envoi…' : 'Descendre', title: 'Descendre ici',
      description: 'Voir le prix estimé et demander à descendre ici.',
      accessibilityLabel: 'Je veux descendre ici', busy: data.isRequestingPassengerInterruption,
      disabled: data.isRequestingPassengerInterruption || !live, onPress: interruption.openPassengerExit },
    { key: 'share', icon: 'share-social-outline', label: share.busy ? 'En cours…' : 'Partager', title: 'Partager mon trajet',
      description: 'Ouvre le partage du téléphone. Vous choisissez à qui envoyer le lien de suivi.',
      accessibilityLabel: 'Partager mon trajet', busy: share.busy, disabled: share.busy || Boolean(data.isCreatingTripShareLink),
      onPress: () => { void share.share(); } },
    coPassengers && { key: 'passengers', icon: 'people-outline', label: 'Passagers', title: 'Autres passagers',
      description: 'Les personnes qui voyagent avec vous sur ce trajet.', accessibilityLabel: 'Autres passagers',
      expanded: passengersOpen, disabled: !passengersActive || Boolean(overlayOpen), onPress: () => setPassengersOpen(true) },
  ];
  const options = candidates.filter((option): option is RideOption => Boolean(option));
  const quickOptions = options.slice(0, QUICK_ACTIONS);
  const moreOptions = options.slice(QUICK_ACTIONS);
  const detailsOption: RideOption = { key: 'details', icon: 'ellipsis-horizontal', label: 'Plus', title: 'Plus',
    description: 'Itinéraire complet, conducteur, paiement et autres actions.',
    accessibilityLabel: 'Plus d’options et détails du trajet', expanded: detailsOpen, onPress: openDetails };
  const cancelOption: RideOption | null = presentation.canCancelPassengerTrip && ongoing ? { key: 'cancel', danger: true,
    icon: 'close-circle-outline', label: 'Annuler', title: data.isCancellingBooking ? 'Annulation…' : 'Annuler ma place',
    description: 'Le conducteur sera informé. Une confirmation est demandée avant.', accessibilityLabel: 'Annuler ma place',
    busy: data.isCancellingBooking, disabled: data.isCancellingBooking, onPress: tripActions.confirmCancelPassengerTrip } : null;
  // From the details, an action first closes them: its own form, dialog or list then has the screen.
  const fromDetails = (option: RideOption): RideOption => ({ ...option, onPress: () => { closeDetails(); option.onPress(); } });

  const actions = <View key="actions" style={compact.actions} onLayout={event => { actionsTop.current = event.nativeEvent.layout.y; }}>
    {changing && exitPreview ? <>
      {exitPreview.content}
      <View style={rideQuickStyles.row}>
        <TouchableOpacity accessibilityRole="button" style={compact.exitButton} disabled={data.isRequestingPassengerInterruption}
          onPress={exitPreview.close}><Text style={compact.cancelStopText}>Retour</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={[compact.exitButton, compact.exitSend]}
          disabled={!live || data.isRequestingPassengerInterruption} onPress={() => void exitPreview.send()}>
          <Text style={compact.exitLabel}>{data.isRequestingPassengerInterruption ? 'Envoi…' : 'Demander l’arrêt'}</Text>
        </TouchableOpacity>
      </View>
    </> : <>
    {changing && <PassengerRideWaitingActions model={waiting} />}
    <View style={rideQuickStyles.row}>
      {quickOptions.map(option => <RideQuickAction key={option.key} option={option} />)}
      <RideQuickAction key="details" option={detailsOption} />
    </View>
    </>}
    {trip.tripRequestId && <PickupDriverChange compact requestId={trip.tripRequestId} booking={booking} trip={trip}
      onChanged={state.navigateToRequestSafely}
      active={awaitingPickup && live && !data.isCancellingBooking} />}
  </View>;
  const payment = <RidePaymentNotice key="payment" compact warningsOnly={awaitingPickup} booking={booking}
    active={Boolean(data.isScreenActive)} offline={offline} />;

  return (
    <Animated.View
      entering={FadeInUp.duration(300).delay(100)}
      style={[styles.infoCard, compact.panel, { maxHeight: height * (formOpen ? PANEL_OPEN : PANEL_REST) }]}
    >
      <ScrollView ref={scroll} showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: data.insets.bottom + 8 }}>
      <PassengerRideSteps step={step} />
      {offline && <Text style={compact.offline}>Dernières informations enregistrées. La carte et le suivi en direct nécessitent une connexion.</Text>}
      {/* Keyed blocks: boarding only reorders them, so a confirmation being saved keeps its state.
          Before boarding: when the driver arrives, who and which vehicle; the destination is in the details.
          Onboard: time left and destination; the driver is in the details. */}
      {awaitingPickup ? [headline, urgent, <PassengerRideDriverCard key="driver" trip={trip} beforeBoarding
        onContact={onContact} contactDisabled={contactDisabled} />, confirmation, actions, payment]
        : [summary, urgent, confirmation, actions, payment]}

      {trip.status !== 'ongoing' && !arrived && !headline && (
        <View style={styles.notStartedBadge}>
          <Ionicons name="time" size={20} color={Colors.secondary} />
          <Text style={styles.notStartedText}>
            {trip.interruptionRequest?.status === 'confirmed' ? 'Le trajet est en pause' : 'Le trajet n’a pas encore démarré'}
          </Text>
        </View>
      )}
      </ScrollView>
      {coPassengers && <PassengerCoPassengersAccess key={`${data.passengerId}:${data.tripId}:${data.bookingId}`} trip={trip} booking={booking}
        active={passengersActive} blocked={Boolean(overlayOpen)} open={passengersOpen} onOpenChange={setPassengersOpen} />}
      {detailsOpen && <PassengerRideOptionsSheet onClose={closeDetails}>
        <View style={compact.route} accessible accessibilityLabel={`Départ : ${origin}. Destination : ${destinationLabel}.`}>
          <View style={styles.routePoint}>
            <View style={[styles.routeDot, { backgroundColor: Colors.secondary }]} />
            <Text style={styles.routeText}>{origin}</Text>
            {!booking.pickedUp && <View style={styles.currentIndicator} />}
          </View>
          <View style={styles.routeLine} />
          <View style={styles.routePoint}>
            <View style={[styles.routeDot, { backgroundColor: Colors.primary }]} />
            <Text style={styles.routeText}>{destinationLabel}</Text>
            {booking.pickedUp && !booking.droppedOff && <View style={styles.currentIndicator} />}
          </View>
        </View>
        {state.isLoadingRoute && !distance && <View style={styles.routeLoadingRow}>
          <ActivityIndicator size="small" color={Colors.primary} />
          <Text style={styles.routeLoadingText}>Chargement de l&apos;itinéraire...</Text>
        </View>}
        {!awaitingPickup && <PassengerRideDriverCard trip={trip} beforeBoarding={false} contactDisabled={contactDisabled}
          onContact={onContact && (() => { closeDetails(); onContact(); })} />}
        <RidePaymentNotice booking={booking} active={Boolean(data.isScreenActive)} offline={offline} />
        {moreOptions.map(option => <RideOptionRow key={option.key} option={fromDetails(option)} />)}
        {cancelOption && <RideOptionRow option={fromDetails(cancelOption)} />}
        {(data.isTripOngoing || state.lastUpdate) && <Text style={compact.caption}>
          {[data.isTripOngoing && 'La détection automatique reste active.',
            state.lastUpdate && `Position mise à jour : ${state.lastUpdate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`]
            .filter(Boolean).join(' · ')}
        </Text>}
      </PassengerRideOptionsSheet>}
    </Animated.View>
  );
}

const compact = StyleSheet.create({
  exitButton: { minHeight: 48, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  exitSend: { flex: 1, backgroundColor: Colors.dangerDark },
  exitLabel: { color: Colors.white, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  cancelStop: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingVertical: 8 },
  cancelStopText: { color: Colors.primaryDark, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  panel: { position: 'relative', flexShrink: 0, padding: 12, paddingBottom: 0, shadowOpacity: 0.06, elevation: 0 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingVertical: 6 },
  destination: { flex: 1, minWidth: 0 }, caption: { fontSize: 12, lineHeight: 17, color: Colors.gray[600] },
  address: { fontSize: 14, fontWeight: '600', color: Colors.gray[900] },
  link: { fontSize: 12, color: Colors.primaryDark, fontWeight: '600' },
  route: { paddingVertical: 4 },
  progress: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6, paddingTop: 2 },
  progressValue: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: Colors.gray[900], fontVariant: ['tabular-nums'] },
  progressDetail: { fontSize: 14, lineHeight: 20, color: Colors.gray[600], fontVariant: ['tabular-nums'] },
  block: { gap: 8 },
  confirmation: { paddingVertical: 6 },
  actions: { gap: 8, paddingTop: 6, paddingBottom: 2 },
  offline: { color: Colors.gray[600], fontSize: 12, marginBottom: 8 },
});
