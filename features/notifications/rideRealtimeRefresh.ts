import type { RideRealtimeEvent } from './rideRealtime';
import type { RideAlert } from './rideAlert';
import { isCounterOfferAlert } from './rideSound';

type Tag = { type: 'AccountActivity' | 'DriverDispatch' | 'Booking' | 'TripRequest' | 'MyTripRequests' | 'Notification' | 'DriverSettlement'; id?: string };

/** Lists must refresh for newly created rows; unrelated detail caches need not. */
export function rideRealtimeTags(event: RideRealtimeEvent, pricePanel?: RideAlert): Tag[] {
  if (event.kind === 'payment') return [{ type: 'Notification', id: 'DRIVER_PAYMENTS' },
    { type: 'AccountActivity' }, { type: 'DriverSettlement' }];
  if (event.kind === 'reconnected') return [
    { type: 'Notification', id: 'DRIVER_PAYMENTS' },
    { type: 'AccountActivity' }, { type: 'DriverDispatch' }, { type: 'Booking' },
    { type: 'TripRequest' }, { type: 'MyTripRequests' },
  ];
  const data = event.kind === 'incoming' ? event.data : event;
  const bookingId = data.bookingId;
  const requestId = event.kind === 'incoming' ? event.data.tripRequestId ?? event.data.requestId : event.requestId;
  const tags: Tag[] = [{ type: 'AccountActivity' }, { type: 'DriverDispatch' }];
  if (typeof bookingId === 'string') tags.push({ type: 'Booking', id: bookingId }, { type: 'Booking', id: 'LIST' });
  if (typeof requestId === 'string') {
    // Only the first price in the queue has a dedicated subscription. Preserve
    // other offers and changes, even in the same batch as the displayed one.
    const checkedByPanel = event.kind === 'incoming' && isCounterOfferAlert(event.data) &&
      pricePanel?.id === requestId && pricePanel.data.offerId === event.data.offerId;
    if (!checkedByPanel) tags.push({ type: 'TripRequest', id: requestId });
    tags.push({ type: 'TripRequest', id: 'LIST' }, { type: 'MyTripRequests', id: 'LIST' });
  }
  return tags;
}
