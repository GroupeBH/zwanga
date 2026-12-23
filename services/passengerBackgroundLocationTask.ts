import { getBookingSnapshot, getTripSnapshot } from './background/passengerTrackingReads';
import { locationBatch } from './background/locationBatch';
import { createLocationSendGate } from './background/locationSendGate';
import { latestLocation as selectLatestLocation } from './background/latestLocation';
import { FETCH_TIMEOUT_MS, LOCATION_FAILURE_BACKOFF_MS, BACKGROUND_PERMISSION_RETRY_COOLDOWN_MS } from './background/passengerTrackingPolicy';
import { getActiveTrackingSession } from './background/passengerTaskLifecycle';
import { applyPassengerGpsProfile, stopPassengerGpsProfile, startPassengerGpsProfile,
  updatePassengerGpsProfile, reservePassengerGpsStart, stopPassengerGpsIfIdle } from './background/passengerGpsProfile';
import { PassengerTrackingSession, PassengerTrackingReadiness } from './background/passengerTrackingTypes';
import { PASSENGER_BACKGROUND_LOCATION_TASK } from './background/passengerTaskName';
import { getRtkErrorStatus, getRtkErrorMessage, shouldBackOffAfterBackgroundResponse, isInactiveTripResponse, isTerminalPassengerTrackingResponse } from './background/passengerTrackingErrors';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { readLocationNative } from './locationNativeDeadline';
import { requestLocationPermission } from './locationPermissionWait';
import { Platform } from 'react-native';
import { isLocationDeliveryPending, recordLocationDelivery, wasLocationDeliveredRecently } from './locationDelivery';
import { publishNativeRideLocation } from './rideLocationStream';

import { ACTIVE_RIDE_BACKGROUND_SEND_INTERVAL_MS } from '@/constants/rideProgress';
import { hasRecoverableSession, handle401Error } from '@/services/tokenRefresh';
import { passengerRequests } from './background/rideRequests';

import { normalizeTripMapCoordinate } from '@/utils/tripCoordinates';
import { hasPassengerFinishedRide } from '@/features/activity/tripParticipation';
import { passengerWaitingInterval } from './background/passengerWaitingPolicy';
import { checkBackgroundPassengerApproach } from './background/passengerApproachWakeup';
export { PASSENGER_BACKGROUND_LOCATION_TASK } from './background/passengerTaskName';
const passengerLocationGate = createLocationSendGate();
let lastBackgroundPermissionDeniedAt = 0;
let lastTripStatusCheckAt = 0;
let lastCheckedBookingId: string | null = null;
let readinessFlight: { key: string; promise: Promise<PassengerTrackingReadiness> } | null = null;

type BackgroundLocationTaskData = {
  locations?: Location.LocationObject[];
};

type StartOptions = {
  requestMissingPermissions?: boolean;
  tripId?: string | null;
  waitForActiveTrip?: boolean;
  departureTimeMs?: number | null;
};

const stopTrackingSession = stopPassengerGpsProfile;

const readPassengerTrackingReadiness = async (
  session: PassengerTrackingSession,
): Promise<PassengerTrackingReadiness> => {
  if (!session.waitForActiveTrip) {
    return await applyPassengerGpsProfile(session) ? 'active' : 'waiting';
  }

  const now = Date.now();
  if (!(await applyPassengerGpsProfile(session))) return 'waiting';
  if (lastCheckedBookingId === session.bookingId &&
    now - lastTripStatusCheckAt < passengerWaitingInterval(session.departureTimeMs, now)) {
    return 'waiting';
  }
  lastTripStatusCheckAt = now;
  lastCheckedBookingId = session.bookingId;

  try {
    if (!(await hasRecoverableSession({ throwOnError: true }))) return 'terminal';

    const bookingResult = await getBookingSnapshot(session.bookingId);
    const bookingErrorStatus = getRtkErrorStatus(bookingResult.error);
    if (
      bookingErrorStatus === 401 ||
      bookingErrorStatus === 403 ||
      bookingErrorStatus === 404
    ) {
      return 'terminal';
    }
    if (bookingResult.error || !bookingResult.data) return 'waiting';

    const booking = bookingResult.data;
    const bookingStatus = booking.status?.toLowerCase();
    if (hasPassengerFinishedRide(booking) ||
      ['rejected', 'cancelled', 'completed', 'expired'].includes(bookingStatus ?? '')) {
      return 'terminal';
    }

    const resolvedTripId = session.tripId || booking.tripId || booking.trip?.id || null;
    let tripStatus = booking.trip?.status?.toLowerCase() ?? null;

    if (!tripStatus && resolvedTripId) {
      const tripResult = await getTripSnapshot(resolvedTripId);
      const tripErrorStatus = getRtkErrorStatus(tripResult.error);
      if (tripErrorStatus === 401 || tripErrorStatus === 403 || tripErrorStatus === 404) {
        return 'terminal';
      }
      if (tripResult.error || !tripResult.data) return 'waiting';

      tripStatus = tripResult.data.status?.toLowerCase() ?? null;
    }

    if (tripStatus === 'cancelled' || tripStatus === 'completed') {
      return 'terminal';
    }
    if (tripStatus !== 'ongoing' || !['accepted', 'no_show'].includes(bookingStatus ?? '')) {
      return 'waiting';
    }

    const current = await getActiveTrackingSession();
    if (current?.bookingId !== session.bookingId) return 'waiting';
    const activeSession: PassengerTrackingSession = {
      bookingId: session.bookingId,
      tripId: resolvedTripId,
      waitForActiveTrip: false,
    };
    await updatePassengerGpsProfile(activeSession);
    passengerLocationGate.reset(session.bookingId);
    // This batch was acquired in the waiting profile. Only deliver the next precise samples.
    return 'waiting';
  } catch (error) {
    console.warn('[PassengerBackgroundLocation] Verification trajet impossible:', error);
    return 'waiting';
  }
};

