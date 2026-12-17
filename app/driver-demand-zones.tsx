import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors } from '@/constants/styles';
import { DemandPassengerCard } from '@/features/demand-zones/DemandPassengerCard';
import { DemandZoneRow } from '@/features/demand-zones/DemandZoneRow';
import { DemandZonesMap } from '@/features/demand-zones/DemandZonesMap';
import {
  demandZonesPositionHint, demandZonesUpdatedLabel, formatZoneDistance, zoneReceptionNote, type DemandZone,
} from '@/features/demand-zones/demandZonesModel';
import { styles as header, ALERT_SETTINGS_INK } from '@/features/notifications/driverAlertSettings.styles';
import { useDemandRoute } from '@/hooks/demand-zones/useDemandRoute';
import { useDemandZones } from '@/hooks/demand-zones/useDemandZones';
import { useNearbyPassengers } from '@/hooks/demand-zones/useNearbyPassengers';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useAppSelector } from '@/store/hooks';
import { isDriverAccount } from '@/utils/accountRole';
import { getApiErrorMessage } from '@/utils/errorHelpers';

export default function DriverDemandZonesScreen() {
  const router = useRouter();
  const screenActive = useScreenIsActive();
  const driver = useAppSelector(state => isDriverAccount(state.auth.user));
  const model = useDemandZones(screenActive && driver);
  const [focusedZoneId, setFocusedZoneId] = useState<string | null>(null);
  const nearby = useNearbyPassengers(screenActive && driver, model.coordinates);
  const [selectedPassengerId, setSelectedPassengerId] = useState<string | null>(null);
  const journey = useDemandRoute(screenActive && driver, model.coordinates);
  const { data } = model;
  const refresh = () => { void model.refresh(); nearby.refresh(); };
  const openSettings = useCallback(() => router.push('/driver-availability'), [router]);
  const { clearRefusalError } = nearby;
  // One thing is chosen at a time: a zone or a passenger.
  const showZone = useCallback((zone: DemandZone) => { setSelectedPassengerId(null); setFocusedZoneId(zone.id); }, []);
  const showPassenger = useCallback((requestId: string) => {
    clearRefusalError(); setFocusedZoneId(null); setSelectedPassengerId(requestId);
  }, [clearRefusalError]);
  const openRequest = useCallback((requestId: string) => router.push(`/request/${requestId}`), [router]);
  // An order that was refused, taken or expired leaves the map and closes its card.
  const selected = nearby.passengers.find(item => item.request.id === selectedPassengerId);
  const zoneIndex = Math.max(0, data?.zones.findIndex(zone => zone.id === focusedZoneId) ?? 0);
  const zone = data?.zones[zoneIndex];
  const count = nearby.passengers.length;
  const { start: startRoute } = journey;
  // The route stays in the application: the map frames it, without opening another one.
  const showRoute = useCallback((zone: DemandZone) => {
    setSelectedPassengerId(null); setFocusedZoneId(zone.id); void startRoute(zone);
  }, [startRoute]);
  const hint = model.positionRequired ? demandZonesPositionHint(model.delivery) : null;

  return <SafeAreaView style={header.screen}>
    <View style={header.header}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retour" style={header.back}
        onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}>
        <Ionicons name="arrow-back" size={24} color={ALERT_SETTINGS_INK} />
      </TouchableOpacity>
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={header.title}>Zones de forte demande</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Actualiser les zones" style={header.back}
        accessibilityState={{ disabled: model.refreshing || model.loading, busy: model.refreshing }}
        disabled={model.refreshing || model.loading} onPress={refresh}>
        {model.refreshing ? <ActivityIndicator size="small" color={ALERT_SETTINGS_INK} /> : <Ionicons name="refresh" size={22} color={ALERT_SETTINGS_INK} />}
      </TouchableOpacity>
    </View>

    {!driver ? <State icon="car-outline" title="Réservé aux conducteurs" text="Activez votre compte conducteur pour voir où les passagers commandent." />
      : !model.online ? <State icon="cloud-offline-outline" title="Connexion nécessaire" text="Les zones s’affichent dès que la connexion revient." />
      : hint ? <State icon="location-outline" title="Position requise"
        text={`${getApiErrorMessage(model.error, 'Activez la localisation pour voir les zones où les passagers commandent.')} ${hint.message}`}
        action="Actualiser" onAction={refresh} busy={model.refreshing}
        secondary={hint.settings ? 'Localisation et alertes' : undefined} onSecondary={openSettings} />
      : model.failed && !data ? <State icon="alert-circle-outline" title="Zones indisponibles"
        text={getApiErrorMessage(model.error, 'Impossible de charger les zones pour le moment. Réessayez dans un instant.')}
        action="Réessayer" onAction={refresh} busy={model.refreshing} />
      : !data ? <View style={styles.state} accessibilityLiveRegion="polite">
        <ActivityIndicator color={ALERT_SETTINGS_INK} />
        <Text style={styles.stateText}>Recherche des zones où les passagers commandent…</Text>
      </View>
      : <>
        <DemandZonesMap active={screenActive} zones={data.zones} position={model.coordinates} focusedZoneId={focusedZoneId}
          onSelectZone={showZone} passengers={nearby.passengers} selectedPassengerId={selected ? selectedPassengerId : null}
          onSelectPassenger={showPassenger} route={journey.route} />
        {/* Scrolls only when very large text does not fit. */}
        <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetContent}>
          {model.failed && <Text accessibilityRole="alert" style={styles.error}>Actualisation impossible. Les dernières zones chargées restent affichées.</Text>}
          {!!journey.error && <Text accessibilityRole="alert" style={styles.error}>{journey.error}</Text>}
          {journey.route && <View style={styles.journey}>
            <Ionicons name="navigate" size={20} color={ALERT_SETTINGS_INK} />
            <Text accessibilityLiveRegion="polite" style={styles.journeyText}>
              Itinéraire · {formatZoneDistance(journey.route.distanceMeters)} · environ {Math.max(1, Math.round(journey.route.durationSeconds / 60))} min
            </Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Arrêter l’itinéraire" style={styles.journeyStop} onPress={journey.clear}>
              <Text style={styles.journeyStopText}>Arrêter</Text>
            </TouchableOpacity>
          </View>}
          {selected ? <DemandPassengerCard passenger={selected} refusing={nearby.refusingId === selected.request.id} error={nearby.refusalError}
            offered={Boolean(selected.request.offers?.some(offer => offer.driverId === nearby.userId && offer.status === 'pending'))}
            onOpen={openRequest} onRefuse={id => { void nearby.refuse(id); }} onClose={() => setSelectedPassengerId(null)} />
          : <>
            {!data.receivingOrders && <View style={styles.offline} accessibilityRole="alert">
              <Text style={styles.offlineText}>Vous ne recevez pas les commandes pour le moment</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.offlineButton} onPress={openSettings}>
                <Text style={styles.offlineButtonText}>Me mettre en ligne</Text>
              </TouchableOpacity>
            </View>}
            <TouchableOpacity accessibilityRole="button" disabled={!count} accessibilityState={{ disabled: !count }}
              style={[styles.passengers, count > 0 && styles.passengersFound]}
              onPress={() => { if (count) showPassenger(nearby.passengers[0].request.id); }}>
              <Ionicons name="people" size={20} color={count ? '#12813C' : Colors.gray[600]} />
              <Text style={styles.passengersText}>{count ? `${count} passager${count > 1 ? 's' : ''} près de vous · touchez pour répondre`
                : nearby.failed ? 'Commandes proches indisponibles. Actualisez.'
                : `Aucun passager à moins de ${formatZoneDistance(data.receptionRadiusMeters)} pour le moment`}</Text>
              {count > 0 && <Ionicons name="chevron-forward" size={18} color="#12813C" />}
            </TouchableOpacity>
            {data.zones.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {data.zones.map((item, index) => <TouchableOpacity key={item.id} accessibilityRole="button"
                accessibilityLabel={`Zone ${index + 1}, à ${formatZoneDistance(item.distanceMeters)}`}
                accessibilityState={{ selected: index === zoneIndex }} onPress={() => showZone(item)}
                style={[styles.chip, index === zoneIndex && styles.chipSelected]}>
                <Text style={[styles.chipText, index === zoneIndex && styles.chipTextSelected]}>{index + 1}</Text>
              </TouchableOpacity>)}
            </ScrollView>}
            {zone ? <DemandZoneRow zone={zone} rank={zoneIndex + 1} windowMinutes={data.windowMinutes} receivingOrders={data.receivingOrders}
              positionTransmitted={model.positionTransmitted} routing={journey.loadingZoneId === zone.id} onShow={showZone} onDirections={showRoute} />
            : <View style={styles.empty}>
              <Text style={styles.stateTitle}>Aucune zone de forte demande autour de vous</Text>
              <Text style={styles.stateText}>Les zones apparaissent dès que des passagers commandent à moins de {formatZoneDistance(data.searchRadiusMeters)}.</Text>
            </View>}
            <Text style={styles.caption}>{demandZonesUpdatedLabel(data.generatedAt)}. {zoneReceptionNote(data.receptionRadiusMeters)}</Text>
          </>}
        </ScrollView>
      </>}
  </SafeAreaView>;
}

