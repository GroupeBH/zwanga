import React, { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
import MapView, { Marker } from 'react-native-maps';
import { RoutePointMarker } from '@/components/maps/RoutePointMarker';
import { HOME_MAP_PROVIDER, IS_ANDROID, USER_LOCATION_MARKER_ANCHOR } from '@/features/home/homeMapPolicy';
import { HOME_MAP_PADDING, HOME_MAP_STYLE } from '@/features/home/homeMapAppearance';
import { styles } from '@/features/home/HomeMap.styles';
import type { useHomeLocation } from '@/hooks/home/useHomeLocation';
import type { useHomeMap } from '@/hooks/home/useHomeMap';
import type { useHomeMapNavigation } from '@/hooks/home/useHomeMapNavigation';
import type { useHomeUserLocation } from '@/hooks/home/useHomeUserLocation';
import type { useHomeSheet } from '@/hooks/home/useHomeSheet';
import type { HomeMapMarker } from '@/features/home/homeMapMarkers';
import type { useHomeRequestPickup } from '@/hooks/home/useHomeRequestPickup';
import { acceptedCoursePoints, type HomeAcceptedDriverCourse } from '@/features/home/homeAcceptedDriverCourse';
import { HomeUserLocationOverlay } from './HomeUserLocationOverlay';

const positionImage = require('@/assets/images/map-markers/home-position-dot.png');

type Props =
  Pick<ReturnType<typeof useHomeMapNavigation>, 'shouldRenderHomeMap'>
  & Pick<ReturnType<typeof useHomeMap>, 'mapRef' | 'mapRegion'>
  & Pick<ReturnType<typeof useHomeSheet>, 'mapBottomOffset'>
  & Pick<ReturnType<typeof useHomeUserLocation>, 'userLocationMarker' | 'userLocationMarkerRef' | 'showUserLocationCallout' | 'hideUserLocationCallout'>
  & Pick<ReturnType<typeof useHomeLocation>, 'liveUserCoordinate'>
  & { homeMapPadding?: typeof HOME_MAP_PADDING; showLocationLegend?: boolean;
    markers?: HomeMapMarker[]; markerSummary?: string | null; onMarkerPress?: (marker: HomeMapMarker) => void;
    onReady?: () => void; pickupModel?: ReturnType<typeof useHomeRequestPickup>['pickupModel'];
    acceptedDriverCourse?: HomeAcceptedDriverCourse | null };

const NO_MARKERS: HomeMapMarker[] = [];

// On iOS, inserting ahead of an existing annotation can defer its native mount.
// Keep only the keys. Positions, labels and callbacks must come from this render.
function useHomeMapPinOrder(pins: React.ReactElement[]) {
  const [order, setOrder] = useState(() => Platform.OS === 'ios' ? pins.map(pin => pin.key) : []);
  if (Platform.OS !== 'ios' || (pins.length === order.length && pins.every((pin, i) => pin.key === order[i]))) {
    return pins;
  }
  const pending = new Map(pins.map(pin => [pin.key, pin]));
  const ordered: React.ReactElement[] = [];
  for (const key of order) {
    const pin = pending.get(key);
    if (pin) {
      ordered.push(pin);
      pending.delete(key);
    }
  }
  // Adjust before mounting, only when membership changes. Reordering the feed
  // or receiving a GPS fix for an existing pin needs no state update.
  if (pending.size || ordered.length !== order.length) {
    ordered.push(...pending.values());
    setOrder(ordered.map(pin => pin.key));
  }
  return ordered;
}

// The user's location plus public departure points already listed on Home.
// Static native markers, with a custom information bubble for the own location.
// Private pickup positions come from the participant-only endpoint.
export const HomeMap = React.memo(function HomeMap({
  shouldRenderHomeMap, mapRef, mapRegion, mapBottomOffset,
  userLocationMarker, liveUserCoordinate, userLocationMarkerRef, showUserLocationCallout, hideUserLocationCallout,
  homeMapPadding = HOME_MAP_PADDING,
  showLocationLegend = true,
  markers = NO_MARKERS, markerSummary = null, onMarkerPress, onReady, pickupModel, acceptedDriverCourse,
}: Props) {
  const coursePoints = acceptedCoursePoints(acceptedDriverCourse);
  const coordinate = normalizeTripMapCoordinate(liveUserCoordinate?.latitude, liveUserCoordinate?.longitude)
    ?? normalizeTripMapCoordinate(userLocationMarker?.coordinate.latitude, userLocationMarker?.coordinate.longitude);
  const pins: React.ReactElement[] = [];
  if (shouldRenderHomeMap) {
    if (coordinate) pins.push(
      <Marker key="home-user-location" identifier="home-user-location" coordinate={coordinate}
        image={positionImage}
        anchor={USER_LOCATION_MARKER_ANCHOR} accessibilityLabel={`Ma position. ${userLocationMarker?.address || ''}`}
        onPress={showUserLocationCallout} stopPropagation
        tracksViewChanges={false} zIndex={10} />
    );
    if (pickupModel?.pickupPosition) pins.push(
      <RoutePointMarker key="home-request-pickup-point" kind="departure" identifier="home-request-pickup-point"
        coordinate={pickupModel.pickupPosition} title="Votre point de récupération" />
    );
    if (pickupModel?.driverPosition) pins.push(
      <Marker key="home-request-driver" identifier="home-request-driver" coordinate={pickupModel.driverPosition}
        title={pickupModel.person.name} description="Position récente de votre conducteur"
        pinColor="#E8490C" tracksViewChanges={false} zIndex={6} />
    );
    if (coursePoints.departure) pins.push(
      <RoutePointMarker key="home-accepted-course-departure" kind="departure" identifier="home-accepted-course-departure"
        coordinate={coursePoints.departure} title="Départ du passager" />
    );
    if (coursePoints.arrival) pins.push(
      <RoutePointMarker key="home-accepted-course-arrival" kind="arrival" identifier="home-accepted-course-arrival"
        coordinate={coursePoints.arrival} title="Arrivée du passager" />
    );
    for (const marker of markers) pins.push(
      <Marker key={marker.key} identifier={marker.key} coordinate={marker.coordinate}
        image={marker.image} title={marker.title} tracksViewChanges={false} zIndex={5}
        onPress={marker.kind === 'trip' && onMarkerPress ? () => onMarkerPress(marker) : undefined}
        onCalloutPress={onMarkerPress ? () => onMarkerPress(marker) : undefined} />
    );
  }
  const orderedPins = useHomeMapPinOrder(pins);
  return (
    <View style={[styles.mapViewport, { bottom: mapBottomOffset }]}>
      {shouldRenderHomeMap && (
        <MapView ref={mapRef} provider={HOME_MAP_PROVIDER} style={styles.map}
          initialRegion={mapRegion} customMapStyle={IS_ANDROID ? HOME_MAP_STYLE : undefined}
          mapType={IS_ANDROID ? 'standard' : 'mutedStandard'} mapPadding={homeMapPadding}
          onMapReady={() => { mapRef.current?.animateToRegion(mapRegion, 0); onReady?.(); }}
          onPress={hideUserLocationCallout} onPanDrag={hideUserLocationCallout}
          onRegionChangeStart={() => userLocationMarkerRef?.current?.hideCallout()}
          showsCompass={false} showsTraffic={false} showsBuildings={false} showsIndoors={false}
          showsPointsOfInterest={false} showsUserLocation={false} showsMyLocationButton={false}
          moveOnMarkerPress={false} toolbarEnabled={false}>
          {orderedPins}
        </MapView>
      )}
      {shouldRenderHomeMap && coordinate && <HomeUserLocationOverlay mapRef={mapRef}
        handleRef={userLocationMarkerRef} coordinate={coordinate} address={userLocationMarker?.address} />}
      {shouldRenderHomeMap && showLocationLegend && <View style={styles.locationLegend} pointerEvents="none">
        <View style={[styles.locationLegendDot, !coordinate && styles.locationLegendPendingDot]} />
        <Text style={styles.locationLegendText}>{coordinate ? 'Votre position' : 'Votre position en attente'}</Text>
        {markerSummary ? <Text style={styles.locationLegendSummary}>{`· ${markerSummary}`}</Text> : null}
      </View>}
    </View>
  );
});
