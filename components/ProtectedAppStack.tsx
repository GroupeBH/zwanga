import { selectHasAuthenticatedSession } from '@/store/selectors';
import { useAppSelector } from '@/store/hooks';
import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { useHomeRootNavigation } from '@/hooks/navigation/useHomeRootNavigation';

/** Keep private screens out of the navigator until a recoverable session exists. */
export function ProtectedAppStack() {
  const hasSession = useAppSelector(selectHasAuthenticatedSession);
  const allowStartup = useHomeRootNavigation(hasSession);
  const isAndroid = Platform.OS === 'android';
  const modalPresentation = isAndroid ? 'card' : 'modal';

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        freezeOnBlur: false,
        ...(isAndroid ? ({ animation: 'none' } as const) : {}),
      }}
    >
      <Stack.Protected guard={allowStartup}>
        <Stack.Screen name="splash" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen name="background-location-disclosure" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Screen name="auth-entry" options={{ headerShown: false }} />
      <Stack.Screen name="auth" options={{ headerShown: false }} />
      <Stack.Screen name="app-update" options={{ headerShown: false }} />
      {/* Warm root links (including the dev client) still target index after startup.
          It only redirects using session state; private screens keep their guard. */}
      <Stack.Screen name="index" options={{ headerShown: false }} />

      <Stack.Protected guard={hasSession}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="incoming-driver" options={{ presentation: 'card', animation: 'none' }} />
        <Stack.Screen name="driver-availability" />
        <Stack.Screen name="driver-demand-zones" />
        <Stack.Screen name="booking/change-driver/[id]" />
        <Stack.Screen name="booking/navigate/[id]" />
        <Stack.Screen name="booking/payment" />
        <Stack.Screen name="bookings" />
        <Stack.Screen name="guest-rides" />
        <Stack.Screen name="ride-rescue" />
        <Stack.Screen name="chat/[id]" />
        <Stack.Screen name="driver/[id]" />
        <Stack.Screen name="driver-earnings" />
        <Stack.Screen name="driver-qr" />
        <Stack.Screen name="professional-card" />
        <Stack.Screen name="edit-profile" />
        <Stack.Screen name="favorite-locations" />
        <Stack.Screen name="invite" options={{ presentation: modalPresentation }} />
        <Stack.Screen name="my-requests" />
        <Stack.Screen name="messages" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="passenger/[id]" />
        <Stack.Screen name="public-profile/[id]" />
        <Stack.Screen name="payment-history" />
        <Stack.Screen name="publish" options={{ presentation: 'card' }} />
        <Stack.Screen name="rate/[id]" options={{ presentation: 'card' }} />
        <Stack.Screen name="recurring-trips" />
        <Stack.Screen name="referrals" />
        <Stack.Screen name="report" />
        <Stack.Screen name="request/[id]" />
        <Stack.Screen name="request/index" options={{ presentation: 'card' }} />
        <Stack.Screen name="request-create" options={{ presentation: 'card' }} />
        <Stack.Screen name="request-details/[id]" />
        <Stack.Screen name="requests" />
        <Stack.Screen name="search" options={{ presentation: 'card' }} />
        <Stack.Screen name="security" />
        <Stack.Screen name="services/[id]" />
        <Stack.Screen name="services/document-contract" />
        <Stack.Screen name="services/mes-contrats" />
        <Stack.Screen name="services/edit" />
        <Stack.Screen name="services/index" />
        <Stack.Screen name="services/history" />
        <Stack.Screen name="services/catalogue" />
        <Stack.Screen name="services/catalogue/[id]" />
        <Stack.Screen name="services/purchases" />
        <Stack.Screen name="services/purchases/[id]" />
        <Stack.Screen name="services/credit/index" />
        <Stack.Screen name="services/credit/product/[kind]" />
        <Stack.Screen name="services/credit/repayments" />
        <Stack.Screen name="services/credit/[id]" />
        <Stack.Screen name="services/fleet" />
        <Stack.Screen name="services/fleet-applications" />
        <Stack.Screen name="services/fleet-payments/[id]" />
        <Stack.Screen name="services/new" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="subscriptions/payment" />
        <Stack.Screen name="support" />
        <Stack.Screen name="trip/[id]" />
        <Stack.Screen name="trip/manage/[id]" />
        <Stack.Screen name="trip/navigate/[id]" />
        <Stack.Screen name="verification" />
        <Stack.Screen name="wallet" />
      </Stack.Protected>
    </Stack>
  );
}
