import type { Trip } from '@/types';
import { homeDepartureLabel } from '@/features/home/homeCardPresentation';
import { getDriverTripReservationCounts } from '@/features/home/homeDriverTripPriority';
import { placeName, RECENT_TRIPS_LIMIT } from '@/features/home/homeModel';
import type { DriverCategory } from '@/types/users';
import { homePriorityKeys } from '@/features/home/homePriorityDismissal';
import { HOME_DASHBOARD_COLORS, styles } from '@/features/home/HomeTripsSheet.styles';
import type { useHomeContext } from '@/hooks/home/useHomeContext';
import type { useHomeMapNavigation } from '@/hooks/home/useHomeMapNavigation';
import type { useHomePassengerActivity } from '@/hooks/home/useHomePassengerActivity';
import type { useHomePriorityDismissals } from '@/hooks/home/useHomePriorityDismissals';
import type { useHomeSheet } from '@/hooks/home/useHomeSheet';
import type { useHomeTripSelection } from '@/hooks/home/useHomeTripSelection';
import { getTripRequestCreateHref } from '@/utils/requestNavigation';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ScrollView, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { HomeDriverEarnings } from './HomeDriverEarnings';
import { DriverPauseReminder } from './DriverPauseReminder';
import { HomeSheetFrame } from './HomeSheetFrame';
import { HomeEntryStatus } from './HomeEntryStatus';
import { LocationAccessBanner } from '@/components/location/LocationAccessBanner';
import { HomeSheetLoadingState } from './HomeSheetLoadingState';
import { HomeSuggestionCard } from './HomeSuggestionCard';
import { SwipeableHomePriority } from './SwipeableHomePriority';
import type { HomeViewMode } from '@/hooks/home/useHomeViewMode';

type Props =
  Pick<ReturnType<typeof useHomeSheet>,
    'sheetBottomOffset' | 'sheetHeight' | 'onSheetLayout' | 'sheetSizing'
    | 'effectiveTripsSheetOpen' | 'toggleTripsSheet' | 'sheetTitle' | 'openSheetIndex'
    | 'sheetLoading' | 'sheetError' | 'sheetOffline'
    | 'refetchSheetContent' | 'sheetEmpty'>
  & Pick<ReturnType<typeof useHomeTripSelection>, 'isHomeSheetLockedRetracted' | 'latestTrips' | 'suggestionScopeLabel' | 'featuredPassengerTrip'>
  & Pick<ReturnType<typeof useHomeContext>, 'isDriver' | 'isScreenActive' | 'router'>
  & Pick<ReturnType<typeof useHomePassengerActivity>, 'availableDriverRequests' | 'bookedTripIds'>
  & Pick<ReturnType<typeof useHomePriorityDismissals>, 'dismissPriority' | 'hiddenHomePriorities'>
  & Pick<ReturnType<typeof useHomeMapNavigation>, 'openTripRequestDetail' | 'openTripDetail'>
  & { prioritiesEnabled: boolean; driverCategory?: DriverCategory | null; priorityContent?: React.ReactNode;
    driverId?: string; driverTrips?: readonly Trip[];
    nextPublication?: Trip | null; driverAccount?: boolean; onSelectMode: (mode: HomeViewMode) => void; onDriverSetup: () => void };

