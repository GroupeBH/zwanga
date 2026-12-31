const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const now = Date.parse('2026-11-06T12:00:00Z');
const iso = delta => new Date(now + delta).toISOString();
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const words = tree => Array.isArray(tree) ? tree.map(words).join('') : React.isValidElement(tree) ? words(tree.props.children) : String(tree ?? '');
const request = () => ({ id: id(1), passengerId: id(2), numberOfSeats: 2, status: 'offers_received', departureDateMax: iso(3600000),
  responseWindow: { phase: 'passenger', serverNow: iso(0), expiresAt: iso(110000) },
  offers: [{ id: id(3), tripRequestId: id(1), driverId: id(4), status: 'pending', pricePerSeat: 1500, createdAt: iso(-10000) }] });

test('REST discovers a pending price without push/socket; duplicate reads/transports never replay a dismissed offer', t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const hooks = hookHarness(); t.after(() => hooks.unmount());
  const load = loader({ react: hooks.react }), session = load('services/rideAlertSession.ts');
  const useNotice = load('hooks/request-detail/usePassengerOfferNotice.ts').usePassengerOfferNotice;
  const render = (detail, user = id(2), enabled = true) => hooks.render(() => useNotice(detail, user, enabled, now));
  const detail = request();
  render(detail, id(4)); render(detail, id(2), false);
  assert.equal(session.pendingRideResponseNotices(id(2)).length, 0);
  render(detail); render({ ...detail });
  const [alert] = session.pendingRideResponseNotices(id(2));
  assert.ok(alert); assert.equal(session.pendingRideAlerts(id(2)).length, 1);
  const message = load('features/notifications/passengerResponseNotice.ts').passengerResponseNotice(alert).message;
  assert.match(message, /Prix proposé pour le trajet : 3.000 FC/);
  assert.doesNotMatch(message, /par place|\/ place/);
  const push = load('features/notifications/rideAlert.ts').parseRideAlert(alert.data);
  session.rememberRideAlert(push); assert.equal(session.pendingRideResponseNotices(id(2)).length, 1);
  session.dismissRideResponseNotice(alert); render({ ...detail }); session.rememberRideAlert(push);
  assert.deepEqual(session.pendingRideResponseNotices(id(2)), []);
  assert.deepEqual(session.pendingRideAlerts(id(2)), []);
});

test('late REST restores the decision notice but never restarts an elapsed sound window', t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const load = loader(), session = load('services/rideAlertSession.ts');
  const detail = request(); detail.offers[0].createdAt = iso(-70000);
  const [alert] = load('features/request-detail/passengerOfferAlert.ts').passengerOfferAlerts(detail, id(2), now);
  session.rememberRideAlert(alert);
  assert.deepEqual(session.pendingRideAlerts(id(2)), []);
  assert.equal(session.pendingRideResponseNotices(id(2)).length, 1);
  t.mock.timers.tick(110001);
  assert.deepEqual(session.pendingRideResponseNotices(id(2)), []);
  session.rememberRideAlert(alert); assert.deepEqual(session.pendingRideResponseNotices(id(2)), []);
});

test('REST excludes foreign, assigned, closed, expired and shared offers; server duration handles clock skew', t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const { passengerOfferAlerts } = loader()('features/request-detail/passengerOfferAlert.ts');
  for (const patch of [{ passengerId: id(9) }, { status: 'cancelled' }, { tripId: id(9) }, { selectedDriverId: id(9) },
    { offers: [{ ...request().offers[0], existingTripId: id(5) }] }, { offers: [{ ...request().offers[0], status: 'rejected' }] },
    { responseWindow: { phase: 'passenger', serverNow: iso(0), expiresAt: iso(-1) } },
    { responseWindow: { ...request().responseWindow, phase: 'accepting' } }])
    assert.deepEqual(passengerOfferAlerts({ ...request(), ...patch }, id(2), now), []);
  const detail = request();
  detail.responseWindow.serverNow = iso(3600000); detail.responseWindow.expiresAt = iso(3650000);
  detail.departureDateMax = iso(7200000); detail.offers[0].createdAt = iso(3590000);
  const [alert] = passengerOfferAlerts(detail, id(2), now);
  assert.equal(alert.expiresAt, iso(50000)); assert.equal(alert.data.alertExpiresAt, iso(50000));
  assert.deepEqual(passengerOfferAlerts(detail, id(2), NaN), []);
});

