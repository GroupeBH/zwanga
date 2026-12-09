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
import { PassengerRideDriverCard, PassengerRideSteps, RideActionTile, rideTileStyles } from './PassengerRideOverview';
import { TripShareAction } from '@/components/trip/TripShareAction';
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
  /** Another sheet of the ride screen is open (assistance, pickup notice): the passenger list stays closed. */
  overlayOpen?: boolean;
}

/** Beyond this distance the arrival confirmation stays available but is no longer the main action of the panel. */
const QUIET_ARRIVAL_METERS = 500;
/** Share of the screen height: the one-row header leaves the map more room than before, even with a taller panel. */
const PANEL_REST = 0.44;
const PANEL_OPEN = 0.6;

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
  const [expanded, setExpanded] = useState(false);
  const { height } = useWindowDimensions();
  const trip = data.trip;
  const booking = data.booking;
  const live = Boolean(data.isScreenActive && data.isOnline && !data.offlineBooking && !data.offlineTrip);
  // Paid waiting: the driver at the pickup point, then stops requested onboard.
  const waiting = usePassengerRideWaiting({ booking, trip, active: live, refetchBooking: data.refetchBooking });
  const destination = usePassengerDestinationChange({ booking, trip, active: live, refetchBooking: data.refetchBooking, refetchTrip: data.refetchTrip });
  // The stop request shows its conditions and both answers at once: more room, and the panel moves to the form.
  const formOpen = Boolean(waiting.confirming);
  const scroll = useRef<ScrollView>(null);
  const actionsTop = useRef(0);
  useEffect(() => { scroll.current?.scrollTo({ y: formOpen ? actionsTop.current : 0, animated: true }); }, [formOpen]);
  if (!trip) return null;
  if (!booking) return null;
  const awaitingPickup = isAwaitingPassengerPickup(booking, trip);
  const ongoing = trip.status === 'ongoing';
  const arrived = Boolean(booking.status === 'completed' || booking.droppedOff || booking.droppedOffConfirmedByPassenger);
  const { displayedRouteDistance: distance, displayedRouteDuration: duration } = presentation;
  const hasProgress = !awaitingPickup && !arrived && Boolean(distance || duration);
  const farFromDestination = Boolean(booking.pickedUp && typeof presentation.remainingDistanceMeters === 'number' &&
    presentation.remainingDistanceMeters > QUIET_ARRIVAL_METERS);
  // Boarding is only worth a main button once the driver is recorded at the pickup point (booking or waiting status, whichever is read first).
  const quietConfirmation = awaitingPickup ? !(booking.driverPickupArrivedAt || waiting.pickup) : farFromDestination;
  const offline = Boolean(data.offlineBooking || data.offlineTrip);
  const driverCard = <PassengerRideDriverCard key="driver" trip={trip} beforeBoarding={awaitingPickup}
    onContact={onContact} contactDisabled={contactDisabled} />;
  // Before boarding the first thing to read is when the driver arrives; the waiting banner replaces it once he is there.
  const headline = awaitingPickup && !waiting.pickup && pickupEstimate
    ? <PassengerPickupEstimateBanner key="headline" headline estimate={pickupEstimate} /> : null;
  const pendingDriverInterruption = interruption.pendingDriverInterruptionRequest;
  const respondingToDriver = data.isConfirmingDriverInterruption || data.isRejectingDriverInterruption;

  // Where the ride stands: time and distance left first, then the destination and, on demand, the route details.
  const summary = <View key="summary">
    {booking.pickedUp && <Text style={compact.caption} accessibilityLiveRegion="polite">
      {arrived && booking.interruptionFareLocked ? 'Votre arrêt est confirmé' : booking.droppedOff ? 'Vous êtes arrivé' : booking.droppedOffConfirmedByPassenger || booking.status === 'completed'
        ? 'Votre arrivée est enregistrée' : 'En route vers votre destination'}
    </Text>}
    {hasProgress && <View style={compact.progress} accessible
      accessibilityLabel={`${duration ? `Environ ${duration}. ` : ''}${distance ? `${distance} restants.` : ''}`}>
      <Text style={compact.progressValue}>{duration ? `Environ ${duration}` : distance}</Text>
      {duration && distance && <Text style={compact.progressDetail}>· {distance} restants</Text>}
      {!duration && <Text style={compact.progressDetail}>{presentation.isRoadRouteAvailable ? 'restants' : 'à vol d’oiseau'}</Text>}
    </View>}
    {hasProgress && !presentation.isRoadRouteAvailable && <Text style={compact.caption}>Itinéraire indisponible · durée non estimée</Text>}
    <TouchableOpacity style={compact.summary} accessibilityRole="button" accessibilityLabel="Détails du trajet"
      accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} activeOpacity={0.7}>
      <Ionicons name="flag-outline" size={18} color={Colors.primaryDark} />
      <View style={compact.destination}>
        <Text style={compact.caption}>Destination</Text>
        <Text style={compact.address} numberOfLines={expanded ? undefined : 1}>{booking.passengerDestination || trip.arrival.address}</Text>
      </View>
      <Text style={compact.link}>{expanded ? 'Réduire' : 'Détails'}</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.gray[600]} />
    </TouchableOpacity>
    {expanded && <View style={compact.route}>
      <View style={styles.routePoint}>
        <View style={[styles.routeDot, { backgroundColor: Colors.secondary }]} />
        <Text style={styles.routeText}>
          {booking.passengerOrigin || trip.departure.address}
        </Text>
        {!booking.pickedUp && <View style={styles.currentIndicator} />}
      </View>
      <View style={styles.routeLine} />
      <View style={styles.routePoint}>
        <View style={[styles.routeDot, { backgroundColor: Colors.primary }]} />
        <Text style={styles.routeText}>
          {booking.passengerDestination || trip.arrival.address}
        </Text>
        {booking.pickedUp && !booking.droppedOff && <View style={styles.currentIndicator} />}
      </View>
    </View>}
    {expanded && !awaitingPickup && driverCard}
    {expanded && data.isTripOngoing && <Text style={compact.caption}>La détection automatique reste active.</Text>}
    {expanded && state.isLoadingRoute && !distance && (
      <View style={styles.routeLoadingRow}>
        <ActivityIndicator size="small" color={Colors.primary} />
        <Text style={styles.routeLoadingText}>Chargement de l&apos;itinéraire...</Text>
      </View>
    )}
    {expanded && <View style={styles.statusRow}>
      {state.lastUpdate && (
        <Text style={styles.lastUpdateText}>
          Position mise à jour : {state.lastUpdate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </Text>
      )}
    </View>}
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
    {ongoing && interruption.pendingPassengerInterruptionRequest && (
      <View style={styles.interruptionStatusCard}>
        <Ionicons name="hourglass-outline" size={22} color={Colors.warning} />
        <View style={styles.interruptionStatusCopy}>
          <Text style={styles.interruptionStatusTitle}>
            Arrêt demandé
          </Text>
          <Text style={styles.interruptionStatusText}>
            En attente de confirmation du conducteur.
          </Text>
        </View>
      </View>
    )}
  </View>;

  // Boarding and arrival confirmations: the main action near a stop, a quiet row while the destination is still far.
  const confirmation = data.isTripOngoing ? <View key="confirmation" style={compact.confirmation}>
    <RideRecoveryControl condensed subdued={quietConfirmation} tripId={data.tripId} tripRequestId={trip.tripRequestId} booking={booking}
      actor="passenger" fix={state.recoveryFix} destination={booking.passengerDestinationCoordinates} />
  </View> : null;

  // Secondary actions: equal tiles with a full label, never a stack of buttons competing with the confirmation.
  const actions = <View key="actions" style={compact.actions} onLayout={event => { actionsTop.current = event.nativeEvent.layout.y; }}>
    {ongoing && !arrived && <PassengerRideWaitingActions model={waiting} />}
    <View style={rideTileStyles.grid}>
      {ongoing && !arrived && waiting.canRequest && !formOpen && <RideActionTile icon="pause-circle-outline" label="Faire un arrêt"
        accessibilityLabel="Demander un arrêt temporaire" onPress={waiting.openRequest}
        accessibilityHint="Le véhicule s’arrête et vous attend. Les conditions sont affichées avant l’envoi." />}
      {ongoing && !arrived && destination.canRequest && <RideActionTile icon="swap-horizontal-outline" label="Changer de destination"
        accessibilityLabel="Modifier ma destination" onPress={destination.openPicker}
        accessibilityHint="Choisir un nouveau lieu et voir le nouveau prix avant de confirmer." />}
      {ongoing && !arrived && interruption.canRequestPassengerInterruption && <RideActionTile danger icon="walk-outline"
        label={data.isRequestingPassengerInterruption ? 'Envoi…' : 'Descendre ici'} accessibilityLabel="Je veux descendre ici"
        accessibilityHint="Demande au conducteur d’arrêter votre course ici. Une confirmation est demandée avant l’envoi."
        busy={data.isRequestingPassengerInterruption} disabled={data.isRequestingPassengerInterruption}
        onPress={interruption.openPassengerInterruptionDialog} />}
      <TripShareAction tile compact onShare={tripActions.handleShareTrip} disabled={data.isCreatingTripShareLink} />
      <PassengerCoPassengersAccess tile key={`${data.passengerId}:${data.tripId}:${data.bookingId}`} trip={trip} booking={booking}
        active={Boolean(data.isScreenActive && !offline)} blocked={Boolean(overlayOpen)} />
    </View>
    {expanded && presentation.canCancelPassengerTrip && ongoing && (
      <TouchableOpacity style={[styles.actionButton, styles.cancelTripButton, data.isCancellingBooking && styles.actionButtonDisabled]}
        onPress={tripActions.confirmCancelPassengerTrip} disabled={data.isCancellingBooking} activeOpacity={0.85}>
        {data.isCancellingBooking ? <ActivityIndicator size="small" color={Colors.danger} />
          : <Ionicons name="close-circle-outline" size={22} color={Colors.danger} />}
        <Text style={styles.cancelTripButtonText}>{data.isCancellingBooking ? 'Annulation...' : 'Annuler ma place'}</Text>
      </TouchableOpacity>
    )}
  </View>;
  const payment = <RidePaymentNotice key="payment" booking={booking} active={Boolean(data.isScreenActive)} offline={offline} />;

  return (
    <Animated.View
      entering={FadeInUp.duration(300).delay(100)}
      style={[styles.infoCard, compact.panel, { maxHeight: height * (expanded || formOpen ? PANEL_OPEN : PANEL_REST) }]}
    >
      <ScrollView ref={scroll} showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: data.insets.bottom + 8 }}>
      <PassengerRideSteps step={arrived ? 2 : booking.pickedUp ? 1 : 0} />
      {trip.tripRequestId && <PickupDriverChange requestId={trip.tripRequestId} booking={booking} trip={trip}
        onChanged={state.navigateToRequestSafely}
        active={awaitingPickup && live && !data.isCancellingBooking} />}
      {offline && <Text style={compact.offline}>Dernières informations enregistrées. La carte et le suivi en direct nécessitent une connexion.</Text>}
      {/* Keyed blocks: boarding only reorders them, so a confirmation being saved keeps its state.
          The driver's status (arrival time, then « vous attend ») always opens the panel, above who and which vehicle. */}
      {awaitingPickup ? [headline, urgent, driverCard, confirmation, actions, summary, payment]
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
    </Animated.View>
  );
}

const compact = StyleSheet.create({
  panel: { position: 'relative', flexShrink: 0, padding: 12, paddingBottom: 0, shadowOpacity: 0.06, elevation: 0 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingVertical: 8 },
  destination: { flex: 1, minWidth: 0 }, caption: { fontSize: 11, color: Colors.gray[600] },
  address: { fontSize: 14, fontWeight: '600', color: Colors.gray[900] },
  link: { fontSize: 12, color: Colors.primaryDark, fontWeight: '600' },
  route: { paddingVertical: 8 },
  progress: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 6, paddingTop: 2 },
  progressValue: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: Colors.gray[900], fontVariant: ['tabular-nums'] },
  progressDetail: { fontSize: 14, lineHeight: 20, color: Colors.gray[600], fontVariant: ['tabular-nums'] },
  block: { gap: 8 },
  confirmation: { paddingVertical: 6 },
  actions: { gap: 8, paddingTop: 6 },
  offline: { color: Colors.gray[600], fontSize: 12, marginBottom: 8 },
});
