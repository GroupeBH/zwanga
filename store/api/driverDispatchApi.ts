import { baseApi } from './baseApi';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { inviteAcceptedRequestContact } from '@/store/slices/rideEntrySlice';
import type { RootState } from '@/store';
import { offerClock, offerDeadline, type OfferDeadline } from '@/features/notifications/offerDeadline';
import { hideRefusedRequest } from './trip-request/refusalCache';
import { normalizeDemandZones, type DemandZones, type ZoneCoordinate } from '@/features/demand-zones/demandZonesModel';

export interface DriverDispatchStatus {
  enabled: boolean;
  /** Driver's choice. Availability also accounts for schedule conflicts. */
  driverOnline?: boolean;
  activeTripId?: string | null;
  available: boolean;
  presence?: { vehicleId: string; leaseId: string; seats: number; expiresAt: string;
    updatedAt?: string; discoveryEnabled?: boolean | null } | null;
  pendingOfferId: string | null;
  responseSeconds?: number;
  automatic?: boolean;
  positionFreshSeconds?: number;
  locationPolicy?: 'last_known';
  positionExpires?: boolean;
  needsLocationRefresh?: boolean;
  alertLocationMaxAgeSeconds?: number;
}
type LiveDriverPosition = { latitude: number; longitude: number; accuracy: number; recordedAt: string };
let presenceRevision = 0;
export type PresenceInput = { available: false } | { available: true; position: LiveDriverPosition } | {
  available: true; vehicleId: string; seats: number; latitude: number; longitude: number; leaseId?: string;
};
export interface DispatchOffer {
  id: string; driverId: string; requestId: string; status: string; expiresAt: string;
  serverNow: string; actionable: boolean;
  localDeadline?: OfferDeadline;
  vehicleName?: string | null;
  request: { id: string; passengerName: string; departure: string; arrival: string;
    seats: number; pricePerSeat: number | null; paymentMode: string; vehicleType: string; vehicleTypes?: string[] };
}

export interface NearbyRingingStatus {
  missedCount: number;
  mutedUntil: string | null;
  serverNow: string;
}

