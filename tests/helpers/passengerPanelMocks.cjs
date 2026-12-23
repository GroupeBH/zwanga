// Parts of the passenger ride panel that own data, native modules or their own tests: named stand-ins keep panel tests on layout and wiring.
const passengerPanelMocks = (destination = {}) => ({
  './PassengerRideOverview': { PassengerRideSteps: 'RideSteps', PassengerRideDriverCard: 'DriverCard', RideQuickAction: 'QuickAction',
    RideOptionRow: 'OptionRow', rideQuickStyles: { row: {} } },
  './PassengerRideOptionsSheet': { PassengerRideOptionsSheet: 'RideDetails' },
  './PassengerCoPassengersAccess': { PassengerCoPassengersAccess: 'CoPassengers' },
  // No hook state here: the guard itself is covered by the share action's own tests.
  '@/components/trip/TripShareAction': { useTripShareAction: (onShare) => ({ busy: false, share: async () => onShare?.() }) },
  '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: 'PaymentNotice' },
  '@/hooks/destination-change/usePassengerDestinationChange': { usePassengerDestinationChange: params => ({ params, ...destination }) },
});
module.exports = { passengerPanelMocks };
