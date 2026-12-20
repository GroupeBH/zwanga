// Exercise current constructor injection: new dependencies must fail DI, not silently
// inherit an old positional fake. No AppModule, scheduler or external client is started.
function bookingDomainProviders(load) {
  const get = (file, name) => load(`src/${file}.ts`)[name];
  const services = [
    ['bookings/bookings.service', 'BookingsService'],
    ['bookings/destination-changes/typeorm-destination-exit-quote.repository', 'DestinationExitQuoteRepository'],
    ['bookings/destination-changes/destination-exit-quotes.service', 'DestinationExitQuotesService'],
    ['bookings/queries/booking-reads.service', 'BookingReadsService'],
    ['bookings/commands/create-booking.service', 'CreateBookingService'],
    ['bookings/booking-creation-location.service', 'BookingCreationLocationService'],
    ['bookings/commands/change-booking-status.service', 'ChangeBookingStatusService'],
    ['bookings/commands/cancel-booking.service', 'CancelBookingService'],
  ].map(([file, name]) => get(file, name));
  const ports = ['Read', 'Creation', 'Decision', 'Cancellation'].flatMap(name => {
    const file = name.toLowerCase();
    const implementation = get(`bookings/repositories/typeorm-booking-${file}.repository`, `TypeOrmBooking${name}Repository`);
    return [implementation, {
      provide: get(`bookings/repositories/booking-${file}.repository`, `Booking${name}Repository`),
      useExisting: implementation,
    }];
  });
  const excluded = [
    ['notifications/notifications.service', 'NotificationService'],
    ['common/services/file-upload.service', 'FileUploadService'],
    ['messaging/messaging.service', 'MessagingService'],
    ['safety/safety.service', 'SafetyService'],
    ['google-maps/google-maps.service', 'GoogleMapsService'],
    ['payments/payments.service', 'PaymentsService'],
    ['wallet/wallet.service', 'WalletService'],
    ['driver-settlements/driver-settlements.service', 'DriverSettlementsService'],
    ['referrals/referrals.service', 'ReferralsService'],
    ['common/services/location-history.service', 'LocationHistoryService'],
    ['bookings/progression/automatic-ride-progress.service', 'AutomaticRideProgressService'],
    ['bookings/progression/automatic-dropoff.service', 'AutomaticDropoffService'],
    ['bookings/progression/automatic-boarding.service', 'AutomaticBoardingService'],
    ['bookings/progression/automatic-boarding-absence.service', 'AutomaticBoardingAbsenceService'],
    ['bookings/progression/automatic-trip-completion.service', 'AutomaticTripCompletionService'],
    ['bookings/progression/ride-awareness.service', 'RideAwarenessService'],
    ['bookings/notifications/ride-progress-notifications.service', 'RideProgressNotificationsService'],
    ['bookings/progression/automatic-ride-effects.service', 'AutomaticRideEffectsService'],
    ['bookings/payments/booking-payments.service', 'BookingPaymentsService'],
  ].map(([file, name]) => ({ provide: get(file, name), useValue: new Proxy(Object.create(null), {
    get(_target, key) {
      // Framework inspection is not a business invocation; never activate lifecycle hooks.
      if (typeof key !== 'string' || key === 'then' || key === 'constructor' || key === 'beforeApplicationShutdown' || /^on(?:Module|Application)/.test(key)) return undefined;
      if (name === 'PaymentsService' && key === 'registerSettlement') return () => undefined;
      return () => { throw Error(`Out-of-scope provider invoked: ${name}.${key}`); };
    },
  }) }));
  return [...services, ...ports, ...excluded];
}
module.exports = { bookingDomainProviders };
