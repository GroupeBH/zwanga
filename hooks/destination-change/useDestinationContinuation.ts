import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { useGetBookingDestinationChangeQuery } from '@/store/api/destinationChangeApi';

/** One foreground read for the settled receipt, not a poll on every historical booking. */
export function useDestinationContinuation(bookingId: string | undefined, active: boolean) {
  const enabled = useDisplayReadsEnabled(active && Boolean(bookingId));
  const read = useGetBookingDestinationChangeQuery(bookingId ?? '', displayReadOptions(enabled));
  const change = read.currentData;
  return enabled && !read.isError && change && change.bookingId === bookingId && change.status === 'rejected' ? change : null;
}