test('the home activity read recovers the passenger price without a new subscription or a second ring', t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const hooks = hookHarness(); t.after(() => hooks.unmount());
  const row = { ...request(), departureDateMin: iso(0), responseWindow: undefined };
  const result = { isSuccess: true, data: [row], startedTimeStamp: now, isFetching: true };
  const load = loader({ react: hooks.react,
    '@/store/hooks': { useAppSelector: selector => selector({ zwangaApi: { config: { online: true } } }) },
    'react-native': { StyleSheet: { create: value => value } },
    '@/store/api/bookingApi': { useGetMyActivityBookingsQuery: () => ({}) },
    '@/store/api/tripApi': { useGetTripByIdQuery: () => ({}) },
    '@/store/api/notificationApi': { useGetNotificationsQuery: () => ({}) },
    '@/store/api/tripRequestApi': { useGetHomeTripRequestsQuery: () => ({}), useGetMyActivityRequestsQuery: (_, options) => {
      assert.equal(options.pollingInterval, 0);
      return options.selectFromResult(result);
    } },
  });
  const session = load('services/rideAlertSession.ts');
  const { useHomePassengerActivity } = load('hooks/home/useHomePassengerActivity.ts');
  const render = (user = id(2), focused = true) => hooks.render(() =>
    useHomePassengerActivity({ isFocused: focused, currentUser: { id: user }, isDriver: true, trackedTripInfo: null }));
  render(); result.isFetching = false; render(id(2), false); render(id(4));
  assert.deepEqual(session.pendingRideAlerts(id(2)), []);
  render();
  const [notice] = session.pendingRideResponseNotices(id(2));
  assert.equal(notice.data.offerId, id(3));
  assert.deepEqual(session.pendingRideAlerts(id(2)), [notice]);
  session.dismissRideResponseNotice(notice);
  result.data = [{ ...row }]; render();
  assert.deepEqual(session.pendingRideResponseNotices(id(2)), []);
  assert.deepEqual(session.pendingRideAlerts(id(2)), []);
});

test('only the price, driver, seats and stage confirmed for the pending order enable a decision', t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const { passengerOfferAlerts, verifyPriceNotice } = loader()('features/request-detail/passengerOfferAlert.ts');
  const row = request();
  row.offers[0].negotiationStage = 'driver_initial';
  const [notice] = passengerOfferAlerts(row, id(2), now);
  const legacy = { ...notice, data: { ...notice.data, negotiationStage: undefined, pricePerSeat: '1500', numberOfSeats: '2' } };
  assert.equal(verifyPriceNotice(legacy, row, now).offer.negotiationStage, 'driver_initial');
  for (const patch of [{ pricePerSeat: 900 }, { driverId: id(9) }, { numberOfSeats: 1 }, { negotiationStage: 'driver_final' }])
    assert.equal(verifyPriceNotice({ ...notice, data: { ...notice.data, ...patch } }, row, now), undefined);
  assert.equal(verifyPriceNotice(notice, { ...row, selectedDriverId: id(4) }, now), undefined);
  t.mock.timers.tick(110001);
  assert.equal(verifyPriceNotice(notice, row, now), undefined);
});

