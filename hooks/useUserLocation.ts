import * as Location from 'expo-location';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { subscribeRideLocation } from '@/services/rideLocationStream';
import { normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
import { requestCurrentLocation } from '@/services/currentLocationRequest';
import { requestLocationPermission } from '@/services/locationPermissionWait';
import { readLocationNative } from '@/services/locationNativeDeadline';
import { isUsableLocationFix } from '@/services/locationFix';

import { selectPermissionStatus, selectUserTrackedLocation } from '@/store/selectors';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import {
  setLastKnownLocation,
  setLocationPermission,
  setTrackingEnabled,
} from '@/store/slices/locationSlice';

type UserLocationOptions = {
  autoRequest?: boolean;
  /** Home can observe existing access without opening an OS dialog on launch. */
  promptOnMount?: boolean;
  trackingProfile?: 'nearby' | 'navigation';
  rideLocationKey?: string | null;
  /** A passenger browsing Home needs a fix, not a persistent GPS subscription. */
  continuous?: boolean;
};

export function useUserLocation(options: UserLocationOptions = { autoRequest: true }) {
  const dispatch = useAppDispatch();
  const permissionStatus = useAppSelector(selectPermissionStatus);
  const lastKnownLocation = useAppSelector(selectUserTrackedLocation);
  const userId = useAppSelector(state => state.auth.user?.id);
  const watcherRef = useRef<Location.LocationSubscription | null>(null);
  const watcherGenerationRef = useRef(0);
  const passiveRequestRef = useRef<AbortController | null>(null);
  const passiveCompleteRef = useRef(false);
  const bootstrapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const permissionInFlightRef = useRef<Promise<Location.LocationPermissionResponse> | null>(null);
  const manualRequestRef = useRef<{ controller: AbortController; promise: Promise<Location.LocationObject | null> } | null>(null);
  const automaticPermissionAttemptedRef = useRef(false);
  const isNearbyTracking = options.trackingProfile === 'nearby';
  const rideLocationKey = options.rideLocationKey;
  const sharedLocationKey = rideLocationKey ?? (isNearbyTracking && userId ? `nearby:${userId}` : null);

  const stopWatching = useCallback(() => {
    if (bootstrapTimerRef.current) clearTimeout(bootstrapTimerRef.current);
    bootstrapTimerRef.current = null;
    passiveRequestRef.current?.abort();
    passiveRequestRef.current = null;
    passiveCompleteRef.current = false;
    manualRequestRef.current?.controller.abort();
    manualRequestRef.current = null;
    watcherGenerationRef.current += 1;
    watcherRef.current?.remove();
    watcherRef.current = null;
    dispatch(setTrackingEnabled(false));
  }, [dispatch]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; stopWatching(); };
  }, [stopWatching]);

  const getPermission = useCallback((allowPrompt: boolean) => {
    if (permissionInFlightRef.current) return permissionInFlightRef.current;
    const generation = watcherGenerationRef.current;
    const pending = (async () => {
      let permission = await readLocationNative(Location.getForegroundPermissionsAsync());
      if (mountedRef.current && generation === watcherGenerationRef.current
        && AppState.currentState === 'active' && allowPrompt && permission.status !== Location.PermissionStatus.GRANTED
        && permission.canAskAgain !== false) {
        permission = await requestLocationPermission(() => Location.requestForegroundPermissionsAsync(),
          () => mountedRef.current && generation === watcherGenerationRef.current, true);
      }
      return permission;
    })();
    permissionInFlightRef.current = pending;
    const clear = () => { if (permissionInFlightRef.current === pending) permissionInFlightRef.current = null; };
    void pending.then(clear, clear);
    return pending;
  }, []);

  const startWatching = useCallback(async () => {
    if (!mountedRef.current || AppState.currentState !== 'active' || watcherRef.current) return;
    const generation = watcherGenerationRef.current + 1;
    watcherGenerationRef.current = generation;

    try {
      const enabled = await readLocationNative(Location.hasServicesEnabledAsync());
      if (!mountedRef.current || generation !== watcherGenerationRef.current || AppState.currentState !== 'active') {
        return;
      }

      dispatch(setTrackingEnabled(enabled));
      if (!enabled) {
        return;
      }

      if (options.continuous === false && !rideLocationKey) {
        if (passiveCompleteRef.current) return;
        passiveRequestRef.current?.abort();
        const controller = new AbortController();
        passiveRequestRef.current = controller;
        try {
          const location = await requestCurrentLocation(isNearbyTracking, controller.signal, { fallback: false });
          if (!location || controller.signal.aborted || !mountedRef.current ||
              generation !== watcherGenerationRef.current || AppState.currentState !== 'active') return;
          const coordinate = normalizeTripMapCoordinate(location.coords.latitude, location.coords.longitude);
          if (coordinate) {
            passiveCompleteRef.current = true;
            dispatch(setLastKnownLocation({ coords: coordinate,
              timestamp: location.timestamp, accuracy: location.coords.accuracy }));
          }
        } finally {
          if (passiveRequestRef.current === controller) passiveRequestRef.current = null;
        }
        return;
      }

      const watchOptions: Location.LocationOptions = {
        accuracy: isNearbyTracking ? Location.Accuracy.Balanced : Location.Accuracy.High,
        timeInterval: isNearbyTracking ? 15000 : 5000,
        // A shared ride fallback must retain stationary boarding samples.
        distanceInterval: rideLocationKey ? 0 : isNearbyTracking ? 50 : 25,
        // Passive tracking must not open an Android settings activity on every resume.
        mayShowUserSettingsDialog: false,
      };
      let lastPublishedAt = -Infinity;
      let receivedFix = false;
      const onLocation = (location: Location.LocationObject) => {
        if (generation !== watcherGenerationRef.current || AppState.currentState !== 'active') return;
        if (!isUsableLocationFix(location, 120_000, 1000)) return;
        const coordinate = normalizeTripMapCoordinate(location.coords.latitude, location.coords.longitude);
        if (!coordinate) return;
        receivedFix = true;
        if (bootstrapTimerRef.current) clearTimeout(bootstrapTimerRef.current);
        bootstrapTimerRef.current = null;
        passiveRequestRef.current?.abort();
        passiveRequestRef.current = null;
        // iOS ignores timeInterval. Limit Redux/UI updates, never the native ride progress stream.
        const now = Date.now();
        if (now - lastPublishedAt < (isNearbyTracking ? 15000 : 5000)) return;
        lastPublishedAt = now;
        dispatch(setLastKnownLocation({
          coords: coordinate,
          timestamp: location.timestamp,
          accuracy: location.coords.accuracy,
        }));
      };
      const subscription = sharedLocationKey
        ? subscribeRideLocation(sharedLocationKey, watchOptions, onLocation, rideLocationKey ? undefined : 120_000)
        : await Location.watchPositionAsync(watchOptions, onLocation);

      if (generation !== watcherGenerationRef.current) {
        subscription.remove();
        return;
      }

      watcherRef.current = subscription;
      if (isNearbyTracking && !rideLocationKey && !receivedFix) {
        // A silent balanced watcher must not leave Home empty forever. One bounded
        // high-accuracy bootstrap, cancelled as soon as the shared/native stream delivers.
        bootstrapTimerRef.current = setTimeout(() => {
          bootstrapTimerRef.current = null;
          if (!mountedRef.current || generation !== watcherGenerationRef.current ||
              AppState.currentState !== 'active' || receivedFix) return;
          const controller = new AbortController(); passiveRequestRef.current = controller;
          void requestCurrentLocation(false, controller.signal, { requiredAccuracy: 250, fallback: false })
            .then(location => { if (location && !controller.signal.aborted) onLocation(location); })
            .catch(() => { /* A failed bootstrap leaves the shared stream and manual retry available. */ })
            .finally(() => { if (passiveRequestRef.current === controller) passiveRequestRef.current = null; });
        }, 3000);
      }
    } catch (error) {
      console.warn('Impossible de suivre la position', error);
    }
  }, [dispatch, isNearbyTracking, options.continuous, rideLocationKey, sharedLocationKey]);

  const requestPermission = useCallback(async (allowPrompt = true) => {
    const generation = watcherGenerationRef.current;
    try {
      const { status } = await getPermission(allowPrompt);
      if (!mountedRef.current || generation !== watcherGenerationRef.current) return;
      dispatch(setLocationPermission(status));

      if (status === Location.PermissionStatus.GRANTED) {
        await startWatching();
      }
    } catch (error) {
      if (!mountedRef.current || generation !== watcherGenerationRef.current) return;
      console.warn('Vérification de la permission de localisation indisponible', error);
      // A native timeout is not a user refusal. Keep the last known grant and allow retry.
    }
  }, [dispatch, getPermission, startWatching]);

  const getCurrentLocation = useCallback(() => {
    if (manualRequestRef.current) return manualRequestRef.current.promise;
    const controller = new AbortController();
    const isCurrent = () => mountedRef.current && !controller.signal.aborted;
    let activityListener: ReturnType<typeof AppState.addEventListener> | undefined;
    const promise = (async () => {
      try {
        const { status } = await getPermission(true);
        if (!isCurrent()) return null;
        dispatch(setLocationPermission(status));
        if (status !== Location.PermissionStatus.GRANTED) return null;

        const enabled = await readLocationNative(Location.hasServicesEnabledAsync());
        if (!isCurrent() || AppState.currentState !== 'active') return null;
        dispatch(setTrackingEnabled(enabled));
        if (!enabled) return null;

        activityListener = AppState.addEventListener('change', state => {
          if (state === 'background') controller.abort();
        });
        const location = await requestCurrentLocation(isNearbyTracking, controller.signal, { fallback: false });
        if (!isCurrent() || !location) return null;
        const coordinate = normalizeTripMapCoordinate(location.coords.latitude, location.coords.longitude);
        if (!coordinate) return null;
        dispatch(setLastKnownLocation({
          coords: coordinate,
          timestamp: location.timestamp,
          accuracy: location.coords.accuracy,
        }));
        return location;
      } catch (error) {
        console.warn('Impossible de récupérer la position actuelle', error);
        return null;
      } finally {
        activityListener?.remove();
        if (manualRequestRef.current?.controller === controller) manualRequestRef.current = null;
      }
    })();
    manualRequestRef.current = { controller, promise };
    return promise;
  }, [dispatch, getPermission, isNearbyTracking]);

  useEffect(() => {
    if (!options.autoRequest) {
      return;
    }

    let cancelled = false;
    let pendingStart: Promise<void> | null = null;
    let backgroundStopTimeout: ReturnType<typeof setTimeout> | null = null;

    const clearBackgroundStop = () => {
      if (backgroundStopTimeout) {
        clearTimeout(backgroundStopTimeout);
        backgroundStopTimeout = null;
      }
    };

    const syncWatcherWithAppState = (state = AppState.currentState) => {
      if (cancelled) return;
      if (state === 'active') {
        clearBackgroundStop();
        if (watcherRef.current || pendingStart) {
          return;
        }

        const allowPrompt = options.promptOnMount !== false && !automaticPermissionAttemptedRef.current;
        automaticPermissionAttemptedRef.current = true;
        const started = requestPermission(allowPrompt);
        pendingStart = started;
        void started.finally(() => { if (pendingStart === started) pendingStart = null; });
        return;
      }

      clearBackgroundStop();
      backgroundStopTimeout = setTimeout(() => {
        backgroundStopTimeout = null;
        if (!cancelled && AppState.currentState !== 'active') {
          pendingStart = null;
          stopWatching();
        }
      }, 2_000);
    };

    syncWatcherWithAppState();
    const subscription = AppState.addEventListener('change', syncWatcherWithAppState);

    return () => {
      cancelled = true;
      subscription.remove();
      clearBackgroundStop();
      stopWatching();
    };
  }, [options.autoRequest, options.promptOnMount, requestPermission, stopWatching]);

  return {
    permissionStatus,
    lastKnownLocation,
    requestPermission,
    getCurrentLocation,
    startWatching,
    stopWatching,
  };
}
