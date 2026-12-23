import * as Location from 'expo-location';
import { requestCurrentLocation } from '@/services/currentLocationRequest';
import { requestLocationPermission, waitForLocationPermission as wait } from '@/services/locationPermissionWait';
import { hasActiveRideLocationSession, isNearbyDriverLocationEnabled, pauseNearbyDriverLocation } from '@/services/nearbyDriverLocation';
import { isUsableNearbyDriverPosition } from '@/services/nearbyDriverLocationPolicy';
import { acknowledgeDiscoveryPosition } from '@/services/nearbyDriverPositionDelivery';
import type { DriverDispatchStatus, PresenceInput } from '@/store/api/driverDispatchApi';

/** Only this deliberate action may enable dispatch. No queue or replay across a session change. */
export async function changeDriverAvailability(userId: string, online: boolean, signal: AbortSignal,
  current: () => boolean, send: (body: PresenceInput) => Promise<DriverDispatchStatus>) {
  const valid = () => !signal.aborted && current();
  if (!valid()) return;
  if (!online) {
    const result = await send({ available: false });
    if (!valid()) return;
    if (result.driverOnline !== false) return 'Réessayez';
    await pauseNearbyDriverLocation().catch(() => undefined);
    return;
  }
  const [enabled, ride, services, permission] = await wait(Promise.all([
    isNearbyDriverLocationEnabled(userId), hasActiveRideLocationSession(),
    Location.hasServicesEnabledAsync(), Location.getForegroundPermissionsAsync(),
  ]), signal);
  if (!valid()) return;
  if (!enabled) return 'Activez le partage';
  if (ride) return 'Trajet en cours';
  if (!services) return 'Activez le GPS';
  if (!permission.granted) {
    if (!permission.canAskAgain || !(await wait(requestLocationPermission(
      () => Location.requestForegroundPermissionsAsync(), valid), signal, null)).granted) return 'Autorisez le GPS';
  }
  if (!valid()) return;
  const fix = await requestCurrentLocation(true, signal, { maxAge: 10_000, requiredAccuracy: 100, fallback: false });
  if (!valid()) return;
  if (!fix || !isUsableNearbyDriverPosition(fix) || Date.now() - fix.timestamp > 15_000 ||
      fix.coords.accuracy == null || fix.coords.accuracy > 100) return 'GPS à vérifier';
  if (!await wait(isNearbyDriverLocationEnabled(userId), signal)) return 'Activez le partage';
  if (await wait(hasActiveRideLocationSession(), signal)) return 'Trajet en cours';
  if (!valid()) return;
  const { latitude, longitude, accuracy } = fix.coords;
  const result = await send({ available: true, position: { latitude, longitude, accuracy,
    recordedAt: new Date(fix.timestamp).toISOString() } });
  if (result.driverOnline !== true) return 'Activation à vérifier';
  if (valid()) acknowledgeDiscoveryPosition(userId, fix);
}
