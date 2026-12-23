import { evaluateBackgroundTripEnd } from './background/driverTripCompletion';
import { locationBatch } from './background/locationBatch';
import { createLocationSendGate } from './background/locationSendGate';
import { latestLocation as selectLatestLocation } from './background/latestLocation';
import { isDriverBackgroundLocationAvailable } from './background/driverTaskLifecycle';
import { reserveDriverGpsStart, startDriverGpsProfile, stopDriverGpsProfile, stopDriverGpsIfIdle } from './background/driverGpsProfile';
import { DRIVER_BACKGROUND_LOCATION_TASK } from './background/driverTaskName';
import { getRtkErrorStatus, getRtkErrorMessage, shouldBackOffAfterBackgroundResponse, isTerminalDriverTrackingResponse } from './background/driverTrackingErrors';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { readLocationNative } from './locationNativeDeadline';
import { requestLocationPermission } from './locationPermissionWait';
import { Platform } from 'react-native';
import { isLocationDeliveryPending, recordLocationDelivery, wasLocationDeliveredRecently } from './locationDelivery';
import { publishNativeRideLocation } from './rideLocationStream';

import { ACTIVE_RIDE_BACKGROUND_SEND_INTERVAL_MS } from '@/constants/rideProgress';
import { getActiveDriverBackgroundTripSession, updateActiveDriverBackgroundTripSession, type DriverBackgroundLocationCoordinate } from '@/services/driverBackgroundLocationSession';
import { hasRecoverableSession, handle401Error } from '@/services/tokenRefresh';
import { driverRequests } from './background/rideRequests';

import { normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
export { DRIVER_BACKGROUND_LOCATION_TASK } from './background/driverTaskName';

const BACKGROUND_LOCATION_FETCH_TIMEOUT_MS = 18_000;
const BACKGROUND_LOCATION_FAILURE_BACKOFF_MS = 30_000;
const BACKGROUND_PERMISSION_RETRY_COOLDOWN_MS = 10 * 60_000;

let lastBackgroundPermissionDeniedAt = 0;
const driverLocationGate = createLocationSendGate();

type BackgroundLocationTaskData = {
  locations?: Location.LocationObject[];
};

type StartDriverBackgroundLocationTrackingOptions = {
  arrivalCoordinate?: DriverBackgroundLocationCoordinate | null;
  lastDriverCoordinate?: DriverBackgroundLocationCoordinate | null;
  autoCompleteDistanceMeters?: number;
  autoCompleteDwellMs?: number;
  requestMissingPermissions?: boolean;
};

async function putDriverLocation(tripId: string, location: Location.LocationObject, locations: Location.LocationObject[] = [location]) {
  const coordinate = normalizeTripMapCoordinate(
    location.coords.latitude,
    location.coords.longitude,
  );

  if (!coordinate) {
    return false;
  }

  const now = Date.now();
  if (
    isLocationDeliveryPending(`driver:${tripId}`) ||
    wasLocationDeliveredRecently(`driver:${tripId}`, 4000, 'rest')
  ) {
    return false;
  }

  const lease = driverLocationGate.acquire(tripId, now, ACTIVE_RIDE_BACKGROUND_SEND_INTERVAL_MS);
  if (!lease) return false;

  try {
    if (!(await hasRecoverableSession({ throwOnError: true }))) {
      if (lease.isCurrent()) await stopDriverGpsProfile(tripId);
      return false;
    }
    if (!lease.isCurrent()) return false;

    const payload = {
      samples: locationBatch(locations),
      tripId,
      coordinates: [coordinate.longitude, coordinate.latitude] as [number, number],
      ...(typeof location.coords.accuracy === 'number' &&
      Number.isFinite(location.coords.accuracy) &&
      location.coords.accuracy >= 0
        ? { accuracy: location.coords.accuracy }
        : {}),
      ...(typeof location.coords.speed === 'number' &&
      Number.isFinite(location.coords.speed) &&
      location.coords.speed >= 0
        ? { speed: location.coords.speed }
        : {}),
      ...(typeof location.coords.heading === 'number' &&
      Number.isFinite(location.coords.heading) &&
      location.coords.heading >= 0
        ? { heading: location.coords.heading }
        : {}),
      ...(Number.isFinite(location.timestamp)
        ? { recordedAt: new Date(location.timestamp).toISOString() }
        : {}),
    };

    const send = async () => {
      const { store, tripApi } = driverRequests();
      const request = store.dispatch(
        tripApi.endpoints.updateDriverLocation.initiate(payload),
      );
      const timeout = setTimeout(
        () => request.abort(),
        BACKGROUND_LOCATION_FETCH_TIMEOUT_MS,
      );

      try {
        return await request;
      } finally {
        clearTimeout(timeout);
        request.reset();
      }
    };

    let result = await send();
    if (!lease.isCurrent()) return false;
    if (getRtkErrorStatus(result.error) === 401 && (await handle401Error()) && lease.isCurrent()) {
      result = await send();
    }
    if (!lease.isCurrent()) return false;

    if (result.error || !result.data) {
      lease.record(now);
      const responseStatus = getRtkErrorStatus(result.error);
      const responseMessage = getRtkErrorMessage(result.error);
      if (isTerminalDriverTrackingResponse(responseStatus, responseMessage)) {
        await stopDriverGpsProfile(tripId);
      } else if (shouldBackOffAfterBackgroundResponse(responseStatus)) {
        lease.record(Date.now(), BACKGROUND_LOCATION_FAILURE_BACKOFF_MS);
      }
      console.warn('[DriverBackgroundLocation] Position non envoyée:', {
        status: responseStatus,
        tripId,
      });
      return false;
    }

    lease.record(now);
    recordLocationDelivery(`driver:${tripId}`);
    return true;
  } catch (error) {
    lease.record(Date.now(), BACKGROUND_LOCATION_FAILURE_BACKOFF_MS);
    console.warn('[DriverBackgroundLocation] Envoi impossible:', error);
    return false;
  } finally {
    lease.release();
  }
}

const defineDriverBackgroundLocationTask = () => {
  try {
    if (Platform.OS === 'web') {
      return;
    }

    if (TaskManager.isTaskDefined(DRIVER_BACKGROUND_LOCATION_TASK)) {
      return;
    }

    TaskManager.defineTask<BackgroundLocationTaskData>(DRIVER_BACKGROUND_LOCATION_TASK, async ({
      data,
      error,
    }) => {
      if (error) {
        console.warn('[DriverBackgroundLocation] Task error:', error);
        return;
      }

      try {
        const session = await getActiveDriverBackgroundTripSession();
        const tripId = session?.tripId ?? null;
        if (!tripId) {
          await stopDriverGpsIfIdle();
          return;
        }

        const locations = data?.locations ?? [];
        const latestLocation = selectLatestLocation(locations);

        if (!latestLocation) {
          return;
        }

        publishNativeRideLocation(`driver:${tripId}`, latestLocation);
        await putDriverLocation(tripId, latestLocation, locations);
        await evaluateBackgroundTripEnd(tripId, locations);
      } catch (taskError) {
        console.warn('[DriverBackgroundLocation] Tâche ignorée après une erreur :', taskError);
      }
    });
  } catch (error) {
    console.warn('[DriverBackgroundLocation] Definition task impossible:', error);
  }
};

defineDriverBackgroundLocationTask();

export async function startDriverBackgroundLocationTracking(
  tripId: string,
  options: StartDriverBackgroundLocationTrackingOptions = {},
) {
  if (!tripId) {
    return false;
  }

  const generation = reserveDriverGpsStart(tripId);
  try {
    if (!(await readLocationNative(isDriverBackgroundLocationAvailable()))) {
      return false;
    }

    const foregroundPermission = await readLocationNative(Location.getForegroundPermissionsAsync());
    let foregroundStatus = foregroundPermission.status;
    if (
      foregroundStatus !== Location.PermissionStatus.GRANTED &&
      options.requestMissingPermissions
    ) {
      const requestedForeground = await requestLocationPermission(() => Location.requestForegroundPermissionsAsync(), undefined, true);
      foregroundStatus = requestedForeground.status;
    }

    if (foregroundStatus !== Location.PermissionStatus.GRANTED) {
      console.warn('[DriverBackgroundLocation] Permission de premier plan refusée');
      return false;
    }

    const backgroundPermission = await readLocationNative(Location.getBackgroundPermissionsAsync());
    let backgroundStatus = backgroundPermission.status;
    if (
      backgroundStatus !== Location.PermissionStatus.GRANTED &&
      options.requestMissingPermissions
    ) {
      const now = Date.now();
      if (
        lastBackgroundPermissionDeniedAt > 0 &&
        now - lastBackgroundPermissionDeniedAt < BACKGROUND_PERMISSION_RETRY_COOLDOWN_MS
      ) {
        return false;
      }

      const requestedBackground = await requestLocationPermission(() => Location.requestBackgroundPermissionsAsync(), undefined, true);
      backgroundStatus = requestedBackground.status;
    }

    if (backgroundStatus !== Location.PermissionStatus.GRANTED) {
      lastBackgroundPermissionDeniedAt = Date.now();
      console.warn('[DriverBackgroundLocation] Permission d’arrière-plan refusée');
      return false;
    }

    const servicesEnabled = await readLocationNative(Location.hasServicesEnabledAsync());
    if (!servicesEnabled) {
      console.warn('[DriverBackgroundLocation] Services de localisation desactives');
      return false;
    }

    return await startDriverGpsProfile(tripId, generation, options);
  } catch (error) {
    console.warn('[DriverBackgroundLocation] Demarrage ignore après erreur:', error);
    return false;
  }
}

export async function updateDriverBackgroundLocationCheckpoint(
  tripId: string,
  coordinate: DriverBackgroundLocationCoordinate,
) {
  if (!tripId) {
    return;
  }

  await updateActiveDriverBackgroundTripSession((session) => {
    if (session.tripId !== tripId) {
      return session;
    }

    return {
      ...session,
      lastDriverCoordinate: coordinate,
    };
  });
}

export async function stopDriverBackgroundLocationTracking(tripId?: string | null) {
  driverLocationGate.reset(tripId);
  try {
    await stopDriverGpsProfile(tripId);
  } catch (error) {
    console.warn('[DriverBackgroundLocation] Stop ignore après erreur:', error);
  }
}
