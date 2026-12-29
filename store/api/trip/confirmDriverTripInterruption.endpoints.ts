import { cleanObject, tripListTag, myTripsListTag, DriverEmergencyContactsResponse } from './contracts';
import { mapServerTripToClient } from './tripMapper';
import { ServerTrip } from './serverTypes';
import type { Trip } from '../../../types';
import type { BookingAutoProgressPayload } from '@/services/trackingSocket';
import { CRITICAL_MUTATION_TIMEOUT_MS } from '@/constants/network';
import type { BaseEndpointBuilder } from '../types';

export function buildConfirmDriverTripInterruptionEndpoints(builder: BaseEndpointBuilder) {
  return {
confirmDriverTripInterruption: builder.mutation<
      Trip,
      { tripId: string; bookingId?: string; requestId?: string }
    >({
      query: ({ tripId, bookingId, requestId }) => ({
        url: `/trips/${tripId}/interruption-request/confirm`,
        method: 'PUT',
        body: cleanObject({ bookingId, requestId }),
        timeout: CRITICAL_MUTATION_TIMEOUT_MS,
      }),
      transformResponse: (response: ServerTrip) => mapServerTripToClient(response),
      invalidatesTags: (_result, _error, { tripId }) => [
        { type: 'DriverDispatch', id: 'PRESENCE' },
        'Booking',
        { type: 'Trip', id: tripId },
        { type: 'MyTrips', id: tripId },
        tripListTag,
        myTripsListTag,
      ],
    }),
rejectDriverTripInterruption: builder.mutation<
      Trip,
      { tripId: string; bookingId?: string; requestId?: string; reason?: string }
    >({
      query: ({ tripId, bookingId, requestId, reason }) => ({
        url: `/trips/${tripId}/interruption-request/reject`,
        method: 'PUT',
        body: cleanObject({ bookingId, requestId, reason }),
        timeout: CRITICAL_MUTATION_TIMEOUT_MS,
      }),
      transformResponse: (response: ServerTrip) => mapServerTripToClient(response),
      invalidatesTags: (_result, _error, { tripId }) => [
        'Booking',
        { type: 'Trip', id: tripId },
        { type: 'MyTrips', id: tripId },
        tripListTag,
        myTripsListTag,
      ],
    }),
// Terminer un trajet actif
    completeTrip: builder.mutation<Trip, string>({
      query: (id: string) => ({
        url: `/trips/${id}/complete`,
        method: 'PUT',
        timeout: CRITICAL_MUTATION_TIMEOUT_MS,
      }),
      transformResponse: (response: ServerTrip) => mapServerTripToClient(response),
      invalidatesTags: (result, _error, id: string) => [
        { type: 'DriverDispatch', id: 'PRESENCE' },
        { type: 'Trip', id },
        { type: 'MyTrips', id },
        tripListTag,
        myTripsListTag,
        // Finishing frees the driver: refresh availability, not the audio/dispatch path.
        ...(result?.status === 'completed' ? [{ type: 'TripRequest' as const, id: 'LIST' }] : []),
      ],
    }),
// Mettre à jour la position du conducteur
    updateDriverLocation: builder.mutation<
      {
        tripId: string;
        coordinates: [number, number];
        updatedAt: string;
        autoProgress?: BookingAutoProgressPayload;
      },
      {
        tripId: string;
        coordinates: [number, number];
        accuracy?: number;
        speed?: number;
        heading?: number;
        recordedAt?: string;
        samples?: import('@/services/background/locationBatch').LocationHistorySample[];
      }
    >({
      query: ({ tripId, coordinates, accuracy, speed, heading, recordedAt, samples }) => ({
        url: `/trips/${tripId}/driver-location`,
        method: 'PUT',
        body: { coordinates, accuracy, speed, heading, recordedAt, samples },
      }),
      invalidatesTags: (result, _error, { tripId }) =>
        result?.autoProgress?.events.length
          ? [
              { type: 'Trip' as const, id: tripId },
              { type: 'Trip' as const, id: 'LIST' },
              { type: 'Booking' as const, id: 'LIST' },
              ...(result.autoProgress.events.some(event => event.type === 'dropoff_confirmed') ? [myTripsListTag] : []),
              ...result.autoProgress.events
                .filter((event) => Boolean(event.bookingId))
                .map((event) => ({ type: 'Booking' as const, id: event.bookingId! })),
            ]
          : [],
    }),
// Obtenir la position du conducteur pour un utilisateur
    getDriverLocation: builder.query<
      { tripId: string; coordinates: [number, number] | null; updatedAt: string | null },
      string
    >({
      query: (tripId: string) => `/trips/${tripId}/driver-location`,
      providesTags: (_result, _error, tripId: string) => [{ type: 'Trip', id: tripId }],
    }),
setDriverEmergencyContacts: builder.mutation<
      DriverEmergencyContactsResponse,
      { tripId: string; emergencyContactIds: string[] }
    >({
      query: ({ tripId, emergencyContactIds }) => ({
        url: `/trips/${tripId}/driver-emergency-contacts`,
        method: 'PUT',
        body: { emergencyContactIds },
        timeout: CRITICAL_MUTATION_TIMEOUT_MS,
      }),
      invalidatesTags: (_result, _error, { tripId }) => [
        { type: 'Trip', id: tripId },
        { type: 'MyTrips', id: tripId },
        myTripsListTag,
      ],
    })
  };
}
