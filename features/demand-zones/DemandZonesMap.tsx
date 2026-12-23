import { memo, useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import { getTripRequestMarkerImage } from '@/features/home/homeMapAssets';
import type { DemandRoute } from '@/hooks/demand-zones/useDemandRoute';
import { useNavigationMapLifecycle } from '@/hooks/navigation/useNavigationMapLifecycle';
import type { DemandPassenger } from './demandPassengers';
import {
  demandLevel, demandZoneFocusRegion, demandZoneRing, demandZonesRegion, type DemandZone, type ZoneCoordinate,
} from './demandZonesModel';

type Props = {
  active: boolean; zones: DemandZone[]; position: ZoneCoordinate | null; focusedZoneId: string | null;
  onSelectZone: (zone: DemandZone) => void;
  passengers: DemandPassenger[]; selectedPassengerId: string | null; onSelectPassenger: (requestId: string) => void;
  route: DemandRoute | null;
};

/** Frames the nearby passengers with the strongest zones; without passengers, the zones alone. */
function frameRegion(zones: DemandZone[], passengers: DemandPassenger[], position: ZoneCoordinate | null) {
  if (!passengers.length) return demandZonesRegion(zones, position);
  const points = [...zones.slice(0, 3), ...passengers.map(passenger => passenger.coordinate)];
  return demandZonesRegion(points, position, points.length);
}

/** Numbered like the list (1 = strongest demand). Bundled images: no custom native marker view. */
const RANK_MARKERS = [
  require('@/assets/images/map-markers/demand-zone-rank-1.png'),
  require('@/assets/images/map-markers/demand-zone-rank-2.png'),
  require('@/assets/images/map-markers/demand-zone-rank-3.png'),
  require('@/assets/images/map-markers/demand-zone-rank-4.png'),
  require('@/assets/images/map-markers/demand-zone-rank-5.png'),
];
const LEGEND = { high: 'Forte', medium: 'Moyenne', low: 'Faible' } as const;

/**
 * Overview only. Zones are outlined with the line primitive already used by the route maps,
 * so this screen adds no new kind of native map overlay.
 */
export const DemandZonesMap = memo(function DemandZonesMap({ active, zones, position, focusedZoneId, onSelectZone,
  passengers, selectedPassengerId, onSelectPassenger, route }: Props) {
  const mapRef = useRef<MapView>(null);
  const initialRegion = useRef(frameRegion(zones, passengers, position));
  if (!initialRegion.current) initialRegion.current = frameRegion(zones, passengers, position);
  const hasRegion = initialRegion.current !== null;
  const lifecycle = useNavigationMapLifecycle({ screenKey: 'demand-zones', enabled: active && hasRegion, mapRef });
  const { runMapCommand, isMapReady } = lifecycle;
  const rings = useMemo(() => zones.map(zone => ({ id: zone.id, color: demandLevel(zone.level).color, coordinates: demandZoneRing(zone) })), [zones]);
  const focused = zones.find(zone => zone.id === focusedZoneId);
  const focusLatitude = focused?.latitude, focusLongitude = focused?.longitude;
  // An explicit choice in the list moves the camera; a refresh with the same zones never does.
  useEffect(() => {
    if (!isMapReady || focusLatitude === undefined || focusLongitude === undefined) return;
    runMapCommand(map => map.animateToRegion(demandZoneFocusRegion({ latitude: focusLatitude, longitude: focusLongitude }), 300));
  }, [isMapReady, focusLatitude, focusLongitude, focusedZoneId, runMapCommand]);
  const selected = passengers.find(passenger => passenger.request.id === selectedPassengerId)?.coordinate;
  const selectedLatitude = selected?.latitude, selectedLongitude = selected?.longitude;
  useEffect(() => {
    if (!isMapReady || selectedLatitude === undefined || selectedLongitude === undefined) return;
    runMapCommand(map => map.animateToRegion(demandZoneFocusRegion({ latitude: selectedLatitude, longitude: selectedLongitude }), 300));
  }, [isMapReady, selectedLatitude, selectedLongitude, selectedPassengerId, runMapCommand]);
  // A new itinerary is shown whole, from the driver to the zone.
  useEffect(() => {
    if (!isMapReady || !route) return;
    runMapCommand(map => map.fitToCoordinates(route.coordinates,
      { edgePadding: { top: 90, right: 50, bottom: 50, left: 50 }, animated: true }));
  }, [isMapReady, route, runMapCommand]);
  // A zone or passenger that appears after the map opened may be far outside the first frame: show it once,
  // unless the driver is looking at a zone they chose.
  const ids = [...zones.map(zone => zone.id), ...passengers.map(passenger => passenger.request.id)];
  const zoneKey = ids.sort().join('|');
  const latest = useRef({ ids, zones, passengers, position, chosen: focusedZoneId || selectedPassengerId || route });
  latest.current = { ids, zones, passengers, position, chosen: focusedZoneId || selectedPassengerId || route };
  const framedZones = useRef<string | null>(null);
  useEffect(() => {
    if (!isMapReady) return;
    const previous = framedZones.current;
    framedZones.current = zoneKey;
    if (previous === null || previous === zoneKey || latest.current.chosen) return;
    const known = new Set(previous.split('|'));
    if (!latest.current.ids.some(id => !known.has(id))) return;
    const region = frameRegion(latest.current.zones, latest.current.passengers, latest.current.position);
    if (region) runMapCommand(map => map.animateToRegion(region, 300));
  }, [isMapReady, zoneKey, runMapCommand]);

  return <View style={styles.frame} testID="demand-zones-map">
    {lifecycle.shouldRenderMap && initialRegion.current ? <MapView ref={mapRef} style={StyleSheet.absoluteFill}
      provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined} initialRegion={initialRegion.current}
      onMapReady={lifecycle.onMapReady} onLayout={lifecycle.onMapLayout}
      showsUserLocation={Boolean(route)} showsMyLocationButton={false} showsCompass={false} showsPointsOfInterest={false}
      rotateEnabled={false} pitchEnabled={false} toolbarEnabled={false}>
      {rings.map(ring => <Polyline key={ring.id} coordinates={ring.coordinates} strokeColor={ring.color}
        strokeWidth={ring.id === focusedZoneId ? 8 : 5} />)}
      {route && <Polyline key="route-edge" coordinates={route.coordinates} strokeColor="#FFFFFF" strokeWidth={11} zIndex={2} />}
      {route && <Polyline key="route" coordinates={route.coordinates} strokeColor="#1D2949" strokeWidth={7} zIndex={3} />}
      {zones.slice(0, RANK_MARKERS.length).map((zone, index) => <Marker key={zone.id} identifier={zone.id}
        coordinate={{ latitude: zone.latitude, longitude: zone.longitude }} image={RANK_MARKERS[index]}
        anchor={{ x: 0.5, y: 0.5 }} zIndex={RANK_MARKERS.length - index} tracksViewChanges={false}
        onPress={() => onSelectZone(zone)} />)}
      {passengers.map(({ request, coordinate }) => <Marker key={`passenger:${request.id}`} identifier={`passenger:${request.id}`}
        coordinate={coordinate} image={getTripRequestMarkerImage(request.passengerGender)}
        zIndex={request.id === selectedPassengerId ? 30 : 20} tracksViewChanges={false}
        onPress={() => onSelectPassenger(request.id)} />)}
      {/* While a route is shown the live native position replaces this snapshot. */}
      {position && !route && <Marker key="position" coordinate={position} title="Votre position" tracksViewChanges={false}
        image={require('@/assets/images/map-markers/user-location-marker.png')} anchor={{ x: 0.5, y: 0.5 }} />}
    </MapView> : <View style={styles.placeholder}>
      <Ionicons name="map-outline" size={28} color={Colors.gray[600]} />
      <Text style={styles.note}>{hasRegion ? 'Ouverture de la carte…' : 'La carte s’affiche dès qu’une zone est signalée.'}</Text>
    </View>}
    <View pointerEvents="none" style={styles.legend}>
      <Text maxFontSizeMultiplier={1.2} style={styles.legendText}>Demande :</Text>
      {(['high', 'medium', 'low'] as const).map(level => <View key={level} style={styles.legendItem}>
        <View style={[styles.legendDot, { borderColor: demandLevel(level).color }]} />
        <Text maxFontSizeMultiplier={1.2} style={styles.legendText}>{LEGEND[level]}</Text>
      </View>)}
    </View>
  </View>;
});

const styles = StyleSheet.create({
  frame: { flex: 1, minHeight: 220, backgroundColor: '#E9EFED', overflow: 'hidden' },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  note: { fontSize: 14, lineHeight: 20, color: Colors.gray[700], textAlign: 'center' },
  legend: { position: 'absolute', left: 8, top: 8, alignItems: 'center', flexDirection: 'row', gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.94)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 3 },
  legendText: { fontSize: 12, color: Colors.gray[800], fontWeight: '600' },
});
