const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

test('guest booking requires consent, rejects restricted rides and submits the contact without asking for GPS', async t => {
  const f = fixture(t), calls = [];
  const guest = { name: 'Invité Test', phone: '081 000 0000', consent: false };
  f.props.guest = guest;
  let success;
  f.props.openBookingSuccessModal = (seats, forGuest) => { success = { seats, forGuest }; };
  f.props.createBooking = body => { calls.push(body); return { unwrap: async () => ({ id: 'booked', isGuestRide: true }) }; };
  await f.submit();
  guest.consent = true;
  f.props.trip.requiresPassengerKyc = true;
  await f.submit();
  assert.equal(calls.length, 0);
  f.props.trip.requiresPassengerKyc = false;
  await f.submit();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].guestPassenger, { ...guest, phone: '+243810000000' });
  assert.equal(calls[0].paymentMode, 'cash');
  assert.deepEqual(success, { seats: 1, forGuest: true });
  assert.equal(f.queue.getTripLocationPermissionOffer(), null);
});

function fixture(t, create) {
  const h = hookHarness(), calls = [];
  const paymentOptions = { availablePaymentModes: ['cash'] };
  let version = 1;
  const load = loader({
    react: h.react,
    '../../features/trip-detail/tripDetailModel': {
      getLocationText: () => '', getLocationCoordinatesObject: () => undefined,
    },
    '@/utils/routeHelpers': { isPointOnRoute: () => true },
    '@/services/tokenSession': { getTokenSessionVersion: () => version },
    '@/services/analytics': { trackEvent: async () => {} },
    '@/store/api/driverFinanceApi': { useLazyTripPaymentOptionsQuery: () =>
      [() => ({ unwrap: async () => paymentOptions })] },
    '@/utils/errorHelpers': { getApiErrorMessage: () => 'error', isPassengerKycRequiredError: () => false },
  });
  const queue = load('services/tripLocationPermission.ts');
  const { useTripBookingSubmission } = load('hooks/trip-detail/useTripBookingSubmission.ts');
  const props = {
    isBooking: false, trip: { id: 'trip', departure: { lat: -4.32, lng: 15.3 }, arrival: { lat: -4.34, lng: 15.35 } },
    isValidatingDestination: false, bookingSeats: '1', isIdentityVerified: true, seatLimit: 3,
    setBookingModalError: value => calls.push(['error', value]), setBookingStep() {},
    passengerOriginManualAddress: '', passengerDestinationManualAddress: '', passengerOrigin: null, passengerDestination: null,
    setIsValidatingDestination() {}, resolveManualAddressSelection: async () => null, setPassengerOrigin() {}, setPassengerDestination() {},
    routeCoordinates: null, createBooking: () => ({ unwrap: create }), estimatedTotal: 1000, bookingPaymentMode: 'cash',
    setBookingModalVisible: value => calls.push(['form', value]), setPassengerOriginManualAddress() {},
    setPassengerDestinationManualAddress() {}, setShouldAutofillPassengerOrigin() {},
    openBookingSuccessModal: () => calls.push(['success']), refreshBookingLists: () => calls.push(['refresh']),
    refetchKycStatus() {}, openPassengerIdentityVerification() {}, activeBooking: null, cancelBookingMutation() {}, showDialog() {},
  };
  t.after(() => h.unmount());
  return { calls, queue, props, paymentOptions, changeSession: () => { version++; },
    submit: () => h.render(() => useTripBookingSubmission(props)).handleConfirmBooking() };
}

test('booking success schedules optional location explanation only after confirmation and existing success UX', async t => {
  let resolve; const promise = new Promise(done => { resolve = done; });
  const f = fixture(t, () => promise); const pending = f.submit();
  assert.equal(f.queue.getTripLocationPermissionOffer(), null);
  resolve({ id: 'booked' }); await pending;
  assert.deepEqual(f.queue.getTripLocationPermissionOffer(), { kind: 'booking', id: 'booked', version: 1 });
  assert.deepEqual(f.calls.filter(call => call[0] !== 'error'), [['form', false], ['success'], ['refresh']]);
});

test('failed booking never offers location and does not show a false success', async t => {
  const f = fixture(t, async () => { throw Error('failed'); }); await f.submit();
  assert.equal(f.queue.getTripLocationPermissionOffer(), null);
  assert.equal(f.calls.some(c => c[0] === 'success'), false);
});

test('payment is revalidated before booking and an unavailable option cannot be submitted', async t => {
  let created = 0; const f = fixture(t, async () => { created++; return { id: 'booked' }; });
  f.paymentOptions.availablePaymentModes = [];
  await f.submit(); assert.equal(created, 0);
  assert.match(f.calls.at(-1)[1], /Aucun mode de paiement disponible/);
  f.paymentOptions.availablePaymentModes = ['points'];
  await f.submit(); assert.equal(created, 0);
  assert.match(f.calls.at(-1)[1], /Mode de paiement/);
  f.props.bookingPaymentMode = 'points'; await f.submit(); assert.equal(created, 1);
});

test('a booking confirmed for a departed account cannot prompt the next logged-in user', async t => {
  let resolve; const promise = new Promise(done => { resolve = done; });
  const f = fixture(t, () => promise); const pending = f.submit(); f.changeSession();
  resolve({ id: 'old-account-booking' }); await pending;
  assert.equal(f.queue.getTripLocationPermissionOffer(), null);
});
