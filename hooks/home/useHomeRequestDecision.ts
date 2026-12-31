import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { schedulePreview } from '@/features/request-detail/scheduleConflict';
import type { Href, Router } from 'expo-router';
import type { TripRequest } from '@/types';
import { homePriorityKeys } from '@/features/home/homePriorityDismissal';
import { isRequestUnassigned, isTripRequestWithinAcceptanceWindow } from '@/features/trip-request/requestExpiration';
import { acceptedRequestVehicleTypes } from '@/features/trip-request/vehicleSelection';
import { normalizeTripRequestVehicleType } from '@/features/request-detail/requestDetailModel';
import { useIdentityCheck } from '@/hooks/useIdentityCheck';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { useAppSelector } from '@/store/hooks';
import { useAcceptTripRequestMutation, useGetTripRequestByIdQuery } from '@/store/api/tripRequestApi';
import { useProposeCounterOfferMutation } from '@/store/api/counterOfferApi';
import { acknowledgeRideAlerts } from '@/services/rideAlertSession';
import { counterOfferPrice } from '@/features/request-detail/counterOfferPolicy';
import { requestUnitPriceInput } from '@/features/trip-request/requestPriceDisplay';
import { useGetVehiclesQuery } from '@/store/api/vehicleApi';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { getApiErrorMessage } from '@/utils/errorHelpers';

type Props = {
  request: TripRequest | null;
  userId?: string;
  enabled: boolean;
  dismissPriority: (key: string) => void;
  router: Router;
  onOpenRequestDetail?: (id: string, destination?: Href) => void;
};

