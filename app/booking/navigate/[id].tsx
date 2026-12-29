import { usePassengerNavigationController } from '../../../hooks/passenger-navigation/usePassengerNavigationController';
import { GuestRideMonitor } from '@/features/passenger-navigation/GuestRideMonitor';
import { PassengerNavigationMap } from '../../../features/passenger-navigation/PassengerNavigationMap';
import { PassengerNavigationInfoCard } from '../../../features/passenger-navigation/PassengerNavigationInfoCard';
import { PassengerNavigationHeader } from '@/features/passenger-navigation/PassengerNavigationHeader';
import { PassengerMapControls } from '@/features/passenger-navigation/PassengerMapControls';
import { NavigationAssistanceModals } from '@/features/navigation/NavigationAssistanceModals';
import { useNavigationAssistance } from '@/hooks/navigation/useNavigationAssistance';
import { styles } from '../../../features/screen-styles/app/booking/navigate/detail/index';
import { Colors, Spacing } from '@/constants/styles';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, StatusBar, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { RideModal as Modal } from '@/features/navigation/RideModal';
import { RideOverlayScope } from '@/features/navigation/RideOverlayProvider';
import { RideActionResult } from '@/features/ride-recovery/RideActionResult';
import { PickupVehicleDetails } from '@/features/navigation/PickupVehicleDetails';
import { NavigationLoading } from '@/features/navigation/NavigationLoading';
import { useMainScreenReady } from '@/hooks/useMainScreenReady';
import { LocationAccessBanner } from '@/components/location/LocationAccessBanner';
import { PassengerNavigationUnavailable } from '@/features/passenger-navigation/PassengerNavigationUnavailable';

