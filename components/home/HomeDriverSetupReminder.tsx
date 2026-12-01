import { useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useGetProfileSummaryQuery } from '@/store/api/userApi';
import { useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { screenReadOptions } from '@/features/performance/screenReadPolicy';
import { homeDriverSetupNotice } from '@/features/home/homeDriverSetupNotice';
import { useHomeDriverReminder } from '@/hooks/home/useHomeDriverReminder';
import { RideModal } from '@/features/navigation/RideModal';
import { useRideOverlayStore } from '@/features/navigation/RideOverlayProvider';
import { RIDE_OVERLAY_PRIORITY } from '@/features/navigation/rideOverlayStore';
import { HOME_DASHBOARD_COLORS as c } from '@/features/home/homeDashboardTheme';

const subscribeNothing = () => () => {};
const notBusy = () => false;

export function HomeDriverSetupReminder({ enabled, userId }: { enabled: boolean; userId?: string }) {
  const router = useRouter();
  const active = useDisplayReadsEnabled(enabled && Boolean(userId));
  const profile = useGetProfileSummaryQuery(undefined, screenReadOptions(active));
  const notice = homeDriverSetupNotice(profile.data, userId);
  const store = useRideOverlayStore();
  const busy = useSyncExternalStore(store?.subscribe ?? subscribeNothing, store?.isBusy ?? notBusy, notBusy);
  const reminder = useHomeDriverReminder({ enabled: active && !profile.isError && !profile.isFetching,
    userId, noticeKey: notice?.key, busy });
  if (!notice) return null;
  const continueSetup = () => {
    reminder.dismiss();
    router.push(notice.startOnboarding ? { pathname: '/profile', params: { openDriverOnboarding: '1' } } : '/profile');
  };
  return <RideModal inApp visible={reminder.visible} transparent animationType="fade"
    priority={RIDE_OVERLAY_PRIORITY.information} onRequestClose={reminder.dismiss}>
    <View style={styles.backdrop}>
      <View style={styles.card}>
        <ScrollView contentContainerStyle={styles.body} style={styles.scroll} bounces={false}>
          <Ionicons name={notice.icon} size={32} color={c.orange} accessible={false} />
          <Text accessibilityRole="header" style={styles.title}>{notice.title}</Text>
          <Text style={styles.copy}>{notice.message}</Text>
          <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={continueSetup}>
            <Text style={styles.primaryText}>{notice.action}</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={reminder.dismiss}>
            <Text style={styles.secondaryText}>Plus tard</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </View>
  </RideModal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.48)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 440, maxHeight: '90%', borderRadius: 24, backgroundColor: '#FFFFFF', overflow: 'hidden' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { padding: 24, gap: 12 },
  title: { color: c.ink, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  copy: { color: c.muted, fontSize: 16, lineHeight: 23 },
  primary: { minHeight: 48, borderRadius: 16, padding: 12, backgroundColor: c.orange, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondary: { minHeight: 44, padding: 8, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: c.muted, fontSize: 15, fontWeight: '600' },
});
