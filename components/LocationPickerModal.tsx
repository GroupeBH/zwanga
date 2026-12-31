import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { FormModal as Modal } from '@/components/forms/FormLayout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import { useGetLandmarksQuery } from '@/store/api/googleMapsApi';
import { useGetFavoriteLocationsQuery } from '@/store/api/userApi';
import { useLocationPicker } from '@/hooks/location-picker/useLocationPicker';
import { LocationPickerMap } from '@/components/location-picker/LocationPickerMap';
import { pointSelection, readableSelection, type MapLocationSelection, type PickerCoordinate } from '@/features/location-picker/locationPickerModel';
import { MAJOR_CITIES } from '@/utils/places/searchModel';
import { styles } from '@/features/location-picker/LocationPicker.styles';
import { LocationRecoveryAction } from '@/components/location/LocationRecoveryAction';
import { locationAccessMessage } from '@/features/location-picker/locationAccessMessage';

export type { MapLocationSelection } from '@/features/location-picker/locationPickerModel';
type Props = {
  visible: boolean; title?: string; initialLocation?: MapLocationSelection | null;
  onClose: () => void; onSelect: (location: MapLocationSelection) => void | boolean; active?: boolean;
  onDismiss?: () => void; confirmLabel?: string; focusSearchOnOpen?: boolean;
  contextLabel?: string; compact?: boolean;
  routeCoordinates?: PickerCoordinate[]; pickupLimitMeters?: number; restrictToRoute?: boolean; autoLocateOnOpen?: boolean; initialSearchQuery?: string;
  routeStatus?: 'loading' | 'ready' | 'unavailable'; onRetryRoute?: () => void;
};

export default function LocationPickerModal(props: Props) {
  const [shown, setShown] = useState(false);
  useEffect(() => { if (!props.visible) setShown(false); }, [props.visible]);
  return (
    <Modal visible={props.visible} animationType="slide" presentationStyle="fullScreen" statusBarTranslucent onShow={() => setShown(true)} onRequestClose={props.onClose} onDismiss={props.onDismiss}>
      {props.visible && <LocationPickerContent {...props} mapEnabled={shown} />}
    </Modal>
  );
}

