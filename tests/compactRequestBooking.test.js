const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const native = { View: 'View', Text: 'Text', TextInput: 'Input', TouchableOpacity: 'Button', Pressable: 'Button',
  ScrollView: 'Scroll', KeyboardAvoidingView: 'KeyboardView', ActivityIndicator: 'Spinner', Platform: { OS: 'android' }, StyleSheet: { create: x => x } };
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const words = tree => typeof tree === 'string' || typeof tree === 'number' ? String(tree) : Array.isArray(tree)
  ? tree.map(words).join(' ') : words(tree?.props?.children ?? '');
const baseMocks = { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
  './BookingPaymentChoices': { BookingPaymentChoices: 'PaymentChoices' },
  '@/components/forms/FormLayout': { FormModal: 'Modal' }, '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
  '@/components/PassengerSeatNotice': { PassengerSeatNotice: 'SeatNotice' } };

test('published trip details expose personal and guest entry only while booking is available', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  const { TripDetailActionsFooter } = loader({ ...baseMocks, react: { ...React, ...h.react },
    '@/features/request-detail/ChangeRequestDriverButton': { PickupDriverChange: 'PickupDriverChange' },
  })('features/trip-detail/TripDetailActionsFooter.tsx');
  const targets = [];
  const trip = { id: 'published', status: 'upcoming', departureTime: new Date(Date.now() + 3600000).toISOString(), price: 3500 };
  const props = { data: { trip, insets: { bottom: 0 } }, access: { availableSeats: 2 }, activity: {},
    bookingLocation: { canInvite: false, openBookingModal: (target = 'self') => targets.push(target) }, editor: {} };
  const buttons = () => nodes(h.render(() => TripDetailActionsFooter(props))).filter(el => el.type === 'Button');
  const guest = () => buttons().find(el => /Pour un invité/.test(words(el)));
  assert.equal(guest(), undefined);
  assert.match(words(buttons()), /Réserver/);
  props.bookingLocation.canInvite = true;
  assert.match(words(guest()), /Sans compte Zwanga/);
  guest().props.onPress();
  buttons().find(el => /Réserver/.test(words(el))).props.onPress();
  assert.deepEqual(targets, ['guest', 'self']);
  trip.price = 0;
  assert.ok(guest());
  trip.requiresPassengerKyc = true;
  assert.equal(guest(), undefined);
  assert.match(words(buttons()), /Compte vérifié requis/);
  trip.requiresPassengerKyc = false;
  props.access.availableSeats = 0;
  assert.equal(guest(), undefined);
  props.access.availableSeats = 2;
  props.data.isTripDriver = true;
  assert.equal(guest(), undefined);
  props.data.isTripDriver = false;
  trip.status = 'cancelled';
  assert.equal(guest(), undefined);
});