export default function PassengerNavigationScreen() {
  const { height } = useWindowDimensions();
  const model = usePassengerNavigationController();
  const reportLayout = useMainScreenReady(model.data.isScreenActive && Boolean(model.data.booking && model.data.trip), 'passenger_navigation');
  const assistance = useNavigationAssistance({ role: 'passenger', trip: model.data.trip,
    booking: model.data.booking, isScreenActive: model.data.isScreenActive && !model.data.booking?.isGuestRide });

  // Loading
  if (model.data.availability.loading) {
    return <NavigationLoading onExit={model.state.navigateBackSafely} />;
  }

  if (model.data.availability.feedback) {
    return <PassengerNavigationUnavailable feedback={model.data.availability.feedback}
      busy={model.data.bookingFetching || model.data.tripFetching} online={model.data.isOnline} active={model.data.isScreenActive}
      onRetry={() => { void model.data.refetchBooking(); if (model.data.tripId) void model.data.refetchTrip(); }}
      onHome={model.state.navigateHomeSafely} onBookings={model.state.navigateBookingsSafely} />;
  }
  if (!model.data.booking || !model.data.trip) return <NavigationLoading onExit={model.state.navigateBackSafely} />;
  if (model.data.booking.isGuestRide) {
    return <GuestRideMonitor key={model.data.bookingId} model={model} onLayout={reportLayout} />;
  }

  return (
    <RideOverlayScope scopeKey={`passenger:${model.data.bookingId}`} active={model.data.isScreenActive}>
    <RideActionResult actor="passenger" tripId={model.data.tripId} bookingId={model.data.bookingId} active={model.data.isScreenActive} />
    <View style={styles.container} onLayout={reportLayout}>
      <StatusBar barStyle="dark-content" translucent backgroundColor="transparent" />
      <ScrollView style={{ maxHeight: height * 0.4, flexGrow: 0 }} showsVerticalScrollIndicator>
        <PassengerNavigationHeader model={model} assistance={assistance} />
        <LocationAccessBanner active={model.data.isScreenActive && !model.context.hasPassengerDroppedOff &&
          !['completed', 'cancelled'].includes(model.data.trip.status)} background="ride" />
      </ScrollView>
      
      {/* Carte */}
      <View style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
      {model.state.isNavigationMapReady ? (
        <PassengerNavigationMap
          state={model.state}
          camera={model.camera}
          context={model.context}
          handleTrackingMarkerReady={model.handleTrackingMarkerReady}
          driverCamera={model.driverCamera}
          data={model.data}
          coordinates={model.coordinates}
          presentation={model.presentation}
        />
      ) : (
        <View style={styles.map}>
          <NavigationLoading compact label="Préparation de la carte" />
        </View>
      )}

      {model.presentation.canToggleRouteSegments && (
        <View style={[styles.segmentToggle, { top: 8, right: undefined, left: Math.max(model.data.insets.left, Spacing.md) }]}>
          <TouchableOpacity
            style={[
              styles.segmentToggleButton,
              model.state.activeRouteSegment === 'route' && styles.segmentToggleButtonActive,
            ]}
            onPress={() => model.state.setActiveRouteSegment('route')}
            activeOpacity={0.85}
          >
            <Ionicons
              name="git-branch-outline"
              size={15}
              color={model.state.activeRouteSegment === 'route' ? Colors.white : Colors.primaryDark}
            />
            <Text
              style={[
                styles.segmentToggleText,
                model.state.activeRouteSegment === 'route' && styles.segmentToggleTextActive,
              ]}
            >
              Trajet
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.segmentToggleButton,
              model.state.activeRouteSegment === 'pickup' && styles.segmentToggleButtonPickupActive,
            ]}
            onPress={() => model.state.setActiveRouteSegment('pickup')}
            activeOpacity={0.85}
          >
            <Ionicons
              name="person-outline"
              size={15}
              color={model.state.activeRouteSegment === 'pickup' ? Colors.white : Colors.infoDark}
            />
            <Text
              style={[
                styles.segmentToggleText,
                model.state.activeRouteSegment === 'pickup' && styles.segmentToggleTextActive,
              ]}
            >
              Rendez-vous
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <PassengerMapControls model={model} />
      </View>

      {/* Info Card */}
      {!model.state.isMapExpanded && (
      <PassengerNavigationInfoCard
        key={model.data.bookingId}
        data={model.data}
        state={model.state}
        presentation={model.presentation}
        interruption={model.interruption}
        tripActions={model.tripActions}
        pickupEstimate={model.pickupEstimate}
        onContact={assistance.openContacts}
        contactDisabled={!assistance.enabled}
        overlayOpen={assistance.isOpen || Boolean(model.state.pickupNotice)}
      />
      )}

      <Modal
        visible={Boolean(model.state.pickupNotice) && !model.context.hasPassengerDroppedOff && !assistance.isOpen}
        transparent
        animationType="slide"
        onRequestClose={() => model.state.setPickupNotice(null)}
      >
        <View style={styles.arrivalModalOverlay}>
          <View
            style={[
              styles.arrivalModalContent,
              { paddingBottom: Math.max(model.data.insets.bottom, Spacing.lg) + Spacing.md },
            ]}
          >
            <View style={styles.arrivalModalHandle} />
            <View
              style={[
                styles.arrivalModalIcon,
                { backgroundColor: model.presentation.pickupNoticeAccent },
              ]}
            >
              <Ionicons
                name={model.presentation.pickupNoticeIcon}
                size={30}
                color={Colors.white}
              />
            </View>
            <Text style={styles.arrivalModalTitle}>
              {model.presentation.pickupNoticeTitle}
            </Text>
            <Text style={styles.arrivalModalText}>
              {model.presentation.pickupNoticeText}
            </Text>
            <PickupVehicleDetails trip={model.data.trip ?? model.data.booking.trip} />
            <View style={styles.arrivalModalAddressRow}>
              <Ionicons name="location" size={18} color={Colors.primary} />
              <Text style={styles.arrivalModalAddress} numberOfLines={2}>
                {model.data.booking.passengerOrigin || model.data.trip.departure.address}
              </Text>
            </View>
            {model.state.pickupNoticeCountdown !== null && (
              <View style={styles.arrivalModalGpsStatus}>
                <Ionicons name="timer" size={18} color={Colors.secondary} />
                <Text style={[styles.arrivalModalGpsStatusText, { color: Colors.secondary }]}>
                  {model.state.pickupNoticeCountdown > 0
                    ? `Temps restant ${Math.floor(model.state.pickupNoticeCountdown / 60)
                        .toString()
                        .padStart(2, '0')}:${(model.state.pickupNoticeCountdown % 60)
                        .toString()
                        .padStart(2, '0')}`
                    : 'Le délai est écoulé'}
                </Text>
              </View>
            )}
            <Text style={styles.arrivalModalHint}>
              Gardez la localisation active pendant le trajet.
            </Text>
            <View style={styles.arrivalModalActions}>
              <TouchableOpacity
                style={styles.arrivalModalLaterButton}
                onPress={() => model.state.setPickupNotice(null)}
              >
                <Text style={styles.arrivalModalLaterButtonText}>Fermer</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <NavigationAssistanceModals tripId={model.data.tripId} bookingId={model.data.bookingId} assistance={assistance} role="passenger" insets={model.data.insets} />
    </View>
    </RideOverlayScope>
  );
}
