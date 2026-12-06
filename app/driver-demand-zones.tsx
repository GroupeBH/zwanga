import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Linking, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors } from '@/constants/styles';
import { DemandZoneRow } from '@/features/demand-zones/DemandZoneRow';
import { DemandZonesMap } from '@/features/demand-zones/DemandZonesMap';
import {
  demandZoneDirectionsUrl, demandZonesPositionHint, demandZonesUpdatedLabel, formatZoneDistance, type DemandZone,
} from '@/features/demand-zones/demandZonesModel';
import { styles as header, ALERT_SETTINGS_INK } from '@/features/notifications/driverAlertSettings.styles';
import { useDemandZones } from '@/hooks/demand-zones/useDemandZones';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useAppSelector } from '@/store/hooks';
import { isDriverAccount } from '@/utils/accountRole';
import { getApiErrorMessage } from '@/utils/errorHelpers';

const zoneKey = (zone: DemandZone) => zone.id;

export default function DriverDemandZonesScreen() {
  const router = useRouter();
  const screenActive = useScreenIsActive();
  const driver = useAppSelector(state => isDriverAccount(state.auth.user));
  const model = useDemandZones(screenActive && driver);
  const [focusedZoneId, setFocusedZoneId] = useState<string | null>(null);
  const [directionsError, setDirectionsError] = useState(false);
  const { data, refresh } = model;
  const openSettings = useCallback(() => router.push('/driver-availability'), [router]);
  const showZone = useCallback((zone: DemandZone) => setFocusedZoneId(zone.id), []);
  const openDirections = useCallback((zone: DemandZone) => {
    const url = demandZoneDirectionsUrl(zone);
    if (!url) return;
    setDirectionsError(false);
    void Linking.openURL(url).catch(() => setDirectionsError(true));
  }, []);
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
        disabled={model.refreshing || model.loading} onPress={() => { void refresh(); }}>
        {model.refreshing ? <ActivityIndicator size="small" color={ALERT_SETTINGS_INK} /> : <Ionicons name="refresh" size={22} color={ALERT_SETTINGS_INK} />}
      </TouchableOpacity>
    </View>

    {!driver ? <State icon="car-outline" title="Réservé aux conducteurs" text="Activez votre compte conducteur pour voir où les passagers commandent." />
      : !model.online ? <State icon="cloud-offline-outline" title="Connexion nécessaire" text="Les zones s’affichent dès que la connexion revient." />
      : hint ? <State icon="location-outline" title="Position requise"
        text={`${getApiErrorMessage(model.error, 'Activez la localisation pour voir les zones où les passagers commandent.')} ${hint.message}`}
        action="Actualiser" onAction={() => { void refresh(); }} busy={model.refreshing}
        secondary={hint.settings ? 'Localisation et alertes' : undefined} onSecondary={openSettings} />
      : model.failed && !data ? <State icon="alert-circle-outline" title="Zones indisponibles"
        text={getApiErrorMessage(model.error, 'Impossible de charger les zones pour le moment. Réessayez dans un instant.')}
        action="Réessayer" onAction={() => { void refresh(); }} busy={model.refreshing} />
      : !data ? <View style={styles.state} accessibilityLiveRegion="polite">
        <ActivityIndicator color={ALERT_SETTINGS_INK} />
        <Text style={styles.stateText}>Recherche des zones où les passagers commandent…</Text>
      </View>
      : <>
        <DemandZonesMap active={screenActive} zones={data.zones} position={model.coordinates} focusedZoneId={focusedZoneId} />
        <FlatList data={data.zones} keyExtractor={zoneKey} contentContainerStyle={styles.list}
          initialNumToRender={6} maxToRenderPerBatch={6} windowSize={5} showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={model.refreshing} onRefresh={() => { void refresh(); }}
            colors={[Colors.primary]} tintColor={Colors.primary} />}
          ListHeaderComponent={<View style={styles.listHeader}>
            {!data.receivingOrders && <View style={styles.offline} accessibilityRole="alert">
              <Text style={styles.offlineTitle}>Vous ne recevez pas les commandes pour le moment</Text>
              <Text style={styles.offlineText}>Mettez-vous en ligne pour recevoir les commandes de ces zones : activez le partage de votre position.</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.offlineButton} onPress={openSettings}>
                <Text style={styles.offlineButtonText}>Me mettre en ligne</Text>
              </TouchableOpacity>
            </View>}
            <Text style={styles.caption}>{demandZonesUpdatedLabel(data.generatedAt)} · commandes des {data.windowMinutes} dernières minutes · vous recevez les commandes à moins de {formatZoneDistance(data.receptionRadiusMeters)}.</Text>
            {model.failed && <Text accessibilityRole="alert" style={styles.error}>Actualisation impossible. Les dernières zones chargées restent affichées.</Text>}
            {directionsError && <Text accessibilityRole="alert" style={styles.error}>Impossible d’ouvrir l’itinéraire sur ce téléphone.</Text>}
          </View>}
          renderItem={({ item }) => <DemandZoneRow zone={item} windowMinutes={data.windowMinutes} receivingOrders={data.receivingOrders}
            positionTransmitted={model.positionTransmitted} selected={item.id === focusedZoneId} onShow={showZone} onDirections={openDirections} />}
          ListEmptyComponent={<View style={styles.empty}>
            <Ionicons name="compass-outline" size={30} color={Colors.gray[600]} />
            <Text style={styles.stateTitle}>Aucune zone de forte demande autour de vous</Text>
            <Text style={styles.stateText}>Les zones apparaissent dès que des passagers commandent à moins de {formatZoneDistance(data.searchRadiusMeters)}. Actualisez dans quelques minutes.</Text>
          </View>} />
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
  list: { padding: 16, gap: 12, paddingBottom: 28 },
  listHeader: { gap: 10 },
  caption: { color: Colors.gray[600], fontSize: 13, lineHeight: 19 },
  error: { color: Colors.dangerDark, fontSize: 13, lineHeight: 19 },
  offline: { padding: 14, gap: 6, borderRadius: 16, backgroundColor: Colors.warning + '22' },
  offlineTitle: { color: Colors.gray[900], fontSize: 15, fontWeight: '700' },
  offlineText: { color: Colors.gray[800], fontSize: 14, lineHeight: 20 },
  offlineButton: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: ALERT_SETTINGS_INK },
  offlineButtonText: { color: Colors.white, fontSize: 14, fontWeight: '700' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 12 },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 28 },
  stateTitle: { color: Colors.gray[900], fontSize: 17, fontWeight: '700', textAlign: 'center' },
  stateText: { color: Colors.gray[700], fontSize: 14, lineHeight: 21, textAlign: 'center' },
  stateButton: { minHeight: 48, minWidth: 180, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, borderRadius: 14, backgroundColor: Colors.primary },
  stateButtonText: { color: Colors.white, fontSize: 15, fontWeight: '700' },
  stateLink: { minHeight: 44, justifyContent: 'center' },
  stateLinkText: { color: '#BE3E08', fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.65 },
});