test('guest booking shows contact and consent, keeps a clear total on short screens and confirms remote tracking', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  const load = loader({ ...baseMocks, react: { ...React, ...h.react }, './TripBookingSteps': { TripBookingSteps: 'Form' },
    '@/features/navigation/RideModal': { RideModal: 'Modal' } });
  const { TripBookingModal } = load('features/trip-detail/TripBookingModal.tsx');
  const props = { trip: { id: 'published' }, canInvite: true, bookingModalVisible: true, viewportHeight: 568,
    insets: { bottom: 0 }, estimatedTotal: 0, bookingSeats: '1', guest: null, changeGuest: value => { props.guest = value; } };
  const render = () => h.render(() => TripBookingModal(props));
  const choice = () => {
    const header = nodes(render()).find(el => el.type === 'Form').props.header;
    const selector = nodes(header).find(el => el.type.name === 'PassengerChoice');
    return selector.type(selector.props);
  };
  nodes(choice()).find(el => el.props.accessibilityLabel === 'Un invité sans compte Zwanga').props.onPress();
  assert.equal(nodes(choice()).filter(el => el.type === 'Input').length, 2);
  assert.equal(nodes(choice()).find(el => el.props.accessibilityRole === 'checkbox').props.accessibilityState.checked, false);
  assert.doesNotMatch(words(choice()), /paiement/);
  assert.match(words(render()), /Pour l’invité · Gratuit/);
  props.canInvite = false;
  assert.ok(nodes(render()).find(n => n.props.accessibilityState?.disabled && n.props.accessibilityRole === 'button'));
  assert.ok(props.guest);
  props.canInvite = true;
  props.estimatedTotal = 3000;
  props.viewportHeight = 844;
  assert.match(words(choice()), /paiement/);
  assert.match(words(render()), /Réserver pour l’invité/);
  nodes(choice()).find(el => el.props.accessibilityLabel === 'Moi').props.onPress();
  assert.equal(props.guest, null);
  assert.match(words(render()), /Confirmer la réservation/);
  const { TripBookingSuccessModal } = load('features/trip-detail/TripBookingSuccessModal.tsx');
  const success = forGuest => words(TripBookingSuccessModal({ insets: props.insets, bookingSuccess: { visible: true, seats: 1, forGuest } }));
  assert.match(success(true), /suivre le trajet à distance/);
  assert.doesNotMatch(success(false), /invité|à distance/);
});

test('reservation can be confirmed from the first panel; duplicate taps and closing during verification are blocked', async t => {
  const h = hookHarness(); t.after(() => h.unmount());
  let done, submissions = 0, closed = 0;
  const wait = new Promise(resolve => { done = resolve; });
  const Modal = loader({ ...baseMocks, react: { ...React, ...h.react }, './TripBookingSteps': { TripBookingSteps: 'Form' } })
    ('features/trip-detail/TripBookingModal.tsx').TripBookingModal;
  const props = { bookingStep: 1, bookingModalVisible: true, insets: { bottom: 0 }, bookingProposedPrice: '', estimatedTotal: 3000, bookingSeats: '1',
    handleConfirmBooking: async () => { submissions++; await wait; }, closeBookingModal: () => { closed++; } };
  const render = () => h.render(() => Modal(props));
  let tree = render();
  assert.match(words(tree).replace(/\s/g, ''), /3000FC/);
  assert.doesNotMatch(words(tree), /Suivant|Prévisualisation|Retour/);
  const button = nodes(tree).find(n => n.type === 'Button' && words(n) === 'Confirmer la réservation');
  assert.ok(button); button.props.onPress(); button.props.onPress();
  tree = render(); tree.props.onRequestClose();
  assert.equal(submissions, 1); assert.equal(closed, 0);
  assert.equal(nodes(tree).find(n => n.type === 'Form').props.isBooking, true);
  done(); await new Promise(resolve => setImmediate(resolve));
  tree = render(); tree.props.onRequestClose(); assert.equal(closed, 1);
  props.bookingProposedPrice = '2000'; assert.match(words(render()), /Envoyer mon prix/);
});

