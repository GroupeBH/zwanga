import { useTripsController } from '../../hooks/trips/useTripsController';
import { GuestRideEntry } from '@/features/guest-rides/GuestRideEntry';
import { TripsEditModal } from '../../features/trips/TripsEditModal';
import { TripsHeader } from '../../features/trips/TripsHeader';
import { styles } from '../../features/screen-styles/app/tabs/trips/index';
import LocationPickerModal from '@/components/LocationPickerModal';
import { TutorialOverlay } from '@/components/TutorialOverlay';
import { Colors } from '@/constants/styles';
import { useAppSelector } from '@/store/hooks';
import { selectIsDriverAccount } from '@/features/navigation/accountTabPolicy';
import { HistoryPaginationFooter } from '@/components/ui/HistoryPaginationFooter';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  RefreshControl,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { RideOverlayScope } from '@/features/navigation/RideOverlayProvider';
import { RideModal as Modal } from '@/features/navigation/RideModal';

export default function TripsScreen() {
  const focused = useIsFocused();
  const accountId = useAppSelector(state => state.auth.user?.id);
  const isDriver = useAppSelector(selectIsDriverAccount);
  return <RideOverlayScope scopeKey="my-trips" active={focused}>
    <TripsContent key={`${accountId}:${isDriver}`} />
  </RideOverlayScope>;
}