test('a pre-notification detail cache cannot dismiss the price; only a fresh server read may retire it', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const hooks = hookHarness(); t.after(() => hooks.unmount());
  const io = { online: true, invalidations: [], read: { currentData: { ...request(), offers: [] }, startedTimeStamp: now - 1000 } };
  const dispatch = tags => io.invalidations.push(tags);
  const load = loader({ react: { ...React, ...hooks.react, useSyncExternalStore: (_, read) => read() },
    'react-native': { View: 'View', ScrollView: 'Scroll', Text: 'Text', TouchableOpacity: 'Button', Pressable: 'Pressable',
      ActivityIndicator: 'Spinner', Platform: { OS: 'ios' }, KeyboardAvoidingView: 'Keyboard', StyleSheet: { create: value => value } },
    'expo-router': { useRouter: () => ({ push() {} }) },
    '@/hooks/useAppIsActive': { useAppIsActive: () => true },
    '@/hooks/notifications/usePaymentAnnouncement': { useScreenAnnouncement() {} },
    '@/store/hooks': { useAppDispatch: () => dispatch, useAppSelector: selector => selector === 'user' ? { id: id(2) } : true },
    '@/store/selectors': { selectUser: 'user', selectIsAuthenticated: 'authenticated' },
    '@/store/api/baseApi': { baseApi: { util: { invalidateTags: tags => tags } } },
    '@/store/api/tripRequestApi': { useGetTripRequestByIdQuery: () => ({ ...io.read, refetch: reread }) },
    '@/hooks/useDisplayReads': { displayReadOptions: enabled => ({ skip: !enabled }), useDisplayReadsEnabled: enabled => enabled && io.online },
    '@/features/navigation/RideModal': { RideModal: 'Modal' },
    '@/features/request-detail/RequestPickupSummaryCard': { RequestPickupSummaryCard: 'PickupSummary' },
    './PassengerPriceOffers': { PassengerPriceOffer: 'PassengerPriceOffer' },
    '@/features/navigation/RideOverlayProvider': { useRideOverlay: () => ({ active: io.active }) },
  });
  const session = load('services/rideAlertSession.ts');
  const [alert] = load('features/request-detail/passengerOfferAlert.ts').passengerOfferAlerts(request(), id(2), now);
  session.rememberRideAlert(alert);
  let reads = 0;
  const reread = () => { reads++; };
  const render = () => hooks.render(() => load('components/PassengerRideResponseCoordinator.tsx').PassengerRideResponseCoordinator());
  const display = () => {
    const panel = render().props.children;
    io.active = { children: panel };
    const inner = panel.type(panel.props);
    return inner.type(inner.props);
  };
  assert.match(words(display()), /Vérification de l’offre/);
  assert.equal(nodes(display()).some(node => node.type === 'PassengerPriceOffer'), false);
  assert.equal(session.pendingRideResponseNotices(id(2)).length, 1);
  assert.equal(reads, 1, 'catch up after a read started before the offer');
  assert.deepEqual(io.invalidations, [], 'do not invalidate unrelated subscriptions on mount');
  t.mock.timers.tick(1);
  io.read = { currentData: request(), startedTimeStamp: now + 1 }; render();
  assert.equal(session.pendingRideResponseNotices(id(2)).length, 1);
  const verified = display();
  assert.match(words(verified), /3 000 FC/);
  const action = nodes(verified).find(node => node.type === 'PassengerPriceOffer');
  assert.ok(action.props.enabled);
  action.props.panel.silence();
  assert.deepEqual(session.pendingRideAlerts(id(2)), []);
  assert.equal(session.pendingRideResponseNotices(id(2)).length, 1);
  io.read = { ...io.read, isFetching: true };
  assert.ok(nodes(display()).some(node => node.type === 'PassengerPriceOffer'), 'a background refresh preserves the price editor');
  const canSubmit = () => nodes(display()).find(node => node.type === 'PassengerPriceOffer').props.enabled;
  io.online = false;
  assert.equal(canSubmit(), false);
  t.mock.timers.tick(1);
  io.online = true;
  assert.equal(canSubmit(), false, 'the previous price must be rechecked on reconnect');
  io.read = { currentData: request(), startedTimeStamp: now + 2 }; render();
  assert.equal(canSubmit(), true);
  t.mock.timers.tick(1);
  io.read = { currentData: { ...request(), offers: [] }, startedTimeStamp: now + 3 }; render();
  assert.deepEqual(session.pendingRideResponseNotices(id(2)), []);
  assert.equal(action.props.panel.canRespond(), false);
});
