// Parts of the passenger ride panel that own data, native modules or their own tests: named stand-ins keep panel tests on layout and wiring.
const passengerPanelMocks = (destination = {}) => ({
  './PassengerRideOverview': { PassengerRideSteps: 'RideSteps', PassengerRideDriverCard: 'DriverCard', RideActionTile: 'Tile', rideTileStyles: { grid: {} } },
  './PassengerCoPassengersAccess': { PassengerCoPassengersAccess: 'CoPassengers' },
  '@/components/trip/TripShareAction': { TripShareAction: 'Share' },
  '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: 'PaymentNotice' },
  '@/hooks/destination-change/usePassengerDestinationChange': { usePassengerDestinationChange: params => ({ params, ...destination }) },
});
module.exports = { passengerPanelMocks };