/** Also usable directly in a form: no modal transition or intermediary screen is required. */
export function LocationPickerContent({ mapEnabled, title = 'Choisir un lieu', restrictToRoute = false, ...props }: Props & { mapEnabled: boolean }) {
  const insets = useSafeAreaInsets();
  const picker = useLocationPicker({ ...props,
    routeCoordinates: props.routeStatus && props.routeStatus !== 'ready' ? undefined : props.routeCoordinates,
  });
  const searchInput = useRef<TextInput>(null);
  const focusedOnce = useRef(false);
  useEffect(() => {
    if (!mapEnabled || !props.focusSearchOnOpen || focusedOnce.current) return;
    focusedOnce.current = true;
    searchInput.current?.focus();
  }, [mapEnabled, props.focusSearchOnOpen]);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const { data: favorites } = useGetFavoriteLocationsQuery();
  const { latitude, longitude } = picker.selection;
  const city = Object.entries(MAJOR_CITIES).find(([, { bbox }]) =>
    latitude >= bbox.minLat && latitude <= bbox.maxLat && longitude >= bbox.minLng && longitude <= bbox.maxLng)?.[0];
  const { currentData: landmarks } = useGetLandmarksQuery({ city, limit: 6 }, { skip: !city });
  const favoriteRows = useMemo(() => (favorites ?? []).map(favorite => ({
    id: favorite.id, ...readableSelection({ title: favorite.name, address: favorite.address, ...favorite.coordinates }),
  })), [favorites]);
  const { choose } = picker;
  const onMapPress = useCallback((point: PickerCoordinate) => choose(pointSelection(point), true), [choose]);
  const busy = picker.resolving || picker.locating;
  const pickup = props.pickupLimitMeters !== undefined;
  const routeUnavailable = props.routeStatus === 'unavailable' || (pickup && props.routeStatus === 'ready' && picker.route.length < 2);
  const routeBlocked = props.routeStatus === 'loading' || routeUnavailable;
  const confirmDisabled = props.active === false || busy || picker.addressLoading || picker.panning || picker.searchOpen || picker.needsMapPoint || routeBlocked;
  const panelOpen = picker.searchOpen || favoritesOpen;
  const progress = picker.searchOpen || picker.panning ? null : picker.locating ? 'Localisation en cours…'
    : picker.resolving || picker.addressLoading ? 'Recherche de l’adresse…' : null;
  const pointOnly = picker.addressUnavailable && !progress && !picker.panning;
  const failedSearch = picker.searchOpen && picker.needsMapPoint && (picker.searchNotice || picker.notice);
  const placingPoint = Boolean(!panelOpen && picker.needsMapPoint && !busy);
  const notice = picker.recovery.issue ? locationAccessMessage(picker.recovery.issue) : failedSearch ? null : picker.notice;
  const showSearchFavorites = !failedSearch && props.focusSearchOnOpen && picker.searchOpen && picker.query.trim().length < 3;
  const rows: { id: string; title: string; address: string; onPress: () => void }[] = picker.searchOpen && !showSearchFavorites
    ? picker.suggestions.map(item => ({ id: item.id, title: item.name, address: item.fullAddress, onPress: () => void picker.resolvePlace(item) }))
    : favoriteRows.map(item => ({ ...item, onPress: () => { setFavoritesOpen(false); picker.selectSuggestion(item); } }));

  return (
    <KeyboardAvoidingView style={[styles.container, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={[styles.header, props.compact && styles.compactHeader]}>
        <View style={styles.heading}>
          <Text style={styles.title} numberOfLines={2}>{title}</Text>
          {props.contextLabel && <Text style={styles.subtitle} numberOfLines={2}>{props.contextLabel}</Text>}
          {!picker.searchOpen && !placingPoint && !props.contextLabel && <Text style={styles.subtitle}>Touchez la carte pour ajuster.</Text>}
        </View>
        <TouchableOpacity style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Fermer le choix du lieu" onPress={picker.close}>
          <Ionicons name="close" size={23} color={Colors.gray[800]} />
        </TouchableOpacity>
      </View>

      <View style={[styles.search, picker.searchOpen && styles.searchFocused]}>
        <Ionicons name="search-outline" size={20} color={Colors.gray[600]} />
        <TextInput
          ref={searchInput}
          style={styles.input} value={picker.query} placeholder="Adresse, quartier, référence…" placeholderTextColor={Colors.gray[600]}
          accessibilityLabel="Rechercher une adresse, un quartier ou une référence"
          onChangeText={picker.setQuery} onFocus={() => { setFavoritesOpen(false); picker.openSearch(); }}
          onSubmitEditing={() => { if (picker.query.trim().length >= 3) void picker.resolvePlace(picker.query.trim()); }}
          returnKeyType="search" autoCorrect={false} autoComplete="off" maxLength={256}
        />
        {picker.searching ? <ActivityIndicator size="small" color={Colors.primary} /> : null}
        {picker.query.length > 0 && <TouchableOpacity style={styles.clearButton} accessibilityRole="button" accessibilityLabel="Effacer la recherche" onPress={() => picker.setQuery('')}>
          <Ionicons name="close-circle" size={20} color={Colors.gray[600]} />
        </TouchableOpacity>}
      </View>

      {!picker.searchOpen && !placingPoint && <View style={styles.shortcuts}>
        <TouchableOpacity style={[styles.shortcut, favoritesOpen && styles.shortcutSelected]} accessibilityRole="button" accessibilityState={{ expanded: favoritesOpen }} onPress={() => { picker.closeSearch(); setFavoritesOpen(value => !value); }}>
          <Ionicons name="star-outline" size={17} color={Colors.primaryDark} /><Text style={styles.shortcutText}>Favoris</Text>
        </TouchableOpacity>
        <View style={styles.shortcutDivider} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.landmarks}>
          {(landmarks ?? []).map(landmark => <TouchableOpacity key={landmark.id} style={styles.landmark} accessibilityRole="button" onPress={() => { setFavoritesOpen(false); void picker.selectLandmark(landmark); }}>
            <Text style={styles.landmarkText} numberOfLines={1}>{landmark.name}</Text>
          </TouchableOpacity>)}
          {!landmarks?.length && <Text style={styles.shortcutsHint}>Vos lieux enregistrés</Text>}
        </ScrollView>
      </View>}

      <View style={styles.workspace} testID="location-picker-workspace">
        <LocationPickerMap enabled={mapEnabled && !(pickup && props.routeStatus === 'loading')} target={picker.cameraTarget} route={picker.route} restrictToRoute={restrictToRoute}
          guidePoint={placingPoint} adjusting={placingPoint && picker.panning}
          preserveRouteGeometry={props.routeStatus === 'ready'}
          onPanStart={picker.startPanning} onSettle={picker.settleMap} onPress={onMapPress} />
        {!panelOpen && <TouchableOpacity style={styles.locate} accessibilityRole="button" accessibilityLabel="Utiliser ma position actuelle" accessibilityState={{ busy: picker.locating, disabled: picker.locating }} disabled={picker.locating} onPress={() => void picker.locate()}>
          {picker.locating ? <ActivityIndicator color={Colors.primary} size="small" /> : <Ionicons name="locate-outline" color={Colors.primaryDark} size={22} />}
          <Text style={styles.locateText}>Ma position</Text>
        </TouchableOpacity>}
        {panelOpen && <View style={styles.results}>
          {failedSearch ? <View style={styles.mapFallback} testID="location-map-fallback">
            <Text style={styles.fallbackStatus} accessibilityLiveRegion="polite">{failedSearch}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Choisir sur la carte"
              disabled={props.active === false} style={styles.mapChoice} onPress={picker.chooseOnMap}>
              <Ionicons name="map-outline" size={20} color={Colors.white} />
              <Text style={styles.mapChoiceText}>Choisir sur la carte</Text>
              <Ionicons name="arrow-down" size={18} color={Colors.white} />
            </TouchableOpacity>
          </View> : <View style={styles.resultsHeader}>
            <Text style={styles.resultsHeading}>{picker.searchOpen && !showSearchFavorites ? 'Résultats de recherche' : 'Mes lieux favoris'}</Text>
            <TouchableOpacity style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Revenir à la carte" onPress={() => { picker.closeSearch(); setFavoritesOpen(false); }}><Ionicons name="map-outline" size={20} color={Colors.primaryDark} /></TouchableOpacity>
          </View>}
          {(!failedSearch || rows.length > 0) && <FlatList
            data={rows} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            initialNumToRender={5} maxToRenderPerBatch={5} windowSize={3}
            renderItem={({ item }) => <TouchableOpacity style={styles.resultRow} accessibilityRole="button" onPress={item.onPress}>
              <Ionicons name={picker.searchOpen && !showSearchFavorites ? 'location-outline' : 'star-outline'} size={19} color={Colors.gray[600]} />
              <View style={styles.resultCopy}><Text style={styles.resultTitle} numberOfLines={1}>{item.title}</Text><Text style={styles.resultAddress} numberOfLines={2}>{item.address}</Text></View>
              <Ionicons name="arrow-up-outline" size={18} color={Colors.gray[500]} style={styles.resultArrow} />
            </TouchableOpacity>}
            ListEmptyComponent={<Text style={styles.empty}>{picker.searchOpen
              ? picker.searching ? 'Recherche en cours…' : picker.searchNotice || 'Saisissez au moins 3 caractères pour rechercher un lieu.'
              : 'Aucun favori pour le moment. Vos lieux enregistrés apparaîtront ici.'}</Text>}
          />}
        </View>}
      </View>

      <View style={[styles.footer, props.compact && styles.compactFooter, { paddingBottom: Math.max(insets.bottom, 12) },
        (failedSearch || placingPoint) && !routeBlocked && !notice && styles.guideFooter]} testID="location-picker-footer">
        {routeBlocked && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {props.routeStatus === 'loading' && <ActivityIndicator size="small" color={Colors.primary} />}
          <Text style={[styles.notice, { flex: 1 }]} accessibilityLiveRegion="polite">
            {props.routeStatus === 'loading' ? 'Chargement de l’itinéraire routier…' : 'Tracé indisponible. Rechargez-le pour choisir votre point.'}
          </Text>
          {routeUnavailable && props.onRetryRoute && <TouchableOpacity
            accessibilityRole="button" accessibilityLabel="Réessayer le chargement de l’itinéraire" onPress={props.onRetryRoute}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}>
            <Text style={styles.locateText}>Réessayer</Text>
          </TouchableOpacity>}
        </View>}
        {notice && <Text style={styles.notice} accessibilityLiveRegion="polite">{notice}</Text>}
        <LocationRecoveryAction recovery={picker.recovery} />
        {!picker.searchOpen && !picker.needsMapPoint && !(pickup && routeBlocked) && <View style={[styles.selection, props.compact && styles.compactSelection]}>
          <View style={styles.selectionIcon}><Ionicons name="location" size={23} color={Colors.primary} /></View>
          <View style={styles.selectionCopy}>
            {!props.compact && <Text style={styles.selectionLabel}>{picker.panning ? 'AJUSTEZ LE POINT'
              : picker.suggestedPickup ? 'POINT PROPOSÉ SUR LE TRAJET' : progress || pointOnly ? 'SUR LA CARTE' : 'LIEU SÉLECTIONNÉ'}</Text>}
            <Text style={styles.selectionTitle} numberOfLines={1}>{busy ? picker.locating ? 'Ma position' : 'Lieu recherché'
              : picker.addressLoading ? 'Repère placé' : pointOnly ? 'Adresse introuvable' : picker.selection.title}</Text>
            <Text style={styles.selectionAddress} numberOfLines={1}>{progress ? 'Vous pouvez déplacer la carte.'
              : pointOnly ? 'Vous pouvez utiliser le point indiqué.' : picker.selection.address}</Text>
          </View>
        </View>}
        {progress && <View style={[styles.confirm, styles.addressProgress]} accessible accessibilityRole="progressbar"
          accessibilityLabel={progress} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}>
          <ActivityIndicator size="small" color={Colors.white} />
          <Text style={styles.confirmText}>{progress}</Text>
        </View>}
        {!progress && !failedSearch && !placingPoint && <TouchableOpacity style={[styles.confirm, confirmDisabled && styles.confirmDisabled]} accessibilityRole="button" accessibilityState={{ disabled: confirmDisabled }} disabled={confirmDisabled} onPress={picker.confirm}>
          <Text style={styles.confirmText}>{routeBlocked ? 'Itinéraire requis' : picker.searchOpen ? 'Choisissez un résultat' : picker.panning ? 'Relâchez la carte' : pointOnly ? 'Utiliser ce point' : props.confirmLabel ?? 'Utiliser ce lieu'}</Text><Ionicons name="checkmark" size={21} color={Colors.white} />
        </TouchableOpacity>}
      </View>
    </KeyboardAvoidingView>
  );
}
