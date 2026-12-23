import { baseApi } from '@/store/api/baseApi';
import { useScreenIsActive } from '@/hooks/useAppIsActive';

const api = baseApi.injectEndpoints({
  endpoints: builder => ({
    getGuestRideCapabilities: builder.query<{ canCreate: boolean }, void>({
      query: () => '/guest-rides/capabilities',
      keepUnusedDataFor: 0,
    }),
  }),
});

// Older servers have no capability route. A stale success must not enable an invitation.
export function useGuestRideAvailability(eligible: boolean) {
  const active = useScreenIsActive();
  const enabled = active && eligible;
  const query = api.useGetGuestRideCapabilitiesQuery(undefined, {
    skip: !enabled, refetchOnMountOrArgChange: true, refetchOnReconnect: true,
  });
  return enabled && !query.isError && !query.isFetching && query.currentData?.canCreate === true;
}
