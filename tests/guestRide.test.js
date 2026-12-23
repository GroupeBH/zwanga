const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const load = loader();
const { guestPhone, guestDetails } = load('features/trip-request/guestPassenger.ts');
const { getAcceptedRequestContact } = load('features/request-detail/acceptedRequestContact.ts');
const { getDriverBookingContact } = load('features/navigation/navigationContacts.ts');
const guest = { name: 'Béa Test', phone: '+243810000000' };

test('guest phone normalization accepts local RDC and international numbers and rejects short or unsafe input', () => {
  for (const n of ['0810000000', '810000000', '243810000000', '00243810000000', '+243 810 000 000'])
    assert.equal(guestPhone(n), guest.phone);
  assert.equal(guestPhone('+33 6 01 02 03 04'), '+33601020304');
  for (const n of ['', '+24381000', '0810000000#', 'tel:0810000000', '012', '+2430810000000'])
    assert.equal(guestPhone(n), null);
  for (const name of ['', ' ', '123', 'A', '01 Test', 'A'.repeat(81)])
    assert.ok(guestDetails({ ...guest, name, consent: true }).error);
});

test('guest selector clears consent when the contact changes and discards data on return to self', () => {
  const { RequestPassengerChoice } = loader({ 'react-native': { StyleSheet: { create: x => x },
    View: 'View', Text: 'Text', TextInput: 'Input', TouchableOpacity: 'Button' },
    '@expo/vector-icons': { Ionicons: 'Icon' } })('components/trip-request/RequestPassengerChoice.tsx');
  const form = { traveller: { available: false, draft: null, change: v => { form.traveller.draft = v; } } };
  const nodes = el => Array.isArray(el) ? el.flatMap(nodes) : React.isValidElement(el) ? [el, ...nodes(el.props.children)] : [];
  assert.equal(RequestPassengerChoice({ form }), null);
  form.traveller.available = true;
  const renderChoice = () => { const element = RequestPassengerChoice({ form }); return element.type(element.props); };
  const buttons = () => nodes(renderChoice()).filter(n => n.type === 'Button');
  assert.equal(buttons().length, 2);
  buttons()[1].props.onPress();
  assert.equal(form.traveller.draft.consent, false);
  buttons()[2].props.onPress();
  assert.equal(form.traveller.draft.consent, true);
  nodes(renderChoice()).find(n => n.type === 'Input').props.onChangeText('Test');
  assert.equal(form.traveller.draft.consent, false);
  buttons()[0].props.onPress();
  assert.equal(form.traveller.draft, null);
  assert.equal(RequestPassengerChoice({ form: { ...form, isDestinationRecovery: true } }), null);
});

test('guest contact is separate from the messaging account and never falls back to the payer’s phone', () => {
  const { mapServerTripRequestToClient } = load('store/api/trip-request/requestMapper.ts');
  const { mapServerBookingToClient } = load('store/api/booking/bookingMapper.ts');
  const passenger = { id: 'payer', firstName: 'Test', lastName: 'Owner', phone: '+243810000001' };
  const data = { passenger, guestPassenger: guest, isGuestRide: true };
  const request = mapServerTripRequestToClient({ ...data, status: 'driver_selected', selectedDriver: { id: 'driver' } });
  assert.equal(getAcceptedRequestContact(request, 'other'), null);
  const contact = getAcceptedRequestContact(request, 'driver');
  assert.equal(contact.id, passenger.id);
  assert.equal(contact.phone, guest.phone);
  assert.equal(contact.forGuest, true);
  const trip = { id: 'trip', driverId: 'driver', status: 'ongoing', passengers: [passenger] };
  const booking = mapServerBookingToClient({ ...data, id: 'seat', passengerId: 'payer', tripId: 'trip', status: 'accepted' });
  const call = b => getDriverBookingContact(trip, b, 'driver');
  assert.equal(call(booking).name, guest.name);
  assert.equal(call(booking).phone, guest.phone);
  assert.equal(call(booking).id, 'payer');
  assert.equal(call({ ...booking, guestPassenger: undefined }).phone, null);
  assert.equal(call({ ...booking, droppedOff: true }), null);
});

test('no guest contact is saved in offline ride snapshots', async () => {
  let disk;
  const cache = { getItem: async () => disk, setItem: async (_, value) => { disk = value; } };
  const { saveRideSnapshot } = loader({ '@react-native-async-storage/async-storage': { __esModule: true, default: cache } })('features/ride-recovery/offlineRideSnapshots.ts');
  await saveRideSnapshot('owner', 'trip-bookings:test', [{ isGuestRide: true, guestPassenger: guest }]);
  assert.ok(!disk.includes(guest.phone) && !disk.includes(guest.name));
  assert.ok(disk.includes('isGuestRide'));
});

test('invitations require a current affirmative response from the authenticated backend', t => {
  const hooks = hookHarness();
  t.after(() => hooks.unmount());
  let response = {}, active = true, eligible = true;
  const { useGuestRideAvailability } = loader({
    react: hooks.react,
    '@/hooks/useAppIsActive': { useScreenIsActive: () => active },
    '@/store/api/baseApi': { baseApi: { injectEndpoints: ({ endpoints }) => {
      const defs = endpoints({ query: x => x });
      assert.equal(defs.getGuestRideCapabilities.query(), '/guest-rides/capabilities');
      return { useGetGuestRideCapabilitiesQuery: () => response };
    } } },
  })('hooks/useGuestRideAvailability.ts');
  function AvailabilityProbe() {
    return useGuestRideAvailability(eligible);
  }
  for (response of [{}, { currentData: { canCreate: false } }, { currentData: { canCreate: 'true' } },
    { isFetching: true, currentData: { canCreate: true } }, { isError: true, error: { status: 404 }, currentData: { canCreate: true } }])
    assert.equal(hooks.render(AvailabilityProbe), false);
  response = { currentData: { canCreate: true } };
  assert.equal(hooks.render(AvailabilityProbe), true);
  eligible = false;
  assert.equal(hooks.render(AvailabilityProbe), false);
  eligible = true;
  active = false;
  assert.equal(hooks.render(AvailabilityProbe), false);
});