test('booking confirmation retains its accessible name after validation rejects and permits a guarded retry', async t => {
  const h = hookHarness(); t.after(() => h.unmount());
  let reference = '', submitted = 0, release;
  const pending = new Promise(resolve => { release = resolve; });
  const Modal = loader({ ...baseMocks, react: { ...React, ...h.react }, './TripBookingSteps': { TripBookingSteps: 'Form' } })
    ('features/trip-detail/TripBookingModal.tsx').TripBookingModal;
  const props = { bookingModalVisible: true, insets: { bottom: 0 }, bookingSeats: '1', estimatedTotal: 0,
    isBooking: false, isValidatingDestination: false,
    handleConfirmBooking: async () => {
      if (!reference) { props.bookingModalError = 'Ajoutez un repère au départ.'; return; }
      props.bookingModalError = ''; submitted++; await pending;
    }, closeBookingModal() {} };
  const render = () => h.render(() => Modal(props));
  const confirmation = tree => nodes(tree).find(node => node.type === 'Button' && node.props.accessibilityState);
  let button = confirmation(render());
  assert.equal(button.props.accessibilityLabel, 'Confirmer la réservation', 'name must not depend on spinner/text descendants');
  button.props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  let tree = render(); button = confirmation(tree);
  assert.match(words(tree), /Ajoutez un repère/);
  assert.equal(button.props.accessibilityLabel, 'Confirmer la réservation');
  assert.deepEqual(button.props.accessibilityState, { disabled: false, busy: false });
  assert.equal(submitted, 0);
  reference = 'Portail de test';
  button.props.onPress(); button.props.onPress();
  button = confirmation(render());
  assert.equal(submitted, 1, 'retry retains synchronous duplicate protection');
  assert.equal(button.props.accessibilityLabel, 'Confirmer la réservation');
  assert.deepEqual(button.props.accessibilityState, { disabled: true, busy: true });
  release(); await new Promise(resolve => setImmediate(resolve));
  button = confirmation(render());
  assert.equal(button.props.disabled, false);
  assert.equal(button.props.accessibilityLabel, 'Confirmer la réservation');
  props.bookingProposedPrice = '2000';
  assert.equal(confirmation(render()).props.accessibilityLabel, 'Envoyer mon prix');
});

test('single booking form keeps custom points and price editable; payment is no longer hidden in a disclosure', () => {
  const changes = [], query = { currentData: { availablePaymentModes: ['cash'] } };
  const Form = loader({ ...baseMocks, react: React,
    './tripDetailModel': { getTripPaymentModeLabel: mode => mode === 'cash' ? 'Espèces' : 'Jetons',
      TRIP_PAYMENT_MODE_OPTIONS: [{ id: 'cash', label: 'Espèces', icon: 'cash-outline' }, { id: 'points', label: 'Jetons', icon: 'wallet-outline' }] },
    '@/components/forms/FormDisclosure': { FormDisclosure: 'Disclosure' },
    './BookingPriceProposalField': { BookingPriceProposalField: 'PriceProposal' },
    '@/store/api/driverFinanceApi': { useTripPaymentOptionsQuery: () => query },
  })('features/trip-detail/TripBookingSteps.tsx').TripBookingSteps;
  const props = { bookingStep: 1, viewportHeight: 800, trip: { id: 'trip', price: 3000 }, bookingSeats: '1', seatLimit: 2,
    estimatedTotal: 3000, bookingPaymentMode: 'cash', passengerOriginDisplay: 'Gombe', passengerDestinationDisplay: 'Lemba',
    passengerOriginManualAddress: '', passengerDestinationManualAddress: '',
    setPassengerOriginManualAddress: x => changes.push(['text', x]), setShouldAutofillPassengerOrigin: x => changes.push(['autofill', x]),
    setPassengerOrigin: x => changes.push(['origin', x]), setBookingProposedPrice() {},
    openBookingLocationPicker: x => changes.push(['picker', x]) };
  let tree = Form(props); assert.match(words(tree), /Gombe/); assert.match(words(tree), /Lemba/);
  assert.doesNotMatch(words(tree), /Total/); // Total now sits beside confirmation, outside the scrolling fields.
  assert.equal(nodes(tree).find(n => n.type === 'PriceProposal').props.listedPrice, 3000);
  const payment = nodes(tree).find(n => n.type === 'Disclosure' && n.props.title === 'Paiement');
  assert.equal(payment, undefined);
  const map = nodes(tree).find(n => n.props.accessibilityLabel === 'Modifier le point de départ'); map.props.onPress();
  const input = nodes(tree).find(n => n.props.accessibilityLabel === 'Adresse de départ'); input.props.onChangeText('Gare');
  assert.deepEqual(changes, [['picker', 'origin'], ['text', 'Gare'], ['autofill', false], ['origin', null]]);
});

