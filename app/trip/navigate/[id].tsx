import { useDriverNavigationController } from '../../../hooks/driver-navigation/useDriverNavigationController';
import { DriverTripAccessGuard } from '@/components/trip/DriverTripAccessGuard';
import { DriverNavigationControls } from '../../../features/driver-navigation/DriverNavigationControls';
import { DriverNavigationTopPanel } from '@/features/driver-navigation/DriverNavigationTopPanel';
import { DriverNavigationMap } from '../../../features/driver-navigation/DriverNavigationMap';
import { NavigationLocationDisclosure } from '../../../features/driver-navigation/NavigationLocationDisclosure';
import { NavigationPassengersModal } from '../../../features/driver-navigation/NavigationPassengersModal';
import { NavigationPickupBypassModal } from '../../../features/driver-navigation/NavigationPickupBypassModal';
import { NavigationWaypointModal } from '../../../features/driver-navigation/NavigationWaypointModal';
import { NavigationPickupNoticeModal } from '../../../features/driver-navigation/NavigationPickupNoticeModal';
import { NavigationTripEndModal } from '../../../features/driver-navigation/NavigationTripEndModal';
import { settledTripBookings } from '@/features/driver-navigation/paidRequestCompletion';
import { DriverNavigationGuidance } from '@/features/driver-navigation/DriverNavigationGuidance';
import { KINSHASA_FALLBACK_MAP_COORDINATE } from '../../../features/driver-navigation/navigationModel';
import { styles } from '../../../features/screen-styles/app/trip/navigate/detail/index';
import { NavigationAssistanceModals } from '@/features/navigation/NavigationAssistanceModals';
import { useNavigationAssistance } from '@/hooks/navigation/useNavigationAssistance';
import { Colors } from '@/constants/styles';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { DriverPaidRequestCompletionPrompt } from '@/features/driver-navigation/DriverPaidRequestCompletionPrompt';
import { useDriverPaidTripCompletion } from '@/hooks/driver-navigation/useDriverPaidTripCompletion';
import { NextRequestAfterTrip } from '@/components/trip/NextRequestAfterTrip';
import { RideOverlayScope } from '@/features/navigation/RideOverlayProvider';
import { RideActionResult } from '@/features/ride-recovery/RideActionResult';
import { NavigationLoading } from '@/features/navigation/NavigationLoading';
import { useMainScreenReady } from '@/hooks/useMainScreenReady';
import { ActivityIndicator, StatusBar, Text, TouchableOpacity, View } from 'react-native';

export default function NavigationScreen() {
  return <DriverTripAccessGuard><DriverNavigationScreen /></DriverTripAccessGuard>;
}

