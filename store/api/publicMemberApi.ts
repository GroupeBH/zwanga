import { baseApi } from './baseApi';

export interface PublicMemberProfile {
  id: string; firstName: string; lastName: string; profilePicture: string | null;
  role: string; isPhoneVerified: boolean; createdAt: string | null;
  averageRating: number | null; totalRatings: number; passengerBookings: number;
}
export const publicMemberApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    getPublicMember: builder.query<PublicMemberProfile, { id: string; viewerId: string; session: number }>({
      query: ({ id }) => ({ url: `/users/${encodeURIComponent(id)}/public`, cache: 'no-store' }),
      keepUnusedDataFor: 0,
      transformResponse: (raw: PublicMemberProfile & { stats?: { bookingsAsPassenger?: number } }) => ({
        id: raw.id, firstName: raw.firstName, lastName: raw.lastName, profilePicture: raw.profilePicture ?? null,
        role: raw.role, isPhoneVerified: raw.isPhoneVerified === true, createdAt: raw.createdAt ?? null,
        averageRating: typeof raw.averageRating === 'number' && raw.averageRating >= 0 && raw.averageRating <= 5
          ? raw.averageRating : null,
        totalRatings: Number.isSafeInteger(raw.totalRatings) && raw.totalRatings > 0 ? raw.totalRatings : 0,
        passengerBookings: raw.stats?.bookingsAsPassenger ?? 0,
      }),
      providesTags: (_data, _error, { id }) => [{ type: 'User', id }],
    }),
  }),
});
export const { useGetPublicMemberQuery } = publicMemberApi;