function State(props: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; action?: string; onAction?: () => void;
  busy?: boolean; secondary?: string; onSecondary?: () => void }) {
  return <View style={styles.state} accessibilityLiveRegion="polite">
    <Ionicons name={props.icon} size={32} color={Colors.gray[600]} />
    <Text style={styles.stateTitle}>{props.title}</Text>
    <Text style={styles.stateText}>{props.text}</Text>
    {props.action && <TouchableOpacity accessibilityRole="button" disabled={props.busy} accessibilityState={{ disabled: props.busy, busy: props.busy }}
      style={[styles.stateButton, props.busy && styles.disabled]} onPress={props.onAction}>
      <Text style={styles.stateButtonText}>{props.busy ? 'Actualisation…' : props.action}</Text>
    </TouchableOpacity>}
    {props.secondary && <TouchableOpacity accessibilityRole="button" style={styles.stateLink} onPress={props.onSecondary}>
      <Text style={styles.stateLinkText}>{props.secondary}</Text>
    </TouchableOpacity>}
  </View>;
}

const styles = StyleSheet.create({
  sheet: { flexGrow: 0, maxHeight: '60%', borderTopWidth: 1, borderColor: Colors.gray[200] },
  sheetContent: { paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
  caption: { color: Colors.gray[600], fontSize: 12, lineHeight: 17 },
  error: { color: Colors.dangerDark, fontSize: 13, lineHeight: 19 },
  offline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 10, borderRadius: 14, backgroundColor: Colors.warning + '22' },
  offlineText: { flex: 1, minWidth: 160, color: Colors.gray[900], fontSize: 13, lineHeight: 18, fontWeight: '600' },
  offlineButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 12, backgroundColor: ALERT_SETTINGS_INK },
  offlineButtonText: { color: Colors.white, fontSize: 14, fontWeight: '700' },
  journey: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingRight: 6, paddingVertical: 4, borderRadius: 14, backgroundColor: '#E8ECF5' },
  journeyText: { flex: 1, color: ALERT_SETTINGS_INK, fontSize: 15, lineHeight: 21, fontWeight: '800' },
  journeyStop: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 12, backgroundColor: Colors.white },
  journeyStopText: { color: Colors.gray[800], fontSize: 14, fontWeight: '700' },
  passengers: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: Colors.gray[100] },
  passengersFound: { backgroundColor: '#E6F4EB' },
  passengersText: { flex: 1, color: Colors.gray[900], fontSize: 14, lineHeight: 20, fontWeight: '700' },
  chips: { gap: 8 },
  chip: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.gray[100] },
  chipSelected: { backgroundColor: ALERT_SETTINGS_INK },
  chipText: { color: Colors.gray[800], fontSize: 16, fontWeight: '800' },
  chipTextSelected: { color: Colors.white },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 8 },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 28 },
  stateTitle: { color: Colors.gray[900], fontSize: 17, fontWeight: '700', textAlign: 'center' },
  stateText: { color: Colors.gray[700], fontSize: 14, lineHeight: 21, textAlign: 'center' },
  stateButton: { minHeight: 48, minWidth: 180, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, borderRadius: 14, backgroundColor: Colors.primary },
  stateButtonText: { color: Colors.white, fontSize: 15, fontWeight: '700' },
  stateLink: { minHeight: 44, justifyContent: 'center' },
  stateLinkText: { color: '#BE3E08', fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.65 },
});