function DriverNavigationScreen() {
  const model = useDriverNavigationController();
  const [dockHeight, setDockHeight] = useState<number>();
  const assistance = useNavigationAssistance({
    role: 'driver', trip: model.session.foundation.data.trip,
    bookings: model.session.foundation.data.bookings,
    isScreenActive: model.session.foundation.data.isScreenActive,
  });
  const assistanceOrSecurityVisible = assistance.isOpen || model.session.foundation.mapState.securityModalVisible;
  const paidCompletion = useDriverPaidTripCompletion({ model,
    blocked: assistanceOrSecurityVisible || model.session.foundation.mapState.backgroundDisclosureVisible });
  const reportLayout = useMainScreenReady(model.session.foundation.data.isScreenActive &&
    Boolean(model.session.foundation.data.trip) && model.presentation.hasValidTripCoordinates &&
    !(model.session.foundation.data.bookingsLoading && !model.session.foundation.data.bookings), 'driver_navigation');

  if ((model.session.foundation.data.isLoading && !model.session.foundation.data.trip) || (model.session.foundation.data.bookingsLoading && !model.session.foundation.data.bookings) || !model.session.foundation.data.trip) {
    return <NavigationLoading onExit={model.session.foundation.exitActions.navigateBackSafely} />;
  }

  if (!model.presentation.hasValidTripCoordinates) {
    return (
      <View style={styles.loadingContainer}>
        <Ionicons name="warning" size={48} color={Colors.warning} />
        <Text style={styles.loadingText}>L’adresse du trajet est introuvable.</Text>
        <TouchableOpacity
          style={styles.backButtonAlt}
          onPress={model.session.foundation.exitActions.navigateBackSafely}
        >
          <Text style={styles.backButtonAltText}>Retour</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const currentStep = model.session.foundation.mapState.steps[model.session.foundation.mapState.currentStepIndex];
  const { data, mapState, refs, exitActions } = model.session.foundation;
  const completed = data.trip?.status === 'completed';
  const closeTripEnd = () => {
    if (!data.isScreenActive || refs.isExitingRef.current || mapState.tripEndNoticeRef.current?.tripId !== data.tripId) return;
    model.pickupActions.dismissTripEndNotice();
    // "Pas encore" must leave an outstanding receipt accessible to the driver.
    if (data.offlineBookings || !settledTripBookings(data.tripId, data.bookings)) {
      exitActions.navigateBackSafely();
    } else {
      exitActions.navigateHomeSafely();
    }
  };
  const initialMapCoordinate =
    model.presentation.currentDriverCoordinate ??
    model.session.foundation.data.tripDepartureCoordinate ??
    KINSHASA_FALLBACK_MAP_COORDINATE;

  return (
    <RideOverlayScope scopeKey={`driver:${model.session.foundation.data.tripId}`} active={model.session.foundation.data.isScreenActive}>
    <RideActionResult actor="driver" tripId={model.session.foundation.data.tripId} active={model.session.foundation.data.isScreenActive} />
    <View style={styles.container} onLayout={reportLayout}>
      <StatusBar barStyle="dark-content" />
      
      {/* La carte native est libérée avant les changements d'écran. */}
      {model.session.foundation.mapState.shouldRenderMap ? (
      <DriverNavigationMap
        foundation={model.session.foundation}
        initialMapCoordinate={initialMapCoordinate}
        presentation={model.presentation}
      />
      ) : <View style={styles.map}>
        <NavigationLoading compact label="Préparation de la carte" />
      </View>}

      {!data.isTripOngoing && !completed && (
        <View style={styles.preStartOverlay}>
          <View style={styles.preStartCard}>
            <View style={styles.preStartIconWrap}>
              <Ionicons
                name={data.trip?.status === 'cancelled' ? 'close-circle' : 'time-outline'}
                size={26}
                color={Colors.primary}
              />
            </View>
            <Text style={styles.preStartTitle}>
              {model.session.foundation.data.trip?.status === 'upcoming'
                ? model.session.foundation.data.trip.startedAt ? 'Trajet en pause' : 'Prêt à partir ?'
                : data.trip?.status === 'cancelled'
                  ? 'Trajet annulé'
                  : data.trip?.status === 'expired'
                    ? 'Trajet expiré'
                    : 'Navigation en pause'}
            </Text>
            <Text style={styles.preStartText}>
              {model.session.foundation.data.trip?.status === 'upcoming'
                ? 'Appuyez sur le bouton pour partir et suivre la carte.'
                : model.session.foundation.data.trip?.status === 'expired'
                  ? 'Retrouvez les détails de ce trajet dans votre historique.'
                  : 'Vous pouvez revenir au trajet.'}
            </Text>
            <View style={styles.preStartActions}>
              <TouchableOpacity
                style={[styles.preStartButton, styles.preStartButtonPrimary]}
                onPress={
                  model.presentation.canRestartTripFromOverlay
                    ? () => void model.interruptionActions.handleRestartTripFromNavigation()
                    : () => model.session.foundation.data.refetchTrip()
                }
                disabled={model.presentation.isRestartOverlayActionLoading}
              >
                {model.presentation.isRestartOverlayActionLoading ? (
                  <ActivityIndicator size="small" color={Colors.white} />
                ) : (
                  <Text style={styles.preStartButtonPrimaryText}>
                    {model.presentation.canRestartTripFromOverlay ? model.session.foundation.data.trip?.startedAt ? 'Reprendre le trajet' : 'Démarrer le trajet' : 'Actualiser'}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.preStartButton, styles.preStartButtonSecondary]}
                onPress={model.handleExitNavigation}
              >
                <Text style={styles.preStartButtonSecondaryText}>Retour au trajet</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      <DriverNavigationTopPanel model={model} assistance={assistance} dockHeight={dockHeight}
        onCompleteTrip={paidCompletion.available ? paidCompletion.reopen : undefined} />

      <DriverNavigationGuidance
        step={model.session.foundation.data.isTripOngoing ? currentStep : undefined}
        nextStep={model.session.foundation.data.isTripOngoing ? model.session.foundation.mapState.steps[model.session.foundation.mapState.currentStepIndex + 1] : undefined}
        loading={model.session.foundation.data.isTripOngoing && model.session.foundation.mapState.isLoadingRoute}
        rerouting={model.session.foundation.mapState.isReroutingRoute}
        insets={model.session.foundation.data.insets}
        getManeuverIcon={model.routeFormatting.getManeuverIcon}
        status={model.session.foundation.data.trip?.status === 'completed' ? 'Trajet terminé' : model.session.foundation.data.isTripOngoing ? 'Trajet en cours' : 'Votre trajet'}
        connection={model.session.foundation.data.offlineTrip || model.session.foundation.data.offlineBookings ? 'Sans connexion' : model.session.foundation.mapState.isSocketConnected ? 'Connecté' : 'Connexion…'}
        duration={model.presentation.displayedDurationText}
        distance={model.presentation.displayedDistanceText}
        active={model.session.foundation.data.isScreenActive}
        onExit={completed ? exitActions.navigateHomeSafely : model.handleExitNavigation}
        onSos={assistance.openSos}
        assistanceEnabled={assistance.enabled}
      />

      {/* Boutons d'action flottants */}
      {model.session.foundation.data.isTripOngoing && (
      <DriverNavigationControls
        dockHeight={dockHeight} onDockHeight={setDockHeight}
        foundation={model.session.foundation}
        tripActions={model.tripActions}
        onContacts={assistance.openContacts}
        contactsEnabled={assistance.enabled && assistance.contactCount > 0}
        voice={model.voice}
        passengerPresentation={model.passengerPresentation}
        forceRecalculateRoute={model.forceRecalculateRoute}
        canToggleRouteSections={model.presentation.canToggleRouteSections}
      />
      )}

      {/* Disclosure localisation arrière-plan */}
      <NavigationLocationDisclosure
        backgroundDisclosureVisible={model.session.foundation.mapState.backgroundDisclosureVisible}
        resolveBackgroundDisclosure={model.session.foundation.resolveBackgroundDisclosure}
      />


      <NavigationTripEndModal
        driverId={model.session.foundation.data.driverId}
        bookings={model.session.foundation.data.offlineBookings ? undefined : model.session.foundation.data.bookings}
        tripEndNotice={model.session.foundation.mapState.tripEndNotice}
        backgroundDisclosureVisible={model.session.foundation.mapState.backgroundDisclosureVisible}
        securityModalVisible={assistanceOrSecurityVisible}
        dismissTripEndNotice={closeTripEnd}
        insets={model.session.foundation.data.insets}
        trip={model.session.foundation.data.trip}
        handleRatePassengersFromTripEnd={model.handleRatePassengersFromTripEnd}
      />

      <DriverPaidRequestCompletionPrompt prompt={paidCompletion} insets={model.session.foundation.data.insets} />

      <NextRequestAfterTrip trip={model.session.foundation.data.trip}
        active={model.session.foundation.data.isScreenActive}
        coordinate={model.presentation.currentDriverCoordinate}
        onOpenRequestDetail={(id, destination) => model.session.foundation.exitActions.navigateSafely(destination ?? {
          pathname: '/request-details/[id]', params: { id },
        })}
        blocked={assistanceOrSecurityVisible || refs.isExitingRef.current || model.session.foundation.data.offlineTrip ||
          model.session.foundation.data.offlineBookings || Boolean(model.session.foundation.mapState.tripEndNotice) ||
          model.session.foundation.mapState.backgroundDisclosureVisible} />

      <NavigationPickupBypassModal
        pickupBypassConfirmation={model.session.foundation.mapState.pickupBypassConfirmation}
        backgroundDisclosureVisible={model.session.foundation.mapState.backgroundDisclosureVisible}
        securityModalVisible={assistanceOrSecurityVisible}
        tripEndNotice={model.session.foundation.mapState.tripEndNotice}
        insets={model.session.foundation.data.insets}
        trip={model.session.foundation.data.trip}
        pauseTripWithoutPassengerConfirmation={model.interruptionActions.pauseTripWithoutPassengerConfirmation}
        pickupBypassAction={model.session.foundation.mapState.pickupBypassAction}
        isPausingTrip={model.session.foundation.data.isPausingTrip}
        handleCancelBypassedPickup={model.pickupActions.handleCancelBypassedPickup}
        isCancellingPickupBypassBooking={model.session.foundation.data.isCancellingPickupBypassBooking}
        handleConfirmBypassedPickup={model.pickupActions.handleConfirmBypassedPickup}
      />

      <NavigationPickupNoticeModal
        pickupNotice={model.session.foundation.mapState.pickupNotice}
        backgroundDisclosureVisible={model.session.foundation.mapState.backgroundDisclosureVisible}
        securityModalVisible={assistanceOrSecurityVisible}
        tripEndNotice={model.session.foundation.mapState.tripEndNotice}
        pickupBypassConfirmation={model.session.foundation.mapState.pickupBypassConfirmation}
        dismissPickupNotice={model.pickupActions.dismissPickupNotice}
        insets={model.session.foundation.data.insets}
        pickupNoticeCountdown={model.session.foundation.mapState.pickupNoticeCountdown}
      />

      {/* Modal de waypoint stylise */}
      <NavigationWaypointModal
        waypointModalVisible={model.session.foundation.mapState.waypointModalVisible}
        activeWaypoint={model.session.foundation.mapState.activeWaypoint}
        backgroundDisclosureVisible={model.session.foundation.mapState.backgroundDisclosureVisible}
        securityModalVisible={assistanceOrSecurityVisible}
        tripEndNotice={model.session.foundation.mapState.tripEndNotice}
        pickupNotice={model.session.foundation.mapState.pickupNotice}
        pickupBypassConfirmation={model.session.foundation.mapState.pickupBypassConfirmation}
        handleDismissWaypointModal={model.pickupActions.handleDismissWaypointModal}
        insets={model.session.foundation.data.insets}
        handleReportPassenger={model.pickupActions.handleReportPassenger}
      />

      {/* Panneau des passagers */}
      <NavigationPassengersModal
        passengersPanelVisible={model.session.foundation.mapState.passengersPanelVisible}
        backgroundDisclosureVisible={model.session.foundation.mapState.backgroundDisclosureVisible}
        securityModalVisible={assistanceOrSecurityVisible}
        tripEndNotice={model.session.foundation.mapState.tripEndNotice}
        pickupNotice={model.session.foundation.mapState.pickupNotice}
        pickupBypassConfirmation={model.session.foundation.mapState.pickupBypassConfirmation}
        waypointModalVisible={model.session.foundation.mapState.waypointModalVisible}
        setPassengersPanelVisible={model.session.foundation.mapState.setPassengersPanelVisible}
        insets={model.session.foundation.data.insets}
        passengerStats={model.passengerPresentation.passengerStats}
        waypoints={model.session.foundation.mapState.waypoints}
        currentWaypointIndex={model.session.foundation.mapState.currentWaypointIndex}
        waypointModalVisibleRef={model.session.foundation.refs.waypointModalVisibleRef}
        setActiveWaypoint={model.session.foundation.mapState.setActiveWaypoint}
        setWaypointModalVisible={model.session.foundation.mapState.setWaypointModalVisible}
        openReportForWaypoint={model.pickupActions.openReportForWaypoint}
      />
      <NavigationAssistanceModals tripId={model.session.foundation.data.tripId} assistance={assistance} role="driver" insets={model.session.foundation.data.insets}
        blocked={model.session.foundation.mapState.backgroundDisclosureVisible} />
    </View>
    </RideOverlayScope>
  );
}
