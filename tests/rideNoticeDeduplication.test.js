const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { createRideOverlayStore } = loader()('features/navigation/rideOverlayStore.ts');

test('expired queued information is discarded, while fresh notices retain their original deadline', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const store = createRideOverlayStore(); store.setScope('trip', true);
  store.showNotice('trip', { title: 'Current', expiresAt: 11000 });
  store.showNotice('trip', { title: 'Obsolete', expiresAt: 5000 });
  const fresh = { title: 'Fresh', expiresAt: 21000 };
  store.showNotice('trip', fresh);
  t.mock.timers.tick(10000);
  store.clearNotice('trip');
  assert.equal(store.getNotice('trip'), fresh);
  assert.equal(store.getNotice('trip').expiresAt, 21000);
  store.showNotice('trip', { title: 'Also obsolete', expiresAt: 12000 });
  t.mock.timers.tick(60000); store.clearNotice('trip');
  assert.equal(store.getNotice('trip'), null);
});

test('a closed ride notice is not replayed by REST/socket or a quick navigation remount', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const store = createRideOverlayStore();
  store.setScope('driver:trip', true);
  const notice = { title: 'Passager embarqué', dedupeKey: 'pickup:b1', expiresAt: 11000 };
  store.showNotice('driver:trip', notice); assert.equal(store.getNotice('driver:trip'), notice);
  store.clearNotice('driver:trip');
  store.setScope('driver:trip', false); store.setScope('driver:trip', true);
  store.showNotice('driver:trip', { ...notice, message: 'Same event from REST' });
  assert.equal(store.getNotice('driver:trip'), null);
  store.showNotice('driver:trip', { ...notice, dedupeKey: 'pickup:b2' });
  assert.equal(store.getNotice('driver:trip').dedupeKey, 'pickup:b2', 'another passenger is not a duplicate');
  store.showNotice('driver:trip', { ...notice, title: 'Arrivée', dedupeKey: 'dropoff:b2' });
  store.clearNotice('driver:trip');
  assert.equal(store.getNotice('driver:trip').dedupeKey, 'dropoff:b2');
});

test('informational cooldown expires; confirmations and SOS are never deduplicated', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const store = createRideOverlayStore(); store.setScope('driver:trip', true);
  const show = () => store.showNotice('driver:trip', { title: 'Information', expiresAt: Date.now() + 10000 });
  show(); store.clearNotice('driver:trip'); show(); assert.equal(store.getNotice('driver:trip'), null);
  t.mock.timers.tick(16000); show(); assert.ok(store.getNotice('driver:trip'));
  for (const [id, priority] of [['payment', 70], ['confirmation', 80], ['sos', 100]]) {
    store.put({ id, scope: 'driver:trip', priority, children: id });
    assert.equal(store.getActive().id, id);
  }
  store.remove('sos'); assert.equal(store.getActive().id, 'confirmation');
  store.remove('confirmation'); assert.equal(store.getActive().id, 'payment');
});

test('inactive duplicate route owner cannot clear the active route overlay', () => {
  const store = createRideOverlayStore();
  store.setScope('driver:trip', true, 'old'); store.setScope('driver:trip', true, 'new');
  store.put({ id: 'panel', scope: 'driver:trip', priority: 30, children: 'pickup' });
  store.setScope('driver:trip', false, 'old');
  assert.equal(store.getActive().id, 'panel');
  store.setScope('driver:trip', false, 'new'); assert.equal(store.getActive(), null);
  assert.equal(store.isBusy(), false);
});