function TripsContent() {
  const model = useTripsController();
  const isDriver = useAppSelector(selectIsDriverAccount);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <TripsHeader
        mainTab={model.state.mainTab}
        subTab={model.state.subTab}
        searchQuery={model.state.searchQuery}
        onMainTabChange={model.state.setMainTab}
        onSubTabChange={model.state.setSubTab}
        onSearchChange={model.state.setSearchQuery}
        onPublish={isDriver ? () => model.state.router.push('/publish') : undefined}
        onEarnings={isDriver ? () => model.state.router.push('/driver-earnings') : undefined}
      />

      {model.list.isError && (
        <View style={styles.errorBanner}>
          <Ionicons name="warning" size={16} color={Colors.white} />
          <Text style={styles.errorText}>
            Impossible de charger les {model.state.mainTab === 'published' ? 'trajets' : 'réservations'}. Réessayez.
          </Text>
          <TouchableOpacity onPress={model.state.mainTab === 'published' ? model.state.refetchTrips : model.state.refetchBookings}>
            <Text style={styles.errorAction}>Rafraîchir</Text>
          </TouchableOpacity>
        </View>
      )}

      {model.state.feedback && (
        <TouchableOpacity
          style={[
            styles.feedbackBanner,
            model.state.feedback.type === 'success' ? styles.feedbackSuccess : styles.feedbackError,
          ]}
          onPress={() => model.state.setFeedback(null)}
        >
          <Ionicons
            name={model.state.feedback.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
            size={18}
            color={Colors.white}
          />
          <Text style={styles.feedbackText}>{model.state.feedback.message}</Text>
          <Ionicons name="close" size={16} color={Colors.white} />
        </TouchableOpacity>
      )}

      <FlatList
        style={styles.scrollView}
        contentContainerStyle={styles.scrollViewContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        data={model.list.showLoader ? [] : model.list.tripListData}
        renderItem={model.renderTripListItem}
        keyExtractor={(item) =>
          item.kind === 'published'
            ? `trip-${item.trip.id}`
            : `booking-${item.booking.id}`
        }
        initialNumToRender={5}
        maxToRenderPerBatch={5}
        updateCellsBatchingPeriod={50}
        windowSize={7}
        ListFooterComponent={model.state.feeds.history ? <HistoryPaginationFooter
          loaded={model.list.tripListData.length} hasMore={model.state.feeds.hasMore}
          loading={model.state.feeds.loadingMore} error={model.state.feeds.historyError}
          onLoad={model.state.feeds.loadMore} /> : null}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          <RefreshControl
            refreshing={model.state.isRefreshing || (model.list.isFetching && !model.state.feeds.loadingMore)}
            onRefresh={model.list.handleRefresh}
            tintColor={Colors.primary}
          />
        }
        ListHeaderComponent={
          <>
          <GuestRideEntry />
          {model.state.mainTab === 'published' ? (
            <TouchableOpacity
              style={styles.recurringHubCard}
              onPress={() => model.state.router.push('/recurring-trips')}
            >
              <View style={styles.recurringHubIcon}>
                <Ionicons name="repeat" size={20} color={Colors.white} />
              </View>
              <View style={styles.recurringHubContent}>
                <Text style={styles.recurringHubTitle}>Trajets réguliers</Text>
                <Text style={styles.recurringHubText}>
                  {model.state.recurringTemplates.length > 0
                    ? `${model.list.activeRecurringTemplates} actif(s), ${model.state.recurringTemplates.length} trajet(s) enregistré(s)`
                    : 'Publier automatiquement vos trajets habituels'}
                </Text>
              </View>
              <View style={styles.recurringHubAction}>
                <Text style={styles.recurringHubActionText}>Gérer</Text>
                <Ionicons name="chevron-forward" size={16} color={Colors.primary} />
              </View>
            </TouchableOpacity>
          ) : null}
          </>
        }
        ListEmptyComponent={
          model.list.showLoader ? (
            <View style={styles.loaderContainer}>
              <ActivityIndicator size="large" color={Colors.primary} />
              <Text style={styles.loaderText}>
                Chargement des {model.state.mainTab === 'published' ? 'trajets' : 'réservations'}...
              </Text>
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIcon}>
                <Ionicons
                  name={
                    model.list.normalizedSearchQuery
                      ? 'search-outline'
                      : model.state.mainTab === 'published'
                        ? 'car-outline'
                        : 'calendar-outline'
                  }
                  size={48}
                  color={Colors.gray[500]}
                />
              </View>
              <Text style={styles.emptyTitle}>
                {model.list.normalizedSearchQuery
                  ? 'Aucun résultat'
                  : model.state.mainTab === 'published'
                    ? 'Aucun trajet'
                    : 'Aucune réservation'}
              </Text>
              <Text style={styles.emptyText}>
                {model.list.normalizedSearchQuery
                  ? `Aucun trajet ne correspond à « ${model.state.searchQuery.trim()} ».`
                  : model.state.mainTab === 'published'
                    ? model.state.subTab === 'upcoming'
                      ? "Vous n'avez pas de trajet à venir"
                      : "Aucun trajet dans votre historique"
                    : model.state.subTab === 'upcoming'
                      ? "Vous n'avez pas de réservation à venir"
                      : "Aucune réservation dans votre historique"}
              </Text>
              {model.list.normalizedSearchQuery ? (
                <TouchableOpacity
                  style={styles.emptySecondaryButton}
                  onPress={() => model.state.setSearchQuery('')}
                >
                  <Text style={styles.emptySecondaryButtonText}>Effacer la recherche</Text>
                </TouchableOpacity>
              ) : model.state.mainTab === 'published' && model.state.subTab === 'upcoming' ? (
                <TouchableOpacity
                  style={styles.emptyButton}
                  onPress={() => model.state.router.push('/publish')}
                >
                  <Text style={styles.emptyButtonText}>Publier un trajet</Text>
                </TouchableOpacity>
              ) : !isDriver && !model.list.isError && model.state.subTab === 'upcoming' ? (
                <TouchableOpacity style={styles.emptyButton} accessibilityRole="button"
                  onPress={() => model.state.router.navigate('/(tabs)/explore')}>
                  <Text style={styles.emptyButtonText}>Rechercher un trajet</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )
        }
      />

      <TripsEditModal
        editReferences={model.state.editReferences}
        editDepartureSelection={model.state.editDepartureSelection}
        editArrivalSelection={model.state.editArrivalSelection}
        editingTrip={model.state.editingTrip}
        editModalSuspended={model.state.editModalSuspended}
        closeEditModal={model.editor.closeEditModal}
        editModalBottomPadding={model.editModalBottomPadding}
        editStep={model.state.editStep}
        swapEditRoutePoints={model.editor.swapEditRoutePoints}
        editRouteMode={model.state.editRouteMode}
        setEditRouteMode={model.state.setEditRouteMode}
        editDepartureManualAddress={model.state.editDepartureManualAddress}
        setEditDepartureManualAddress={model.state.setEditDepartureManualAddress}
        editArrivalManualAddress={model.state.editArrivalManualAddress}
        setEditArrivalManualAddress={model.state.setEditArrivalManualAddress}
        handleContinueEditTrip={model.editor.handleContinueEditTrip}
        openEditRoutePicker={model.editor.openEditRoutePicker}
        editDepartureDisplay={model.editDepartureDisplay}
        editArrivalDisplay={model.editArrivalDisplay}
        vehiclesLoading={model.state.vehiclesLoading}
        activeUserVehicles={model.state.activeUserVehicles}
        editVehicleId={model.state.editVehicleId}
        setEditVehicleId={model.state.setEditVehicleId}
        editSeats={model.state.editSeats}
        setEditSeats={model.state.setEditSeats}
        editPrice={model.state.editPrice}
        setEditPrice={model.state.setEditPrice}
        openDateOrTimePicker={model.schedule.openDateOrTimePicker}
        formattedEditDate={model.formattedEditDate}
        formattedEditTime={model.formattedEditTime}
        iosPickerMode={model.state.iosPickerMode}
        getEditBaseDate={model.schedule.getEditBaseDate}
        handleIosPickerChange={model.schedule.handleIosPickerChange}
        closeIosPicker={model.schedule.closeIosPicker}
        handleBackToEditRoute={model.editor.handleBackToEditRoute}
        handleSaveTrip={model.actions.handleSaveTrip}
        isSavingTrip={model.state.isSavingTrip}
      />

      <LocationPickerModal
        visible={model.state.editRoutePickerTarget !== null}
        title={model.state.editRoutePickerTarget === 'departure' ? 'Choisir le départ' : "Choisir l'arrivée"}
        initialLocation={
          model.state.editRoutePickerTarget === 'departure' ? model.state.editDepartureSelection : model.state.editArrivalSelection
        }
        autoLocateOnOpen={false}
        onClose={model.editor.restoreEditModalAfterPicker}
        onSelect={(location) => {
          const target = model.state.editRoutePickerTarget;
          model.state.setEditRouteMode('map');
          if (target === 'departure') {
            model.state.editReferences.clearIfLocationChanged(target, location, model.state.editDepartureSelection);
            model.state.setEditDepartureSelection(location);
            model.state.setEditDepartureManualAddress(location.title || location.address);
          } else if (target === 'arrival') {
            model.state.editReferences.clearIfLocationChanged(target, location, model.state.editArrivalSelection);
            model.state.setEditArrivalSelection(location);
            model.state.setEditArrivalManualAddress(location.title || location.address);
          }
          model.editor.restoreEditModalAfterPicker();
        }}
      />

      <Modal transparent animationType="fade" visible={Boolean(model.state.deleteTarget)} onRequestClose={model.closeDeleteModal}>
        <View style={styles.confirmOverlay}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIcon}>
              <Ionicons name="trash" size={28} color={Colors.danger} />
            </View>
            <Text style={styles.confirmTitle}>Supprimer ce trajet ?</Text>
            <Text style={styles.confirmText}>
              Cette action est irréversible. Les passagers seront informés de l&apos;annulation.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalButtonSecondary]}
                onPress={model.closeDeleteModal}
              >
                <Text style={styles.modalButtonSecondaryText}>Annuler</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.modalButtonPrimary,
                  styles.modalButtonDanger,
                  { marginRight: 0 },
                ]}
                onPress={model.actions.handleConfirmDelete}
                disabled={model.state.isDeletingTrip}
              >
                {model.state.isDeletingTrip ? (
                  <ActivityIndicator color={Colors.white} />
                ) : (
                  <Text style={styles.modalButtonPrimaryText}>Supprimer</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <TutorialOverlay
        visible={model.state.tripsGuideVisible}
        title="Gérez vos trajets"
        message={isDriver ? 'Retrouvez vos trajets publiés, modifiez-les ou publiez un nouveau trajet depuis ce tableau de bord.'
          : 'Retrouvez vos réservations à venir et l’historique de vos trajets.'}
        onDismiss={model.dismissTripsGuide}
      />
    </SafeAreaView>
  );
}