/** Shared Home/post-trip decision. No push listener, audio player, native modal or automatic mutation. */
export function useHomeRequestDecision({ request, userId, enabled, dismissPriority, router, onOpenRequestDetail }: Props) {
  const authenticatedUserId = useAppSelector(state => state.auth.user?.id);
  const version = getTokenSessionVersion();
  const session = useMemo(() => ({ userId, version, mounted: true, active: false, busy: false, leaving: false }), [userId, version]);
  session.active = enabled && Boolean(userId && userId === authenticatedUserId);
  useEffect(() => {
    session.mounted = true;
    return () => { session.mounted = false; };
  }, [session]);
  const [flight, setFlight] = useState<TripRequest | null>(null);
  const [closedKey, setClosedKey] = useState('');
  const [vehicleChoice, setVehicleChoice] = useState({ requestId: '', vehicleId: '' });
  const [failure, setFailure] = useState({ requestId: '', message: '' });
  const pendingRoute = useRef<{ id: string; destination?: Href } | null>(null);
  useEffect(() => {
    setFlight(null);
    setVehicleChoice({ requestId: '', vehicleId: '' });
    setFailure({ requestId: '', message: '' });
    pendingRoute.current = null;
  }, [session]);
  const candidate = flight ?? request;
  const key = candidate ? homePriorityKeys.nearbyRequest(candidate) : '';
  const visible = session.active && !session.leaving && Boolean(candidate && key !== closedKey);
  const readsEnabled = useDisplayReadsEnabled(visible);
  const detail = useGetTripRequestByIdQuery(candidate?.id ?? '', displayReadOptions(readsEnabled, 30_000));
  const vehiclesQuery = useGetVehiclesQuery(undefined, displayReadOptions(readsEnabled));
  const { isIdentityVerified } = useIdentityCheck();
  const [acceptRequest] = useAcceptTripRequestMutation();
  const [proposePrice] = useProposeCounterOfferMutation();
  const stale = candidate?.renewedInvitation && detail.currentData &&
    Date.parse(detail.currentData.updatedAt) < Date.parse(candidate.updatedAt);
  const live = !stale && detail.currentData?.id === candidate?.id ? detail.currentData : undefined;
  const order = live ?? candidate;
  const vehicles = (vehiclesQuery.currentData ?? []).filter(vehicle => vehicle.ownerId === userId && vehicle.isActive !== false &&
    acceptedRequestVehicleTypes(order ?? {}).includes(normalizeTripRequestVehicleType(vehicle.type)));
  const selectedVehicleId = vehicleChoice.requestId === order?.id ? vehicleChoice.vehicleId : '';
  const vehicle = vehicles.find(item => item.id === selectedVehicleId) ?? (vehicles.length === 1 ? vehicles[0] : null);
  const available = Boolean(live && live.passengerId !== userId && isRequestUnassigned(live) &&
    isTripRequestWithinAcceptanceWindow(live) && !live.offers?.some(offer => offer.driverId === userId && offer.status === 'pending'));
  const loading = !live || detail.isFetching || vehiclesQuery.isFetching;
  const readError = detail.isError || vehiclesQuery.isError;
  const conflict = available && !readError ? schedulePreview(live?.driverScheduleConflict, userId, live?.id) : undefined;
  const canAccept = readsEnabled && available && !conflict && Number.isFinite(Date.parse(live?.departureDateMin ?? '')) &&
    isIdentityVerified && Boolean(vehicle) && !loading && !readError && !flight;
  const current = () => session.mounted && getTokenSessionVersion() === version;
  const interactive = () => current() && session.active && AppState.currentState === 'active' && !session.leaving;
  const decision = { canAccept, key, requestId: order?.id, vehicleId: vehicle?.id, seats: order?.numberOfSeats,
    budget: order?.maxPricePerSeat, conflict, ready: readsEnabled && !loading && !flight };
  const latest = useRef(decision);
  latest.current = decision;

  const close = () => {
    if (!interactive() || session.busy || !candidate) return;
    setClosedKey(key);
    dismissPriority(key); // Local presentation only; still available in the full command list.
  };
  const open = (destination?: Href) => {
    if (!interactive() || session.busy || !candidate || latest.current.requestId !== candidate.id) return;
    pendingRoute.current = { id: candidate.id, destination };
    session.leaving = true;
    setClosedKey(key);
  };
  const onDismiss = () => {
    const next = pendingRoute.current;
    pendingRoute.current = null;
    if (next && current() && session.active && AppState.currentState === 'active') {
      if (onOpenRequestDetail) onOpenRequestDetail(next.id, next.destination);
      else router.push(next.destination ?? { pathname: '/request-details/[id]', params: { id: next.id } });
    }
  };
  useEffect(() => {
    if (!enabled) { pendingRoute.current = null; session.leaving = false; }
  }, [enabled, session]);

  const respond = async (choice: 'accept' | { total: string }) => {
    if (!interactive() || session.busy || !canAccept || !latest.current.canAccept ||
      latest.current.key !== key || latest.current.requestId !== live?.id || !live || !vehicle ||
      latest.current.vehicleId !== vehicle.id || latest.current.seats !== live.numberOfSeats || latest.current.budget !== live.maxPricePerSeat ||
      (candidate?.renewedInvitation && !(Date.parse(candidate.renewedInvitation.expiresAt) > Date.now())) ||
      !isTripRequestWithinAcceptanceWindow(live)) return;
    const unit = choice === 'accept' ? null : counterOfferPrice(requestUnitPriceInput(choice.total, live.numberOfSeats, 0));
    if (choice !== 'accept' && (!unit || unit === Number(live.maxPricePerSeat))) return;
    session.busy = true; // Synchronous lock, including two taps before React commits.
    setFlight({ ...live, renewedInvitation: candidate?.renewedInvitation });
    setFailure({ requestId: live.id, message: '' });
    try {
      // Same endpoint as the detail; backend remains authoritative for price, schedule and ownership.
      const departureDate = new Date(Math.min(Math.max(Date.parse(live.departureDateMin), Date.now()), Date.parse(live.departureDateMax)));
      if (unit) {
        await proposePrice({ requestId: live.id, vehicleId: vehicle.id, pricePerSeat: unit }).unwrap();
        if (current()) acknowledgeRideAlerts(alert => alert.recipientId === userId &&
          ((alert.kind === 'nearby' && alert.id === live.id) || (alert.kind === 'dispatch' && alert.data.tripRequestId === live.id)));
      } else {
        await acceptRequest({ tripRequestId: live.id, payload: { vehicleId: vehicle.id,
          departureDate: departureDate.toISOString(), requiresPassengerKyc: false } }).unwrap();
      }
      if (!current()) return;
      // The existing middleware owns the acceptance alert cleanup.
      dismissPriority(key);
      session.leaving = session.active && AppState.currentState === 'active';
      setClosedKey(key);
      if (session.active && AppState.currentState === 'active') pendingRoute.current = { id: live.id };
    } catch (error) {
      if (current() && session.active && (error as { status?: number })?.status === 409) void detail.refetch().catch(() => {});
      if (current()) setFailure({ requestId: live.id,
        message: getApiErrorMessage(error, unit ? 'Envoi non confirmé. Vérifiez la commande.'
          : 'Acceptation non confirmée. Vérifiez la connexion ou ouvrez les détails.') });
    } finally {
      session.busy = false;
      if (current()) setFlight(null);
    }
  };
  const retry = () => {
    if (!interactive() || !readsEnabled || session.busy) return;
    void detail.refetch().catch(() => {});
    void vehiclesQuery.refetch().catch(() => {});
  };
  return { order, visible, vehicles, vehicle, canAccept, loading, readError, available, isIdentityVerified,
    busy: Boolean(flight), error: failure.requestId === order?.id ? failure.message : '',
    selectVehicle: (vehicleId: string) => {
      if (interactive() && !session.busy && order) setVehicleChoice({ requestId: order.id, vehicleId });
    }, conflict, openConflict: (action: 'edit' | 'manage') => {
      const destination = conflict?.[action];
      const current = latest.current.conflict?.[action];
      if (current && latest.current.ready && destination?.params.id === current.params.id &&
          current.pathname === destination.pathname && live && isTripRequestWithinAcceptanceWindow(live)) open(current);
    }, close, openDetails: () => open(), onDismiss, accept: () => respond('accept'), propose: (total: string) => respond({ total }), retry };
}
