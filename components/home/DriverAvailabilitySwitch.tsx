import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useAppSelector } from '@/store/hooks';
import { useSetDriverPresenceMutation, type DriverDispatchStatus } from '@/store/api/driverDispatchApi';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { changeDriverAvailability } from '@/features/home/changeDriverAvailability';
import { HOME_DASHBOARD_COLORS as colors } from '@/features/home/homeDashboardTheme';
import { styles } from '@/features/home/HomeHeader.styles';

export function DriverAvailabilitySwitch({ data, active, onPress, onOpenTrip }: {
  data: DriverDispatchStatus; active: boolean; onPress?: () => void; onOpenTrip?: (id: string) => void;
}) {
  const userId = useAppSelector(state => state.auth.logoutRequestId ? undefined : state.auth.user?.id);
  const connected = useAppSelector(state => state.zwangaApi.config.online);
  const online = data.driverOnline === true;
  const [send, { isLoading }] = useSetDriverPresenceMutation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const action = useRef<AbortController | null>(null);
  const version = getTokenSessionVersion();
  useEffect(() => {
    setPending(false);
    setError(undefined);
    return () => { action.current?.abort(); action.current = null; };
  }, [active, connected, userId, version, online, data.activeTripId]);
  const busy = pending || isLoading;
  const disabled = !userId || !active || !connected || busy;
  const toggle = async (value: boolean) => {
    if (data.activeTripId || disabled || value === online || action.current || !userId) return;
    const controller = new AbortController();
    action.current = controller;
    const current = () => action.current === controller && version === getTokenSessionVersion() &&
      AppState.currentState === 'active';
    setPending(true);
    setError(undefined);
    try {
      const message = await changeDriverAvailability(userId, value, controller.signal, current, body => send(body).unwrap());
      if (current()) setError(message);
    } catch (reason) {
      const status = (reason as { status?: number })?.status;
      if (current()) setError(status === 409 ? 'Vérifiez votre trajet en cours' : status === 403 ? 'Profil à vérifier' : 'Échec · Réessayer');
    } finally {
      if (action.current === controller) { action.current = null; setPending(false); }
    }
  };
  const detail = !connected ? 'Réseau indisponible' : busy ? 'Mise à jour…' : error ??
    (!online ? 'Demandes en pause' : !data.available ? 'Créneau réservé'
      : Date.now() - Date.parse(data.presence?.updatedAt ?? '') < 60_000 ? 'Demandes activées' : 'En attente du GPS');
  const label = online ? 'En ligne' : 'Hors ligne';
  const lockedId = data.activeTripId;
  if (lockedId) return <TouchableOpacity style={styles.driverStatus} accessibilityRole={onOpenTrip ? 'button' : 'text'}
    disabled={!active || !onOpenTrip} onPress={() => onOpenTrip?.(lockedId)}>
    <View style={styles.driverStatusCopy}>
      <Text style={styles.driverStatusTitle}>{onOpenTrip ? 'Voir le trajet ›' : 'Trajet à terminer'}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.driverStatusDetail}>
        {connected ? 'Disponibilité verrouillée' : 'Réseau indisponible'}
      </Text>
    </View>
  </TouchableOpacity>;
  return <View style={styles.driverStatus}>
    <TouchableOpacity style={styles.driverStatusCopy} disabled={!onPress || busy} onPress={onPress}
      accessibilityRole={onPress ? 'button' : 'text'} accessibilityHint={onPress ? 'Réglages de localisation et alertes' : undefined}>
      <Text style={[styles.driverStatusTitle, online && styles.driverStatusTitleOk]}>{label}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.driverStatusDetail}>{detail}</Text>
    </TouchableOpacity>
    {busy ? <ActivityIndicator size="small" color={colors.muted} /> :
      <Switch value={online} onValueChange={toggle} disabled={disabled}
        accessibilityLabel="Recevoir des demandes de trajet et apparaître sur la carte"
        accessibilityState={{ checked: online, disabled }}
        trackColor={{ true: colors.green, false: '#B3BDC8' }} thumbColor="#ffffff" />}
  </View>;
}
