import * as Location from 'expo-location';
import { useEffect } from 'react';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { useAppSelector } from '@/store/hooks';
import { selectIsAuthenticated } from '@/store/selectors';
import { useGetCurrentUserQuery } from '@/store/api/userApi';
import { useDriverDispatchStatusQuery } from '@/store/api/driverDispatchApi';
import { isDriverAccount } from '@/utils/accountRole';
import { requestCurrentLocation } from '@/services/currentLocationRequest';
import { AppState } from 'react-native';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { ensureNearbyDriverLocation, hasActiveRideLocationSession, pauseNearbyDriverLocation,
  subscribeNearbyDriverLocation, isNearbyDriverLocationEnabled } from '@/services/nearbyDriverLocation';
import { readLocationNative } from '@/services/locationNativeDeadline';
import { needsNearbyDriverPosition, sendNearbyDriverPosition } from '@/services/nearbyDriverPositionDelivery';
import { NEARBY_DRIVER_INTERVAL_MS, shouldSendNearbyDriverPosition } from '@/services/nearbyDriverLocationPolicy';
import { getTokenSessionVersion } from '@/services/tokenSession';

/** Explicit driver availability is independent of connectivity and of active-ride GPS. */
export function DriverPresenceCoordinator() {
  const authenticated = useAppSelector(selectIsAuthenticated);
  const signingOut = useAppSelector(state => Boolean(state.auth.logoutRequestId));
  const active = useAppIsActive();
  const readsEnabled = useDisplayReadsEnabled(active && authenticated && !signingOut);
  const { data: user } = useGetCurrentUserQuery(undefined, displayReadOptions(readsEnabled));
  const driver = isDriverAccount(user);
  const userId = user?.id;
  const { data: state } = useDriverDispatchStatusQuery(undefined, {
    ...displayReadOptions(readsEnabled && driver),
  });
  const automatic = state?.enabled && state.automatic && state.driverOnline !== false;
  useEffect(() => {
    if (authenticated && (state?.enabled === false || state?.driverOnline === false || (user && !driver))) {
      void pauseNearbyDriverLocation().catch(() => undefined);
    }
  }, [authenticated, driver, state?.enabled, state?.driverOnline, user]);
  // Entry routing observes this cache and verifies offers after ongoing rides.
  // Presence/GPS must never navigate independently of that arbitration.
  useEffect(() => {
    if (!readsEnabled || !automatic || !driver || !userId) return;
    const controller = new AbortController();
    const version = getTokenSessionVersion();
    const current = () => !controller.signal.aborted && AppState.currentState === 'active' && version === getTokenSessionVersion();
    let busy = false;
    let nextGpsAt = 0;
    let misses = 0;
    const deferGps = () => { nextGpsAt = Date.now() + Math.min(120_000, 30_000 * 2 ** Math.min(misses++, 2)); };
    let nativeCheckedAt = -Infinity;
    const refresh = async (forceNativeCheck = false) => {
      if (busy || controller.signal.aborted || AppState.currentState !== 'active') return;
      const checkNative = forceNativeCheck || Date.now() - nativeCheckedAt >= 180_000;
      // This lightweight foreground clock only reads in-memory delivery state.
      // Avoid repeatedly waking the radio or a high-accuracy watch without a usable fix.
      if (!forceNativeCheck && Date.now() < nextGpsAt) return;
      if (!checkNative && !needsNearbyDriverPosition(userId)) return;
      busy = true;
      try {
        // The mutation returns the authoritative status; no extra GET before every fix.
        if (!await isNearbyDriverLocationEnabled(userId) || await hasActiveRideLocationSession() || !current()) return;
        if (checkNative) {
          nativeCheckedAt = Date.now();
          await ensureNearbyDriverLocation(userId, current).catch(() => false);
        }
        // Send a first fresh fix immediately and recover missed native delivery.
        // A healthy recent acknowledgement avoids an additional one-shot GPS read.
        if (!current() || !needsNearbyDriverPosition(userId)) return;
        const permission = await readLocationNative(Location.getForegroundPermissionsAsync());
        if (!permission.granted || !current()) { deferGps(); return; }
        const position = await requestCurrentLocation(true, controller.signal, { maxAge: 10_000, requiredAccuracy: 100,
          fallback: false, allowHighAccuracyFallback: false });
        if (!position || !shouldSendNearbyDriverPosition(null, position, 0)) { deferGps(); return; }
        misses = 0; nextGpsAt = 0;
        if (!current() || !await isNearbyDriverLocationEnabled(userId) || await hasActiveRideLocationSession()) return;
        await sendNearbyDriverPosition(userId, position, current);
      } catch { deferGps(); }
      finally { busy = false; }
    };
    void refresh();
    const unsubscribe = subscribeNearbyDriverLocation(() => { void refresh(true); });
    const timer = setInterval(() => { void refresh(); }, NEARBY_DRIVER_INTERVAL_MS);
    return () => { clearInterval(timer); unsubscribe(); controller.abort(); };
  }, [readsEnabled, automatic, driver, userId]);
  return null;
}
