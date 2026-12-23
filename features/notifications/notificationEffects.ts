import type { Href } from 'expo-router';

type Tag = 'AccountActivity' | 'SupportTicket' | 'Wallet' | 'Referral' | 'DriverSettlement' | 'PaymentHistory' | 'MyTrips' |
  'Subscription' | 'Booking' | 'Trip' | 'MyTripRequests' | 'TripRequest' | 'User' | 'KycStatus' | 'Vehicle' | 'AppUpdate' | 'Notification' |
  { type: 'Message' | 'Conversation'; id: string };

/** Push payloads are hints, never balances or identity authority. Reload REST
 * data for foreground delivery and taps using the same policy as inbox routing. */
export function notificationEffects(input: Record<string, unknown> | null | undefined): { tags: Tag[]; href: Href | null } {
  const nested = input?.data && typeof input.data === 'object' ? input.data : {};
  const data = { ...nested, ...input } as Record<string, unknown>;
  const type = typeof data.type === 'string' ? data.type.toLowerCase().replace(/-/g, '_') : '';
  const tags: Tag[] = ['AccountActivity'];
  if ((type === 'trip_request_nearby' || type === 'driver_dispatch_offer') &&
      (data.requestReissued === true || data.requestReissued === 'true')) {
    tags.push('TripRequest');
  }
  let href: Href | null = null;
  if (type === 'ride_rescue_support_opened') {
    tags.push('SupportTicket', 'Notification');
    href = { pathname: '/notifications', params: { section: 'support' } };
  }
  if (type === 'ride_rescue_available' || type === 'guest_ride_linked') {
    tags.push('Booking', 'Notification');
    if (typeof data.bookingId === 'string' && /^[a-zA-Z0-9_-]+$/.test(data.bookingId)) {
      href = type === 'ride_rescue_available'
        ? { pathname: '/ride-rescue', params: { id: data.bookingId } }
        : { pathname: '/booking/navigate/[id]', params: { id: data.bookingId } };
    }
  }
  if (['pickup_confirmed_automatically', 'dropoff_confirmed_automatically', 'ride_confirmation_required',
    'pickup_confirmed', 'dropoff_confirmed'].includes(type)) {
    // Delivery is only a refresh hint. Passenger modals require a confirmed REST state.
    tags.push('Booking', 'Trip', 'TripRequest', 'MyTripRequests', 'Notification');
    if (type === 'dropoff_confirmed' || type === 'dropoff_confirmed_automatically') tags.push('MyTrips');
  }
  if (type === 'booking_payment_requested') {
    tags.push('Booking', 'Notification');
    if (typeof data.bookingId === 'string' && /^[a-zA-Z0-9_-]+$/.test(data.bookingId))
      href = { pathname: '/booking/navigate/[id]', params: { id: data.bookingId } };
  }
  const destinationChange = destinationChangeRecipient(type);
  if (destinationChange) {
    // The decision rewrites the booking destination and fare: both sides re-read them, never the push payload.
    tags.push('Booking', 'Trip', 'Notification');
    const id = destinationChange === 'driver' ? data.tripId : data.bookingId;
    if (typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id)) href = destinationChange === 'driver'
      ? { pathname: '/trip/navigate/[id]', params: { id } } : { pathname: '/booking/navigate/[id]', params: { id } };
  }
  const rideWaiting = rideWaitingRecipient(type, data.role);
  if (rideWaiting) {
    // Waiting fees are added by the server: both sides re-read the stop state and the price, never the push payload.
    tags.push('Booking', 'Trip', 'Notification');
    const id = rideWaiting === 'driver' ? data.tripId : data.bookingId;
    if (typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id)) href = rideWaiting === 'driver'
      ? { pathname: '/trip/navigate/[id]', params: { id } } : { pathname: '/booking/navigate/[id]', params: { id } };
  }
  if (type === 'driver_booking_payment_confirmed' || (['cash_payment_confirmed', 'cash_payment_declared'].includes(type) && data.role === 'driver')) {
    tags.push('Notification', 'DriverSettlement');
    if (typeof data.tripId === 'string' && /^[a-zA-Z0-9_-]+$/.test(data.tripId))
      href = { pathname: '/trip/manage/[id]', params: { id: data.tripId } };
  }
  if (type.startsWith('wallet_') || ['cash_commission_debt', 'cash_commission_low_balance', 'driver_pro_trial_started', 'cash_exception_warning'].includes(type)) {
    tags.push('Wallet');
    if (type !== 'wallet_loyalty_reward' || data.relatedEntityType === 'welcome_bonus') href = '/wallet';
  }
  if (type.startsWith('referral_')) { tags.push('Referral'); href = '/referrals'; }
  if (type.startsWith('driver_withdrawal_') || ['driver_trip_revenue', 'driver_booking_earning_confirmed'].includes(type)) {
    tags.push('DriverSettlement'); href = '/driver-earnings';
  }
  if (['kyc_approved', 'kyc_rejected'].includes(type)) {
    tags.push('User', 'KycStatus', 'Vehicle', 'Subscription', 'Wallet', 'Referral', 'DriverSettlement');
    href = '/(tabs)/profile';
  }
  if (['payment_succeeded', 'payment_failed', 'payment_cancelled'].includes(type)) {
    tags.push('PaymentHistory');
    switch (data.purpose) {
      case 'subscription_pro': tags.push('Subscription', 'User'); href = '/(tabs)/profile'; break;
      case 'trip_booking': tags.push('Booking', 'DriverSettlement'); href = '/bookings'; break;
      case 'wallet_top_up': case 'wallet_payout': tags.push('Wallet'); href = '/wallet'; break;
      case 'referral_payout': tags.push('Referral'); href = '/referrals'; break;
      case 'driver_payout': tags.push('DriverSettlement'); href = '/driver-earnings'; break;
    }
  }
  if (type === 'app_update') { tags.push('AppUpdate'); href = '/app-update'; }
  if (type === 'profile_name_review') { tags.push('User', 'Notification'); href = '/edit-profile'; }
  const conversationId = data.conversationId;
  if (typeof conversationId === 'string' && /^[a-zA-Z0-9_-]+$/.test(conversationId)) {
    tags.push({ type: 'Message', id: conversationId }, { type: 'Conversation', id: conversationId }, { type: 'Conversation', id: 'LIST' });
    if (!href) href = { pathname: '/chat/[id]', params: { id: conversationId } };
  }
  return { tags, href };
}

/** In-ride destination change: the request and its withdrawal reach the driver, the answer reaches the passenger. */
export function destinationChangeRecipient(type: string): 'driver' | 'passenger' | null {
  if (type === 'booking_destination_change_requested' || type === 'booking_destination_change_cancelled') return 'driver';
  if (['booking_destination_change_accepted', 'booking_destination_change_rejected', 'booking_destination_change_expired'].includes(type)) return 'passenger';
  return null;
}

/** Paid waiting and stops: the request and its withdrawal reach the driver, the rest reaches the passenger;
 * the end of a stop reaches both, each with its own role. */
export function rideWaitingRecipient(type: string, role?: unknown): 'driver' | 'passenger' | null {
  if (type === 'booking_stop_requested' || type === 'booking_stop_cancelled') return 'driver';
  if (type === 'booking_stop_ended') return role === 'driver' ? 'driver' : 'passenger';
  if (['booking_stop_started', 'booking_stop_declined', 'booking_stop_paid_started', 'booking_pickup_wait_started',
    'booking_pickup_wait_paid_started', 'booking_pickup_wait_charged'].includes(type)) return 'passenger';
  return null;
}
