import { memo, useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/styles';
import { useNavigationMapLifecycle } from '@/hooks/navigation/useNavigationMapLifecycle';
import {
  demandLevel, demandZoneFocusRegion, demandZoneRing, demandZonesRegion, type DemandZone, type ZoneCoordinate,
} from './demandZonesModel';

type Props = { active: boolean; zones: DemandZone[]; position: ZoneCoordinate | null; focusedZoneId: string | null };

/**
 * Overview only. Zones are outlined with the line primitive already used by the route maps,
 * so this screen adds no new kind of native map overlay.
 */
export const DemandZonesMap = memo(function DemandZonesMap({ active, zones, position, focusedZoneId }: Props) {
  const mapRef = useRef<MapView>(null);
  const initialRegion = useRef(demandZonesRegion(zones, position));
  if (!initialRegion.current) initialRegion.current = demandZonesRegion(zones, position);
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
  // A zone that appears after the map opened may be far outside the first frame: show it once,
  // unless the driver is looking at a zone they chose.
  const zoneKey = zones.map(zone => zone.id).sort().join('|');
  const latest = useRef({ zones, position, focusedZoneId });
  latest.current = { zones, position, focusedZoneId };
  const framedZones = useRef<string | null>(null);
  useEffect(() => {
    if (!isMapReady) return;
    const previous = framedZones.current;
    framedZones.current = zoneKey;
    if (previous === null || previous === zoneKey || latest.current.focusedZoneId) return;
    const known = new Set(previous.split('|'));
    if (!latest.current.zones.some(zone => !known.has(zone.id))) return;
    const region = demandZonesRegion(latest.current.zones, latest.current.position);
    if (region) runMapCommand(map => map.animateToRegion(region, 300));
  }, [isMapReady, zoneKey, runMapCommand]);

  return <View style={styles.frame} testID="demand-zones-map">
    {lifecycle.shouldRenderMap && initialRegion.current ? <MapView ref={mapRef} style={StyleSheet.absoluteFill}
      provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined} initialRegion={initialRegion.current}
      onMapReady={lifecycle.onMapReady} onLayout={lifecycle.onMapLayout}
      showsUserLocation={false} showsMyLocationButton={false} showsCompass={false} showsPointsOfInterest={false}
      rotateEnabled={false} pitchEnabled={false} toolbarEnabled={false}>
      {rings.map(ring => <Polyline key={ring.id} coordinates={ring.coordinates} strokeColor={ring.color}
        strokeWidth={ring.id === focusedZoneId ? 5 : 3} />)}
      {position && <Marker key="position" coordinate={position} title="Votre position" tracksViewChanges={false}
        image={require('@/assets/images/map-markers/user-location-marker.png')} anchor={{ x: 0.5, y: 0.5 }} />}
    </MapView> : <View style={styles.placeholder}>
      <Ionicons name="map-outline" size={28} color={Colors.gray[600]} />
      <Text style={styles.note}>{hasRegion ? 'Ouverture de la carte…' : 'La carte s’affiche dès qu’une zone est signalée.'}</Text>
    </View>}
    <View pointerEvents="none" style={styles.legend}>
      {(['high', 'medium', 'low'] as const).map(level => <View key={level} style={styles.legendItem}>
        <View style={[styles.legendDot, { borderColor: demandLevel(level).color }]} />
        <Text style={styles.legendText}>{demandLevel(level).label}</Text>
      </View>)}
    </View>
  </View>;
});

const styles = StyleSheet.create({
  frame: { height: 220, backgroundColor: '#E9EFED', overflow: 'hidden' },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  note: { fontSize: 14, lineHeight: 20, color: Colors.gray[700], textAlign: 'center' },
  legend: { position: 'absolute', left: 8, right: 8, bottom: 8, flexDirection: 'row', flexWrap: 'wrap', gap: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.94)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 3 },
  legendText: { fontSize: 12, color: Colors.gray[800], fontWeight: '600' },
});