export const driverDispatchApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    declineNearbyRequest: builder.mutation<NearbyRingingStatus, string>({
      query: id => ({ url: `/driver-dispatch/nearby-requests/${id}/decline`, method: 'PUT', timeout: 10000 }),
      async onQueryStarted(id, { dispatch, getState, queryFulfilled }) {
        const version = getTokenSessionVersion();
        const userId = (getState() as unknown as RootState).auth.user?.id;
        try {
          await queryFulfilled;
          if (userId && version === getTokenSessionVersion() &&
            (getState() as unknown as RootState).auth.user?.id === userId) dispatch(hideRefusedRequest(id, baseApi));
        } catch { /* A failed refusal must remain visible and retryable. */ }
      },
      invalidatesTags: (_result, error, id) => error ? [] : ['DriverDispatch', 'Notification', 'MyDriverOffers', 'AccountActivity',
        { type: 'TripRequest', id }, { type: 'TripRequest', id: 'LIST' }],
    }),
    respondToBookingInvitation: builder.mutation<unknown, { id: string; accept: boolean }>({
      query: ({ id, accept }) => ({ url: `/bookings/${id}/respond-invitation`, method: 'PUT', body: { accept }, timeout: 10000 }),
      invalidatesTags: ['Booking', 'Trip', 'MyTrips', 'AccountActivity'],
    }),
    driverDispatchStatus: builder.query<DriverDispatchStatus, void>({
      query: () => '/driver-dispatch/status', keepUnusedDataFor: 15,
      providesTags: [{ type: 'DriverDispatch', id: 'PRESENCE' }],
    }),
    recordRideNotificationReceipt: builder.mutation<{ received: boolean; responseWindow?: { offerId: string; expiresAt: string; serverNow: string } }, { notificationId: string; stage: 'received' | 'displayed'; observedAt?: string; source?: 'native' | 'javascript'; failureCode?: string; audioStage?: 'audio_started' | 'audio_failed' | 'audio_suppressed'; audioObservedAt?: string; audioReason?: string }>({
      query: ({ notificationId, ...body }) => ({ url: `/driver-dispatch/notifications/${notificationId}/received`,
        method: 'POST', body, timeout: 4000 }),
      invalidatesTags: result => result?.responseWindow ? ['DriverDispatch'] : [],
    }),
    registerDriverNotifications: builder.mutation<{ registered: boolean }, 2 | 3 | 4 | 5 | 6 | void>({
      query: (version = 2) => ({ url: '/driver-dispatch/notifications', method: 'POST', body: { version } }),
    }),
    setDriverPresence: builder.mutation<DriverDispatchStatus, PresenceInput>({
      query: body => 'position' in body
        ? { url: '/driver-dispatch/online', method: 'PUT', body: body.position, timeout: 10000 }
        : { url: '/driver-dispatch/presence', method: 'PUT', body, timeout: 10000 },
      async onQueryStarted(_body, { dispatch, queryFulfilled }) {
        const sessionVersion = getTokenSessionVersion();
        const revision = ++presenceRevision;
        try {
          const { data } = await queryFulfilled;
          if (sessionVersion !== getTokenSessionVersion() || revision !== presenceRevision) return;
          ++presenceRevision;
          dispatch(driverDispatchApi.util.upsertQueryData('driverDispatchStatus', undefined, data));
          dispatch(driverDispatchApi.util.invalidateTags(['Notification', { type: 'TripRequest', id: 'LIST' }]));
        } catch {
          if (sessionVersion === getTokenSessionVersion() && revision === presenceRevision)
            dispatch(driverDispatchApi.util.invalidateTags(['DriverDispatch']));
        }
      },
    }),
    recordDriverPosition: builder.mutation<DriverDispatchStatus, LiveDriverPosition>({
      async queryFn(body, api, _extra, baseQuery): Promise<{ data: DriverDispatchStatus } | { error: FetchBaseQueryError }> {
        const state = api.getState() as RootState;
        const version = getTokenSessionVersion();
        const revision = presenceRevision;
        const presence: DriverDispatchStatus | undefined = driverDispatchApi.endpoints.driverDispatchStatus.select()(state).data;
        const interrupted = () => api.signal.aborted || revision !== presenceRevision || version !== getTokenSessionVersion();
        const cancelled = { error: { status: 'CUSTOM_ERROR' as const, error: 'Envoi de position interrompu.' } };
        if (presence?.driverOnline === false) return { data: presence };
        if (presence?.driverOnline) {
          const { chatSocket } = await import('@/services/chatSocket');
          if (interrupted()) return cancelled;
          const ack = await chatSocket.sendDiscoveryPosition(body).catch(() => undefined);
          if (interrupted() || ack === null) return cancelled;
          if (ack) return { data: ack };
        }
        // Headless task, socket unavailable or acknowledgement lost. Same fix, never replay a queue.
        if (interrupted()) return cancelled;
        const url = presence && presence.driverOnline === undefined ? '/driver-dispatch/position' : '/driver-dispatch/live-position';
        const result = await baseQuery({ url, method: 'PUT', body, timeout: 10000 });
        return result.error ? { error: result.error } : { data: result.data as DriverDispatchStatus };
      },
      async onQueryStarted(_body, { dispatch, queryFulfilled }) {
        const sessionVersion = getTokenSessionVersion();
        const revision = presenceRevision;
        try {
          const { data } = await queryFulfilled;
          if (sessionVersion !== getTokenSessionVersion() || revision !== presenceRevision) return;
          dispatch(driverDispatchApi.util.upsertQueryData('driverDispatchStatus', undefined, data));
        } catch { /* A failed update never extends the last server deadline. */ }
      },
    }),
    // Aggregated demand around the driver. Limited to 12 reads per minute: no tag, so ride events never refetch it.
    getDriverDemandZones: builder.query<DemandZones | null, ZoneCoordinate | void>({
      query: position => ({ url: '/driver-dispatch/demand-zones',
        ...(position ? { params: { latitude: position.latitude, longitude: position.longitude } } : {}) }),
      transformResponse: (response: unknown) => normalizeDemandZones(response),
      keepUnusedDataFor: 60,
    }),
    getDispatchOffer: builder.query<DispatchOffer, string>({
      async queryFn(id, _api, _extra, baseQuery) {
        const started = offerClock();
        const result = await baseQuery(`/driver-dispatch/offers/${id}`);
        if (result.error) return { error: result.error };
        const data = result.data as DispatchOffer;
        return { data: { ...data, localDeadline: offerDeadline(data.expiresAt, data.serverNow, started) } };
      },
      keepUnusedDataFor: 0,
      providesTags: ['DriverDispatch'],
    }),
    respondToDispatchOffer: builder.mutation<{ status: string; requestId: string }, { id: string; decision: 'accept' | 'decline' }>({
      query: ({ id, decision }) => ({ url: `/driver-dispatch/offers/${id}/respond`, method: 'PUT', body: { decision }, timeout: 10000 }),
      async onQueryStarted({ decision }, { dispatch, getState, queryFulfilled }) {
        const version = getTokenSessionVersion();
        const userId = (getState() as unknown as RootState).auth.user?.id;
        try {
          const { data } = await queryFulfilled;
          if (decision === 'decline' && data.status === 'declined' && userId && version === getTokenSessionVersion() &&
            (getState() as unknown as RootState).auth.user?.id === userId) dispatch(hideRefusedRequest(data.requestId, baseApi));
          if (decision === 'accept' && data.status === 'accepted' && userId && version === getTokenSessionVersion() &&
            (getState() as unknown as RootState).auth.user?.id === userId) {
            dispatch(inviteAcceptedRequestContact({ userId, requestId: data.requestId }));
          }
        } catch { /* Never prompt after a refused or ambiguous response. */ }
      },
      invalidatesTags: ['DriverDispatch', 'Notification', 'TripRequest', 'MyTripRequests', 'MyDriverOffers', 'AccountActivity', 'Wallet'],
    }),
  }),
});
export const { useDriverDispatchStatusQuery, useSetDriverPresenceMutation,
  useRecordDriverPositionMutation,
  useRespondToBookingInvitationMutation,
  useGetDispatchOfferQuery, useRespondToDispatchOfferMutation,
  useRegisterDriverNotificationsMutation, useGetDriverDemandZonesQuery } = driverDispatchApi;