const getPassengerTrackingReadiness = (session: PassengerTrackingSession) => {
  const key = `${session.bookingId}:${session.waitForActiveTrip}`;
  if (readinessFlight?.key === key) return readinessFlight.promise;
  const flight = { key, promise: readPassengerTrackingReadiness(session) };
  readinessFlight = flight;
  void flight.promise.finally(() => {
    if (readinessFlight === flight) readinessFlight = null;
  }).catch(() => undefined);
  return flight.promise;
};

async function putPassengerLocation(
  bookingId: string,
  location: Location.LocationObject,
  locations: Location.LocationObject[] = [location],
) {
  const coordinate = normalizeTripMapCoordinate(
    location.coords.latitude,
    location.coords.longitude,
  );
  const now = Date.now();
  if (
    !coordinate ||
    isLocationDeliveryPending(`passenger:${bookingId}`) ||
    wasLocationDeliveredRecently(`passenger:${bookingId}`, 6000, 'rest')
  ) {
    return false;
  }

  const lease = passengerLocationGate.acquire(bookingId, now, ACTIVE_RIDE_BACKGROUND_SEND_INTERVAL_MS);
  if (!lease) return false;

  try {
    if (!(await hasRecoverableSession({ throwOnError: true }))) {
      if (lease.isCurrent()) await stopTrackingSession(bookingId);
      return false;
    }
    if (!lease.isCurrent()) return false;

    const payload = {
      samples: locationBatch(locations),
      bookingId,
      latitude: coordinate.latitude,
      longitude: coordinate.longitude,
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
      recordedAt: new Date(location.timestamp || now).toISOString(),
    };

    const send = async () => {
      const { store, bookingApi } = passengerRequests();
      const request = store.dispatch(
        bookingApi.endpoints.updatePassengerLocation.initiate(payload),
      );
      const timeout = setTimeout(() => request.abort(), FETCH_TIMEOUT_MS);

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
      if (isInactiveTripResponse(responseStatus, responseMessage)) {
        const session = await getActiveTrackingSession();
        if (session?.bookingId === bookingId) {
          await updatePassengerGpsProfile({ ...session, waitForActiveTrip: true });
          lastTripStatusCheckAt = 0;
        }
      } else if (isTerminalPassengerTrackingResponse(responseStatus, responseMessage)) {
        await stopTrackingSession(bookingId);
      } else if (shouldBackOffAfterBackgroundResponse(responseStatus)) {
        lease.record(Date.now(), LOCATION_FAILURE_BACKOFF_MS);
      }
      console.warn('[PassengerBackgroundLocation] Position non envoyée :', {
        bookingId,
        status: responseStatus,
      });
      return false;
    }

    lease.record(now);
    recordLocationDelivery(`passenger:${bookingId}`);
    return true;
  } catch (error) {
    lease.record(Date.now(), LOCATION_FAILURE_BACKOFF_MS);
    console.warn('[PassengerBackgroundLocation] Envoi impossible:', error);
    return false;
  } finally {
    lease.release();
  }
}