test('an inactive stacked route does not mount a second copy of the active route modal', () => {
  const React = require('react');
  let hooks = hookHarness('scope');
  const react = { ...React, ...Object.fromEntries(Object.keys(hooks.react).map(key => [key, (...args) => hooks.react[key](...args)])),
    createContext: value => ({ value }), useContext: context => context.value,
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  };
  const load = loader({ react, 'react-native': { View: 'View', Platform: { OS: 'android' },
    Keyboard: { dismiss() {} }, BackHandler: { addEventListener: () => ({ remove() {} }) },
    StyleSheet: { create: x => x, absoluteFillObject: {} } },
    '@/hooks/useAppIsActive': { useAppIsActive: () => true }, './RideNoticeBanner': { RideNoticeBanner: 'Banner' },
  });
  const store = createRideOverlayStore();
  load('features/navigation/rideOverlayContext.ts').RideOverlayContext.value = store;
  const { RideOverlayScope } = load('features/navigation/RideOverlayProvider.tsx');
  store.setScope('driver:trip', true, 'foreground-route');
  store.put({ id: 'notice', scope: 'driver:trip', priority: 30, children: 'same-message' });
  const scopeHooks = hooks;
  const view = hooks.render(() => RideOverlayScope({ scopeKey: 'driver:trip', active: false, children: 'map' }));
  const host = view.props.children.props.children.at(-1);
  hooks = hookHarness('host');
  let rendered = hooks.render(() => host.type(host.props));
  assert.equal(rendered.props.children.length, 0, 'background copy must not mount modal children at all');
  rendered = hooks.render(() => host.type({ ...host.props, enabled: true }));
  assert.equal(rendered.props.children.length, 1);
  assert.equal(rendered.props.children[0].props.accessibilityViewIsModal, true);
  hooks.unmount(); scopeHooks.unmount();
});

function pickupFixture(t) {
  const hooks = hookHarness();
  const { useDriverPickupNoticeQueue } = loader({ react: hooks.react,
    'react-native': { Platform: { OS: 'android' } }, 'expo-location': {},
    '@/utils/navigationSpeech': { NavigationSpeech: { stop: () => Promise.resolve(), speak() {} } },
  })('hooks/driver-navigation/useDriverPickupNoticeQueue.ts');
  const booking = { id: 'b1', tripId: 'trip', status: 'accepted', pickedUp: false, droppedOff: false };
  const props = { tripId: 'trip', isScreenActive: true, isMountedRef: { current: true },
    pickupNotice: null, pickupBypassConfirmation: {}, pickupBypassConfirmationRef: { current: {} },
    pickupNoticeRef: { current: null }, visibleBookings: [booking],
    presentedPickupNoticeKeysRef: { current: new Set() }, highestPickupNoticePriorityRef: { current: new Map() },
    setPickupNotice: x => { props.pickupNotice = x; }, setPickupNoticeCountdown() {},
  };
  const waypoint = { booking, passenger: { name: 'Test' }, completed: false };
  const render = () => hooks.render(() => useDriverPickupNoticeQueue(props));
  const emit = type => render()({ type, bookingId: 'b1' }, waypoint);
  t.after(() => hooks.unmount());
  return { props, render, emit };
}

test('queued approach cannot reappear after a newer readiness notice is shown and dismissed', t => {
  const f = pickupFixture(t);
  f.emit('driver_arrived_pickup'); assert.equal(f.props.pickupNotice, null);
  // Bypass closes, but a socket event arrives before the queue draining effect.
  f.props.pickupBypassConfirmationRef.current = null;
  f.emit('passenger_ready_pickup');
  assert.equal(f.props.pickupNotice.type, 'passenger_ready_pickup');
  f.props.pickupNotice = null; f.props.pickupNoticeRef.current = null; f.props.pickupBypassConfirmation = null;
  f.render(); assert.equal(f.props.pickupNotice, null, 'older queued arrival is retired');
  f.emit('passenger_ready_pickup'); assert.equal(f.props.pickupNotice, null, 'repeated delivery is ignored');
});

test('late lower-priority GPS cannot replace queued readiness; boarding removes obsolete pickup', t => {
  const f = pickupFixture(t);
  f.emit('passenger_ready_pickup'); f.emit('driver_near_pickup');
  f.props.pickupBypassConfirmation = null; f.props.pickupBypassConfirmationRef.current = null;
  f.render(); assert.equal(f.props.pickupNotice.type, 'passenger_ready_pickup');
  f.props.visibleBookings = [{ ...f.props.visibleBookings[0], pickedUp: true }];
  f.render(); assert.equal(f.props.pickupNotice, null);
  assert.equal(f.props.pickupNoticeRef.current, null);
});
