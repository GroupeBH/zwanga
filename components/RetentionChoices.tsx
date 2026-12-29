import { Switch, Text, View } from 'react-native';
import { useEffect, useRef } from 'react';
import { retentionEnabled, useRetentionPreferencesQuery, useSaveRetentionPreferenceMutation, type Channel } from '@/store/api/retentionApi';
import { styles } from '@/features/screen-styles/app/settings/index';

export function RetentionChoices({ account }: { account: string }) {
  const settings = useRetentionPreferencesQuery(account, { skip: !retentionEnabled, refetchOnMountOrArgChange: true });
  const [save, state] = useSaveRetentionPreferenceMutation();
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  if (!retentionEnabled) return null;
  const data = settings.currentData;
  if (!data) return settings.isError ? <Text accessibilityRole="button" onPress={settings.refetch}>Relances indisponibles · Réessayer</Text> : null;
  return <View style={styles.section}>
    <Text style={styles.sectionLabel}>RELANCES ZWANGA</Text>
    <View style={styles.card}>
      {(['sms', 'whatsapp'] as const).map((channel: Channel) => {
        const label = channel === 'sms' ? 'SMS' : 'WhatsApp';
        return <View key={channel} style={styles.menuItem}>
          <Text style={styles.menuText}>{label}</Text>
          <Switch accessibilityLabel={'Recevoir des relances Zwanga par ' + label} value={data[channel]}
            disabled={state.isLoading || settings.isFetching || (!data[channel] && (data.excluded || !data.verified))}
            onValueChange={accepted => {
              void save({ channel, accepted, version: data.versions[channel] ?? 0 }).unwrap()
                .catch(() => {}).finally(() => { if (mounted.current) settings.refetch(); });
            }} />
        </View>;
      })}
    </View>
    <Text style={styles.menuSubtext}>{data.excluded ? 'Désinscription active. Aucune relance.' : !data.verified
      ? 'Numéro vérifié requis.' : 'Je souhaite recevoir des offres de retour après une période sans activité. Retrait à tout moment.'}</Text>
    {state.isError && <Text accessibilityRole="alert">Modification non confirmée. Vérifiez votre choix.</Text>}
  </View>;
}