export const HomeTripsSheet = React.memo(function HomeTripsSheet({
  suggestionScopeLabel, sheetBottomOffset, sheetHeight, onSheetLayout, sheetSizing,
  effectiveTripsSheetOpen, toggleTripsSheet, isHomeSheetLockedRetracted, sheetTitle,
  openSheetIndex, isDriver, isScreenActive, driverCategory, priorityContent,
  dismissPriority, hiddenHomePriorities, prioritiesEnabled,
  availableDriverRequests, sheetLoading,
  sheetError, sheetOffline, refetchSheetContent, openTripRequestDetail, latestTrips, bookedTripIds,
  openTripDetail, router, featuredPassengerTrip,
  nextPublication, driverAccount = isDriver, driverId, driverTrips, onSelectMode, onDriverSetup,
}: Props) {
  const { fontScale } = useWindowDimensions();
  const showRequests = isDriver;
  const clientCount = availableDriverRequests.length;
  const countUnknown = !clientCount && (sheetOffline || sheetLoading || sheetError);
  const clientCountLabel = countUnknown ? '—' : clientCount >= RECENT_TRIPS_LIMIT ? `${RECENT_TRIPS_LIMIT}+` : String(clientCount);
  const suggestionTrip = latestTrips.find(trip => !bookedTripIds.has(trip.id))
    ?? latestTrips.find(trip => trip.id !== featuredPassengerTrip?.id);
  const featuredRequest = availableDriverRequests.find(
    request => !hiddenHomePriorities[homePriorityKeys.nearbyRequest(request)],
  );
  const hasSuggestion = showRequests ? Boolean(featuredRequest) : Boolean(suggestionTrip);

  return (
    <HomeSheetFrame sizing={sheetSizing} enabled={isScreenActive && !isHomeSheetLockedRetracted}
      onLayout={onSheetLayout} style={[styles.tripsSheet, { bottom: sheetBottomOffset, height: sheetHeight }]}>
      {effectiveTripsSheetOpen || sheetSizing?.dragging ? (
        <ScrollView style={styles.dashboardScroll} contentContainerStyle={styles.dashboardContent}
          showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <HomeEntryStatus />
          {priorityContent}
          <LocationAccessBanner active={isScreenActive} background={isDriver && driverAccount ? 'discovery' : undefined} />
          <View style={styles.roleLinks}>
            <TouchableOpacity style={[styles.roleLink, isDriver && styles.roleActive]} accessibilityRole="tab"
              accessibilityState={{ selected: Boolean(isDriver) }} accessibilityLabel="Accueil conducteur"
              accessibilityHint="Afficher la vue conducteur sans quitter l’accueil."
              onPress={() => onSelectMode('driver')}>
              <Text style={[styles.roleText, isDriver && styles.roleActiveText]}>Conducteur</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.roleLink, !isDriver && styles.roleActive]} accessibilityRole="tab"
              accessibilityState={{ selected: !isDriver }} accessibilityLabel="Accueil passager"
              accessibilityHint="Afficher la vue passager sans quitter l’accueil."
              onPress={() => onSelectMode('passenger')}>
              <Text style={[styles.roleText, !isDriver && styles.roleActiveText]}>Passager</Text>
            </TouchableOpacity>
          </View>
          {isDriver ? (
            <>
              {driverAccount && driverId && driverTrips && isScreenActive && !sheetOffline &&
                <DriverPauseReminder key={driverId} driverId={driverId} trips={driverTrips}
                  openTrip={id => router.push(`/trip/${id}`)} />}
              {driverCategory !== 'transport' && <TouchableOpacity activeOpacity={0.8} accessibilityRole="button" style={styles.publishButton}
                onPress={() => router.push('/publish')}>
                <Ionicons name="add" size={20} color="#FFFFFF" accessible={false} />
                <Text style={styles.publishButtonText}>Publier un trajet</Text>
              </TouchableOpacity>}
              {driverAccount && <View>
                <TouchableOpacity accessibilityRole="button" style={styles.publicationsLink}
                  onPress={() => router.push({ pathname: '/(tabs)/trips', params: { publications: String(Date.now()) } })}>
                  <Ionicons name="calendar-outline" size={19} color={HOME_DASHBOARD_COLORS.ink} accessible={false} />
                  <Text style={styles.publicationsTitle}>Mes trajets publiés</Text>
                  <Ionicons name="chevron-forward" size={18} color={HOME_DASHBOARD_COLORS.muted} accessible={false} />
                </TouchableOpacity>
                {nextPublication === null && driverCategory !== 'transport' &&
                  <Text style={styles.metricLabel}>Aucun départ prévu</Text>}
                {nextPublication && <TouchableOpacity accessibilityRole="button" style={styles.nextDeparture}
                  accessibilityHint="Ouvrir le détail du prochain départ."
                  onPress={() => router.push(`/trip/${nextPublication.id}`)}>
                  <Text numberOfLines={2} style={styles.publicationsRoute}>
                    {placeName(nextPublication.departure)} → {placeName(nextPublication.arrival)}
                  </Text>
                  <Text style={styles.metricLabel}>{homeDepartureLabel(nextPublication.departureTime)}
                    {Number.isFinite(nextPublication.availableSeats) ? ' · ' + nextPublication.availableSeats + ' pl. libres' : ''}
                    {nextPublication.reservationSummary || nextPublication.passengers?.length
                      ? ' · ' + getDriverTripReservationCounts(nextPublication).total + ' rés.' : ''}
                  </Text>
                </TouchableOpacity>}
              </View>}
              <View style={[styles.metricsRow, fontScale > 1.3 && styles.metricsStack]}>
                <TouchableOpacity activeOpacity={0.8} style={[styles.metricCard, fontScale > 1.3 && styles.stackedMetricCard]} accessibilityRole="button"
                  accessibilityLabel={countUnknown ? 'Voir les clients, nombre indisponible' : `${clientCountLabel} clients disponibles`}
                  onPress={driverAccount ? openSheetIndex : onDriverSetup}>
                  <Text style={styles.metricLabel}>Commandes proches</Text>
                  <Text style={styles.metricValue}>{clientCountLabel}</Text>
                </TouchableOpacity>
                <View style={[styles.metricDivider, fontScale > 1.3 && styles.metricDividerStack]} />
                {driverAccount ? <HomeDriverEarnings active={isScreenActive} stacked={fontScale > 1.3} onPress={() => router.push('/driver-earnings')} />
                  : <TouchableOpacity style={[styles.metricCard, fontScale > 1.3 && styles.stackedMetricCard]}
                    accessibilityRole="button" accessibilityLabel="Compléter mon profil conducteur" onPress={onDriverSetup}>
                    <Text style={styles.metricLabel}>Gains disponibles</Text>
                    <Text style={styles.metricValue}>—</Text>
                    <Text style={styles.metricHint}>Profil à compléter</Text>
                  </TouchableOpacity>}
              </View>
            </>
          ) : (
            <TouchableOpacity activeOpacity={0.8} accessibilityRole="button"
              accessibilityLabel="Où allez-vous ? Commander un trajet"
              accessibilityHint="Ouvre le choix de la destination."
              style={styles.searchBar} onPress={() => router.push(getTripRequestCreateHref({ entry: 'home' }))}>
              <View style={styles.searchIcon}>
                <Ionicons name="search" size={23} color={HOME_DASHBOARD_COLORS.orange} accessible={false} />
              </View>
              <View style={styles.searchCopy}>
                <Text style={styles.searchTitle}>Où allez-vous ?</Text>
                <Text style={styles.searchHint}>Commander un trajet</Text>
              </View>
              {fontScale <= 1.3 && <Ionicons name="arrow-forward" size={24} color="#FFFFFF" accessible={false} />}
            </TouchableOpacity>
          )}
          <View testID="home-discovery-actions" style={styles.feedSection}>
            <View style={styles.feedHeading}>
              <Text style={styles.feedTitle} accessibilityRole="header">
                {isDriver ? 'Clients' : 'Départs près de vous'}
              </Text>
              <TouchableOpacity style={styles.seeAllButton} activeOpacity={0.8}
                accessibilityRole="button" accessibilityLabel={showRequests ? 'Voir tous les clients' : 'Voir tous les trajets'}
                accessibilityHint={isDriver && !driverAccount ? 'Compléter votre profil pour accéder aux demandes.' : 'Ouvrir la liste complète.'}
                onPress={isDriver && !driverAccount ? onDriverSetup : openSheetIndex}>
                <Text style={styles.seeAllText}>Voir tout</Text>
                <Ionicons name="chevron-forward" size={16} color={HOME_DASHBOARD_COLORS.orange} accessible={false} />
              </TouchableOpacity>
            </View>
            {!isDriver && suggestionScopeLabel ? <Text style={styles.scopeLabel}>{suggestionScopeLabel}</Text> : null}
          </View>
          {sheetOffline && !hasSuggestion ? (
            <View style={styles.stateRow} accessibilityLiveRegion="polite">
              <Text style={styles.stateText}>{showRequests
                ? 'Connectez-vous à Internet pour voir les clients.'
                : 'Connectez-vous à Internet pour voir les trajets.'}</Text>
            </View>
          ) : null}
          {!sheetOffline && sheetLoading && !hasSuggestion ? <HomeSheetLoadingState active={isScreenActive} /> : null}
          {!sheetOffline && sheetError && !hasSuggestion ? (
            <View style={styles.stateRow}>
              <Text style={styles.stateText}>Chargement impossible.</Text>
              <TouchableOpacity style={styles.retryButton} onPress={refetchSheetContent} accessibilityRole="button">
                <Text style={styles.retryButtonText}>Réessayer</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {!sheetOffline && !sheetLoading && !sheetError && !hasSuggestion ? (
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}><Ionicons name={showRequests ? 'people-outline' : 'car-outline'} size={22} color={HOME_DASHBOARD_COLORS.rust} accessible={false} /></View>
              <View style={styles.emptyCopy}><Text style={styles.emptyTitle}>
                {showRequests
                  ? driverAccount ? 'Aucune commande à proximité' : 'Découvrez la vue conducteur'
                  : featuredPassengerTrip ? 'Votre réservation est sur la carte.' : 'Aucun trajet disponible pour le moment.'}
              </Text>
              {showRequests && <Text style={styles.emptyText}>{driverAccount
                ? 'Vous serez alerté lorsqu’une commande correspond à votre disponibilité.'
                : 'Complétez votre profil pour recevoir des demandes.'}</Text>}</View>
            </View>
          ) : null}
          {showRequests && featuredRequest ? (
            <SwipeableHomePriority priorityKey={homePriorityKeys.nearbyRequest(featuredRequest)}
              enabled={prioritiesEnabled} onDismiss={dismissPriority}>
              <HomeSuggestionCard kind="request" item={featuredRequest}
                onOpen={openTripRequestDetail} />
            </SwipeableHomePriority>
          ) : null}
          {!showRequests && suggestionTrip ? (
            <HomeSuggestionCard kind="trip" item={suggestionTrip} onOpen={openTripDetail} booked={bookedTripIds.has(suggestionTrip.id)} />
          ) : null}
        </ScrollView>
      ) : (
        <TouchableOpacity activeOpacity={0.8} accessibilityRole="button"
          accessibilityLabel={`Afficher ${sheetTitle.toLowerCase()}`}
          accessibilityState={{ expanded: false, disabled: isHomeSheetLockedRetracted }}
          style={styles.collapsedRow} onPress={toggleTripsSheet} disabled={isHomeSheetLockedRetracted}>
          <Text style={styles.collapsedTitle}>{sheetTitle}</Text>
          <Ionicons name="chevron-up" size={20} color={HOME_DASHBOARD_COLORS.rust} accessible={false} />
        </TouchableOpacity>
      )}
    </HomeSheetFrame>
  );
});