export async function sendPassengerLocationSample(
  bookingId: string,
  location: Location.LocationObject,
) {
  if (!bookingId || Platform.OS === 'web') return false;
  return putPassengerLocation(bookingId, location);
}

const definePassengerBackgroundLocationTask = () => {
  try {
    if (
      Platform.OS === 'web' ||
      TaskManager.isTaskDefined(PASSENGER_BACKGROUND_LOCATION_TASK)
    ) {
      return;
    }

    TaskManager.defineTask<BackgroundLocationTaskData>(
      PASSENGER_BACKGROUND_LOCATION_TASK,
      async ({ data, error }) => {
        if (error) {
          console.warn('[PassengerBackgroundLocation] Task error:', error);
          return;
        }

        try {
          const session = await getActiveTrackingSession();
          if (!session) {
            await stopPassengerGpsIfIdle();
            return;
          }

          const readiness = await getPassengerTrackingReadiness(session).catch((error) => {
            console.warn('[PassengerBackgroundLocation] Mise à jour du suivi indisponible:', error);
            return 'waiting' as const;
          });
          if (readiness === 'terminal') {
            await stopTrackingSession(session.bookingId);
            return;
          }
          if (readiness !== 'active') return;

          const latestLocation = selectLatestLocation(data?.locations);
          if (latestLocation) {
            publishNativeRideLocation(`passenger:${session.bookingId}`, latestLocation);
            await Promise.all([
              putPassengerLocation(session.bookingId, latestLocation, data?.locations ?? [latestLocation]),
              checkBackgroundPassengerApproach(session),
            ]);
          }
        } catch (taskError) {
          console.warn('[PassengerBackgroundLocation] Tâche ignorée après une erreur :', taskError);
        }
      },
    );
  } catch (error) {
    console.warn('[PassengerBackgroundLocation] Definition task impossible:', error);
  }
};

definePassengerBackgroundLocationTask();

export async function startPassengerBackgroundLocationTracking(
  bookingId: string,
  options: StartOptions = {},
) {
  if (!bookingId || Platform.OS === 'web') return false;

  const startRevision = reservePassengerGpsStart(bookingId);
  try {
    if (!(await readLocationNative(TaskManager.isAvailableAsync()))) return false;

    const foregroundPermission = await readLocationNative(Location.getForegroundPermissionsAsync());
    let foregroundStatus = foregroundPermission.status;
    if (
      foregroundStatus !== Location.PermissionStatus.GRANTED &&
      options.requestMissingPermissions
    ) {
      foregroundStatus = (await requestLocationPermission(() => Location.requestForegroundPermissionsAsync(), undefined, true)).status;
    }
    if (foregroundStatus !== Location.PermissionStatus.GRANTED) return false;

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
      backgroundStatus = (await requestLocationPermission(() => Location.requestBackgroundPermissionsAsync(), undefined, true)).status;
    }
    if (backgroundStatus !== Location.PermissionStatus.GRANTED) {
      lastBackgroundPermissionDeniedAt = Date.now();
      console.warn('[PassengerBackgroundLocation] Permission d’arrière-plan refusée');
      return false;
    }

    if (!(await readLocationNative(Location.hasServicesEnabledAsync()))) {
      console.warn('[PassengerBackgroundLocation] Services de localisation desactives');
      return false;
    }

    const previousSession = await readLocationNative(getActiveTrackingSession(true));
    const nextSession: PassengerTrackingSession = {
      bookingId,
      tripId: options.tripId?.trim() || null,
      waitForActiveTrip: options.waitForActiveTrip === true,
      departureTimeMs: typeof options.departureTimeMs === 'number' && Number.isFinite(options.departureTimeMs)
        ? options.departureTimeMs : null,
    };
    if (previousSession?.bookingId !== bookingId) {
      passengerLocationGate.reset(bookingId);
      lastTripStatusCheckAt = 0;
    } else if (previousSession.waitForActiveTrip && !nextSession.waitForActiveTrip) {
      lastTripStatusCheckAt = 0;
    }
    return await startPassengerGpsProfile(nextSession, startRevision);
  } catch (error) {
    console.warn('[PassengerBackgroundLocation] Demarrage impossible:', error);
    return false;
  }
}

export async function stopPassengerBackgroundLocationTracking(
  bookingId?: string | null,
) {
  passengerLocationGate.reset(bookingId);
  try {
    await stopTrackingSession(bookingId);
  } catch (error) {
    console.warn('[PassengerBackgroundLocation] Nettoyage impossible:', error);
  }
}