test('a short booking viewport keeps the total on the fixed button and the payment reminder in the scroll area', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  const Modal = loader({ ...baseMocks, react: { ...React, ...h.react }, './TripBookingSteps': { TripBookingSteps: 'Form' } })
    ('features/trip-detail/TripBookingModal.tsx').TripBookingModal;
  const tree = h.render(() => Modal({ bookingModalVisible: true, viewportHeight: 568, insets: { bottom: 0 },
    bookingSeats: '1', estimatedTotal: 3000, handleConfirmBooking: async () => {}, closeBookingModal() {} }));
  const form = nodes(tree).find(node => node.type === 'Form');
  const payment = nodes(form.props.header).find(node => node.type === 'PaymentChoices');
  assert.equal(payment.props.visible, true);
  assert.equal(nodes(tree).some(node => node.type === 'PaymentChoices'), false, 'one chooser only, at the start of the scroll area');
  const confirm = nodes(tree).find(node => node.props?.accessibilityLabel === 'Confirmer la réservation');
  assert.match(words(confirm).replace(/\s/g, ''), /Réserver·3000FC/);
  assert.equal(confirm.props.accessibilityValue.text.replace(/\s/g, ''), '3000FC');
  assert.match(words(form.props.footer), /Aucun paiement maintenant/);
  assert.doesNotMatch(words(tree), /Aucun paiement maintenant/);
  assert.equal(confirm.type, 'Button');
});

test('disclosures keep a readable summary, reveal controls on tap and never hide validation errors', t => {
  const h = hookHarness(); t.after(() => h.unmount());
  const Disclosure = loader({ ...baseMocks, react: { ...React, ...h.react } })('components/forms/FormDisclosure.tsx').FormDisclosure;
  const props = { title: 'Quand partir ?', summary: 'Demain à 10:00', children: React.createElement('DatePicker') };
  const render = () => h.render(() => Disclosure(props));
  let tree = render(); assert.match(words(tree), /Demain/); assert.equal(nodes(tree).some(n => n.type === 'DatePicker'), false);
  nodes(tree).find(n => n.type === 'Button').props.onPress(); tree = render();
  assert.equal(nodes(tree).some(n => n.type === 'DatePicker'), true);
  nodes(tree).find(n => n.type === 'Button').props.onPress(); props.forceOpen = true; tree = render();
  assert.equal(nodes(tree).find(n => n.type === 'Button').props.accessibilityState.expanded, true);
});

test('request editor keeps saved price and route visible while secondary controls collapse; invalid schedule is expanded', () => {
  const Fields = loader({ ...baseMocks, react: React,
    '@/components/forms/FormDisclosure': { FormDisclosure: 'Disclosure' },
    '@react-native-community/datetimepicker': { __esModule: true, default: 'DatePicker' },
    './RequestEditVehicleOptions': { RequestEditVehicleOptions: 'Vehicles' },
  })('features/request-detail/RequestEditFields.tsx').RequestEditFields;
  const props = { editAddressInputMode: 'map', editDepartureAddress: 'Gombe', editArrivalAddress: 'Lemba',
    editVehicleTypes: ['car'], editVehicleOptions: [], parsedEditNumberOfSeats: 1, editSeatCapacity: 4,
    editNumberOfSeats: '1', editMaxPricePerSeat: '1700', isEditBudgetValid: true, parsedEditBudget: 1700,
    editDepartureDateMin: new Date('2026-11-07T10:00:00Z'), editDepartureDateMax: new Date('2026-11-07T11:00:00Z') };
  let tree = Fields(props); assert.equal(nodes(tree).some(n => n.type.name === 'RequestTotalBudgetInput' && n.props.pricePerSeat === '1700' && n.props.seats === 1), true);
  assert.match(words(tree), /Gombe/); assert.match(words(tree), /Lemba/);
  const disclosures = nodes(tree).filter(n => n.type === 'Disclosure');
  assert.equal(disclosures.length, 3); assert.equal(disclosures[0].props.forceOpen, false);
  props.editScheduleError = 'Choisissez une heure future.'; tree = Fields(props);
  assert.equal(nodes(tree).find(n => n.type === 'Disclosure').props.forceOpen, true);
});
