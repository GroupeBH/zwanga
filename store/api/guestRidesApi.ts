import { baseApi } from './baseApi';

export type GuestRow = {
  bookingId: string; guestId: string; active: boolean; pickedUpAt: string;
  origin: string; destination: string;
};

export type GuestRide = Omit<GuestRow, 'active'> & {
  phase: 'ongoing' | 'paused' | 'ended';
  originReference?: string | null;
  destinationReference?: string | null;
  driver?: string;
  seats?: number;
  vehicle?: { brand: string | null; model: string | null; color: string | null; licensePlate: string | null };
  departureDate?: string;
  startedAt?: string | null;
  droppedOffAt?: string | null;
  estimatedArrivalDate?: string | null;
  location?: { latitude: number; longitude: number; updatedAt: string } | null;
  payment?: { mode: string; status: string; amount: number | null; waitingFees: number };
  pendingId: string | null;
  pause: { id: string; response: string; emergency: boolean; decision: string | null } | null;
};

export type GuestCommand = {
  action: 'confirm' | 'reject' | 'quote' | 'stop' | 'wait';
  requestId: string;
  quoteId?: string;
};

export type GuestQuote = { quoteId: string; amount: number; requestId: string };
type Scope = { accountId: string; bookingId: string };
export type RescueOffer = { bookingId: string; guest: boolean; destination: string };
export type RescueQuote = {
  quoteId: string; expiresAt: string; destination: string; previous: number; total: number;
  guest: boolean; seats: number; paymentMode: string; vehicleType: string;
};

export const guestRidesApi = baseApi.injectEndpoints({
  endpoints: build => ({
    rescueOffers: build.query<RescueOffer[], string>({
      query: () => '/ride-rescues',
      keepUnusedDataFor: 0,
      providesTags: ['Booking'],
    }),
    rescuePrice: build.query<RescueQuote | { requestId: string }, Scope>({
      query: ({ bookingId }) => ({ url: '/ride-rescues/' + encodeURIComponent(bookingId) + '/quote', method: 'POST', timeout: 20000 }),
      keepUnusedDataFor: 0,
    }),
    confirmRescue: build.mutation<{ requestId: string }, Scope & { quoteId: string }>({
      query: ({ bookingId, quoteId }) => ({ url: '/ride-rescues/' + encodeURIComponent(bookingId) + '/confirm',
        method: 'POST', body: { quoteId }, timeout: 20000 }),
      invalidatesTags: ['Booking', 'MyTripRequests', 'TripRequest'],
    }),
    guestRides: build.query<GuestRow[], string>({
      query: () => ({ url: '/guest-rides/sync', method: 'POST' }),
      keepUnusedDataFor: 0,
    }),
    guestRide: build.query<GuestRide, Scope>({
      query: ({ bookingId }) => '/guest-rides/mine/' + encodeURIComponent(bookingId),
      keepUnusedDataFor: 0,
    }),
    guestRideAction: build.mutation<GuestQuote | GuestRide, Scope & GuestCommand>({
      query: ({ accountId: _accountId, bookingId, ...body }) => ({
        url: '/guest-rides/mine/' + encodeURIComponent(bookingId), method: 'POST', body,
      }),
    }),
  }),
});
export const { useGuestRidesQuery, useGuestRideQuery, useGuestRideActionMutation } = guestRidesApi;
export const { useRescueOffersQuery, useRescuePriceQuery, useConfirmRescueMutation } = guestRidesApi;
