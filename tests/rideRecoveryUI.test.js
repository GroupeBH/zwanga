const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

function all(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(all);
  return [node, ...all(node.props?.children), ...(node.type === 'List' ? [
    ...all(node.props.ListHeaderComponent), ...node.props.data.flatMap((item, index) => all(node.props.renderItem({ item, index }))),
  ] : [])];
}
function words(node) {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(words).join('');
  if (node?.type === 'List') return words(node.props.ListHeaderComponent) + node.props.data.map((item, index) => words(node.props.renderItem({ item, index }))).join('');
  return node?.props ? words(node.props.children) : '';
}
function setup(initialBooking = {}) {
  const hooks = hookHarness();
  const state = { auth: { user: { id: 'passenger' } }, zwangaApi: { config: { online: false } }, rideRecovery: { userId: 'passenger', entries: [], error: null } };
  let snapshots = [];
  let active = true;
  const queries = [];
  const sent = [];
  const results = [];
  const io = { enqueue: async () => {} };
  const booking = { id: 'booking', passengerId: 'passenger', tripId: 'trip', status: 'accepted', numberOfSeats: 1, passengerName: 'Test', ...initialBooking };
  const native = { View: 'View', Text: 'Text', FlatList: 'List', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: value => value } };
  const { RideRecoveryControl } = loader({
    react: { ...React, ...hooks.react, memo: component => component },
    'react-native': native, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@expo/vector-icons': { Ionicons: 'Icon' }, '@/components/forms/FormLayout': { FormModal: 'Modal' },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => active },
    '@/hooks/navigation/useRideActionFeedback': { useRideActionFeedback: () => ({ saved: (target, receipt) => results.push({ target, receipt }), failed: (target, error) => results.push({ target, error }) }) },
    '@/features/driver-payments/DriverBookingRevenue': { DriverBookingRevenue: 'BookingRevenue' },
    '@/store/hooks': { useAppSelector: fn => fn(state) },
    '@/store/api/rideRecoveryApi': { useGetRideDeclarationsQuery: (args, options) => { queries.push({ args, options }); return { currentData: snapshots, refetch() {} }; } },
    '@/services/rideOutbox': { rideOutbox: { enqueue: async input => { sent.push(input); return io.enqueue(input); } } },
  })('features/ride-recovery/RideRecoveryControl.tsx');
  let props = { tripId: 'trip', booking, actor: 'passenger' };
  let tree;
  const render = () => { tree = hooks.render(() => RideRecoveryControl(props)); return tree; };
  const button = label => all(all(tree).find(node => node.type === 'Modal')).find(node => node.type === 'Button' && words(node) === label);
  const trigger = () => all(tree).find(node => node.type === 'Button');
  const stagePanel = stage => all(tree).find(node => node.type === 'View' && node.props.testID?.startsWith('ride-stage-') && node.props.testID.endsWith(`-${stage}`));
  const confirm = stage => all(stagePanel(stage)).find(node => node.type === 'Button' && words(node) === 'Oui, confirmer');
  const question = () => all(tree).find(node => node.props?.testID === 'ride-action-question');
  render();
  return { state, booking, queries, sent, results, io, hooks, render, button, trigger, question, stagePanel, confirm, tree: () => tree, props: value => { props = value; }, snapshots: value => { snapshots = value; }, active: value => { active = value; } };
}

function assertAction(h, actor, stage) {
  const question = actor === 'driver'
    ? stage === 'pickup' ? 'Le passager est dans le véhicule ?' : 'Le passager est descendu ?'
    : stage === 'pickup' ? 'Vous êtes dans le véhicule ?' : 'Vous êtes arrivé ?';
  assert.equal(words(h.question()), question);
  assert.equal(words(h.trigger()), 'Oui, confirmer');
  assert.ok(h.trigger().props.accessibilityLabel.startsWith(`${question} Oui, confirmer`));
  const elements = all(h.tree());
  assert.ok(elements.indexOf(h.question()) < elements.indexOf(h.trigger()), 'the question precedes its action');
  assert.equal(h.question().props.numberOfLines, undefined, 'the question can wrap, including large text');
}

for (const actor of ['passenger', 'driver']) {
  test(`${actor}: a second tap after pickup refresh cannot confirm arrival`, async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
    const h = setup();
    h.state.auth.user.id = h.state.rideRecovery.userId = actor;
    const props = () => ({ tripId: 'trip', actor,
      ...(actor === 'passenger' ? { booking: { ...h.booking } } : { bookings: [{ ...h.booking }] }) });
    h.props(props()); h.render();
    h.trigger().props.onPress(); await new Promise(resolve => setImmediate(resolve));
    h.booking.pickedUp = true;
    h.props(props()); h.render(); h.render();
    t.mock.timers.tick(1800); h.render();
    assert.equal(h.trigger().props.disabled, true, 'arrival cannot inherit the boarding tap');
    h.trigger().props.onPress(); h.confirm('dropoff').props.onPress();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.sent.map(x => x.stage), ['pickup']);
    t.mock.timers.tick(1200); h.render();
    assert.equal(h.trigger().props.disabled, false, 'explicit arrival remains available after the handover');
    h.trigger().props.onPress(); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.sent.map(x => x.stage), ['pickup', 'dropoff']);
    h.hooks.unmount();
  });
}

for (const origin of ['prop', 'booking', 'snapshot']) {
  test(`request-origin passenger is read-only via ${origin}, including offline`, async () => {
    const h = setup();
    if (origin === 'booking') h.booking.trip = { tripRequestId: 'request' };
    if (origin === 'snapshot') h.snapshots([{ bookingId: 'booking', confirmationMode: 'driver_only', pickup: { status: 'none' }, dropoff: { status: 'none' } }]);
    h.props({ tripId: 'trip', ...(origin === 'prop' ? { tripRequestId: 'request' } : {}), booking: h.booking, actor: 'passenger' });
    h.state.rideRecovery.entries = [{ bookingId: 'booking', tripId: 'trip', stage: 'pickup', decision: 'confirm', state: 'queued' }];
    h.render();
    assert.equal(words(h.trigger()), 'Voir les confirmations');
    assert.match(words(h.tree()), /Le conducteur confirme/);
    h.trigger().props.onPress(); h.render();
    assert.equal(h.confirm('pickup'), undefined);
    assert.equal(h.confirm('dropoff'), undefined);
    assert.equal(h.sent.length, 0);
    h.hooks.unmount();
  });
}

test('request driver confirms without a misleading passenger approval instruction', async () => {
  const h = setup(); h.state.auth.user.id = h.state.rideRecovery.userId = 'driver';
  h.props({ tripId: 'trip', tripRequestId: 'request', bookings: [h.booking], actor: 'driver' });
  h.render(); assertAction(h, 'driver', 'pickup');
  assert.match(h.trigger().props.accessibilityHint, /Votre confirmation suffit/);
  assert.doesNotMatch(words(h.tree()), /Chaque personne confirme|Le passager confirme de son côté/);
  await h.trigger().props.onPress(); await Promise.resolve();
  assert.equal(h.sent[0].stage, 'pickup');
  h.hooks.unmount();
});

test('near-destination proposal asks the passenger, never sends consent automatically, then sends its server ID', async () => {
  const h = setup({ pickedUp: true }); h.state.zwangaApi.config.online = true;
  h.props({ tripId: 'trip', tripRequestId: 'request', booking: h.booking, actor: 'passenger' });
  h.snapshots([{ bookingId: 'booking', confirmationMode: 'driver_only', pickup: { status: 'confirmed' }, dropoff: { status: 'none' },
    arrivalAssistance: { id: 'prompt', expiresAt: new Date(Date.now()+600000).toISOString(), canAccept: true } }]);
  h.render(); h.render();
  assert.equal(all(h.tree()).find(n => n.type === 'Modal').props.visible, true);
  assert.equal(h.sent.length, 0);
  assert.match(words(h.tree()), /Confirmer termine votre course et ouvre le paiement/);
  assert.ok(h.confirm('dropoff')); assert.equal(h.confirm('pickup'), undefined);
  await h.confirm('dropoff').props.onPress(); await Promise.resolve();
  assert.equal(h.sent[0].arrivalPromptId, 'prompt'); assert.equal(h.sent[0].stage, 'dropoff');
  h.hooks.unmount();
});

for (const condition of ['offline', 'expired', 'not-eligible']) {
  test(`near-destination proposal cannot override driver-only validation when ${condition}`, () => {
    const h = setup(); h.booking.pickedUp = true; h.state.zwangaApi.config.online = condition !== 'offline';
    h.props({ tripId: 'trip', tripRequestId: 'request', booking: h.booking, actor: 'passenger' });
    h.snapshots([{ bookingId: 'booking', confirmationMode: 'driver_only', pickup: { status: 'confirmed' }, dropoff: { status: 'none' },
      arrivalAssistance: { id: 'prompt', expiresAt: new Date(Date.now()+(condition === 'expired' ? -1000 : 600000)).toISOString(), canAccept: condition !== 'not-eligible' } }]);
    h.render(); h.trigger().props.onPress(); h.render();
    assert.equal(h.confirm('dropoff'), undefined); assert.equal(h.sent.length, 0); h.hooks.unmount();
  });
}

test('cruising hides ordinary manual action, not assistance or unsent confirmations', () => {
  const h = setup(); h.state.zwangaApi.config.online = true;
  h.state.auth.user.id = h.state.rideRecovery.userId = 'driver';
  h.props({ tripId: 'trip', bookings: [{ ...h.booking, pickedUp: true }], actor: 'driver',
    condensed: true, driverNavigation: true, mapCompact: true, hideWhenCruising: true,
    secondaryActions: React.createElement('Assistance') });
  const foreground = () => all(h.render()).filter(node => node.type !== 'Modal' && node.props?.accessibilityLabel?.includes('Confirmer l’arrivée'));
  assert.equal(foreground().length, 0);
  assert.ok(all(h.tree()).some(node => node.type === 'Assistance'));
  assert.ok(all(h.tree()).some(node => node.props?.accessibilityLabel === 'Voir les confirmations des passagers'));
  h.state.zwangaApi.config.online = false;
  assert.equal(foreground().length, 1, 'offline fallback remains visible');
  h.state.zwangaApi.config.online = true;
  h.state.rideRecovery.entries = [{ id: 'pending', tripId: 'trip', bookingId: 'booking', stage: 'dropoff', state: 'queued', decision: 'confirm', actor: 'driver' }];
  h.render();
  assert.notEqual(h.trigger().props.accessibilityLabel, 'Fermer les confirmations', 'queued action status remains visible outside the sheet');
  assert.equal(h.sent.length, 0, 'visibility cannot submit a declaration');
  h.state.rideRecovery.entries = []; h.render();
  all(h.tree()).find(node => node.props?.accessibilityLabel === 'Voir les confirmations des passagers').props.onPress(); h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, true);
  assert.equal(h.sent.length, 0, 'opening manual fallback never confirms');
  h.hooks.unmount();
});

for (const actor of ['driver', 'passenger']) {
  for (const stage of ['pickup', 'dropoff']) {
    test(`${actor} ${stage}: action, saving and saved labels remain distinct and accessible`, async () => {
      for (const layout of [{}, { compact: true }, { condensed: true, driverNavigation: actor === 'driver' }]) {
        const h = setup({ pickedUp: stage === 'dropoff' });
        h.state.auth.user.id = actor; h.state.rideRecovery.userId = actor;
        const booking = { ...h.booking, pickedUp: stage === 'dropoff' };
        const props = { tripId: 'trip', actor, ...layout, ...(actor === 'driver' ? { bookings: [booking] } : { booking }) };
        h.props(props); h.render();
        assertAction(h, actor, stage);
        assert.equal(h.trigger().props.accessibilityLabel, `${words(h.question())} Oui, confirmer${actor === 'driver' ? ' : Test' : ''}`);
        const panelNodes = all(h.stagePanel(stage));
        const panelQuestion = panelNodes.find(node => node.type === 'Text' && words(node) === words(h.question()));
        const panelButton = panelNodes.find(node => node.type === 'Button' && words(node) === 'Oui, confirmer');
        assert.ok(panelQuestion && panelButton, 'the sheet retains explicit context for each short button');
        assert.ok(panelNodes.indexOf(panelQuestion) < panelNodes.indexOf(panelButton));
        assert.equal(panelButton.props.accessibilityLabel, h.trigger().props.accessibilityLabel);
        assert.equal(h.confirm(stage === 'pickup' ? 'dropoff' : 'pickup'), undefined, 'the other stage is not available');
        assert.equal(h.sent.length, 0, 'showing an action is never a confirmation');
        let finish;
        h.io.enqueue = () => new Promise(resolve => { finish = resolve; });
        const press = h.trigger().props.onPress;
        press(); press(); h.render();
        assert.equal(words(h.trigger()), 'Enregistrement…');
        assert.match(h.trigger().props.accessibilityLabel, /^Enregistrement…/);
        assert.equal(h.trigger().props.accessibilityState.busy, true);
        assert.equal(h.sent.length, 1);
        finish(); await new Promise(resolve => setImmediate(resolve)); h.render();
        assert.equal(words(h.trigger()), 'Confirmation enregistrée');
        assert.match(h.trigger().props.accessibilityLabel, /^Confirmation enregistrée/);
        assert.equal(h.trigger().props.disabled, true);
        assert.match(words(h.tree()), /Enregistré sur ce téléphone/);
        const stagePanel = h.stagePanel(stage);
        assert.ok(stagePanel);
        assert.doesNotMatch(words(stagePanel), /Confirmation validée/);
        if (stage === 'dropoff') assert.match(words(h.stagePanel('pickup')), /Dans le véhiculeConfirmation validée/);
        assert.equal(booking.droppedOff, undefined);
        h.hooks.unmount();
      }
    });
  }
}

test('paired GPS shows automatic detection with a manual fallback, never fabricates driver consent', t => {
  const h = setup();
  t.after(() => h.hooks.unmount());
  h.state.auth.user.id = 'driver';
  h.state.rideRecovery.userId = 'driver';
  h.state.zwangaApi.config.online = true;
  const now = Date.now();
  const show = (booking, passengerFixAt = now) => {
    h.props({ tripId: 'trip', bookings: [booking], actor: 'driver', driverNavigation: true, mapCompact: true,
      preferredBookingId: booking.id, preferredStage: booking.pickedUp ? 'dropoff' : 'pickup',
      counterpartFixAt: passengerFixAt, fix: { latitude: -4.3, longitude: 15.3, recordedAt: now, accuracy: 10 } });
    h.render(); h.render();
  };
  show(h.booking);
  assert.equal(words(h.question()), 'Détection GPS automatique');
  assert.equal(words(h.trigger()), 'Confirmer à la main');
  show(h.booking, now - 60_000);
  assert.equal(words(h.trigger()), 'Confirmer : passager à bord');
  show({ ...h.booking, isGuestRide: true });
  assert.equal(words(h.trigger()), 'Confirmer : passager à bord');
  assert.equal(h.sent.length, 0);
});

test('a missed stop opens that reservation for review without changing the current driver action', t => {
  const h = setup();
  t.after(() => h.hooks.unmount());
  h.state.auth.user.id = 'driver';
  h.state.rideRecovery.userId = 'driver';
  h.props({ tripId: 'trip', bookings: [h.booking, { ...h.booking, id: 'late', pickedUp: true }], actor: 'driver',
    driverNavigation: true, mapCompact: true, preferredBookingId: h.booking.id, preferredStage: 'pickup', missedBookingId: 'late' });
  h.render(); h.render();
  all(h.tree()).find(node => node.type === 'Button' && words(node) === 'Arrêt dépassé · Vérifier').props.onPress();
  h.render(); h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'List').props.data[0].item.id, 'late');
  assert.equal(words(h.trigger()), 'Confirmer l’embarquement');
  assert.deepEqual(h.sent, []);
});

test('a passenger sees automatic detection with recent GPS, and can still confirm when offline', t => {
  const h = setup();
  t.after(() => h.hooks.unmount());
  h.state.zwangaApi.config.online = true;
  const now = Date.now();
  h.props({ tripId: 'trip', booking: h.booking, actor: 'passenger', condensed: true, counterpartFixAt: now,
    fix: { latitude: -4.3, longitude: 15.3, accuracy: 10, recordedAt: now } });
  h.render();
  assert.equal(words(h.question()), 'Détection GPS automatique');
  h.state.zwangaApi.config.online = false;
  h.render();
  assert.equal(words(h.trigger()), 'Oui, confirmer');
  assert.equal(h.sent.length, 0);
});

test('one passenger tap saves pickup directly, then reports its result without an intermediate modal', async () => {
  const h = setup();
  h.snapshots([{ bookingId: 'booking', pickup: { status: 'none' }, dropoff: { status: 'none' } }]); h.render();
  assertAction(h, 'passenger', 'pickup');
  h.trigger().props.onPress(); h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
  assert.equal(h.queries.at(-1).options.skip, true);
  assert.equal(h.confirm('dropoff'), undefined);
  await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.deepEqual(h.sent, [{ bookingId: 'booking', tripId: 'trip', stage: 'pickup', decision: 'confirm' }]);
  assert.equal(h.booking.pickedUp, undefined);
  assert.equal(h.results.length, 1); assert.equal(h.results[0].target.stage, 'pickup');
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
  assert.equal(h.trigger().props.disabled, true);
  assert.match(words(h.tree()), /Enregistré sur ce téléphone/);
  h.hooks.unmount();
});

test('driver navigation names its next action and keeps contact actions beside the passenger list', async () => {
  for (const stage of ['pickup', 'dropoff']) {
    const h = setup(); h.state.auth.user.id = 'driver'; h.state.rideRecovery.userId = 'driver';
    const next = { ...h.booking, pickedUp: stage === 'dropoff' };
    h.props({ tripId: 'trip', bookings: [next, { ...next, id: 'other' }], actor: 'driver',
      condensed: true, driverNavigation: true, preferredBookingId: next.id, preferredStage: stage,
      secondaryActions: React.createElement('ContactActions') });
    h.render();
    assertAction(h, 'driver', stage);
    assert.match(words(h.tree()), stage === 'pickup' ? /Appuyez quand le passager est dans le véhicule/ : /Appuyez quand le passager est descendu/);
    assert.ok(all(h.tree()).some(node => node.type === 'ContactActions'));
    assert.ok(all(h.tree()).some(node => node.type === 'Button' && words(node) === 'Passagers'));
    h.trigger().props.onPress(); h.trigger().props.onPress();
    await new Promise(resolve => setImmediate(resolve)); h.render();
    assert.deepEqual(h.sent, [{ bookingId: 'booking', tripId: 'trip', stage, decision: 'confirm' }]);
    assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
    h.hooks.unmount();
  }
});

test('shared map promotes the next guest and guards a passenger change against stale taps and double taps', async t => {
  const h = setup(); h.state.auth.user.id = 'driver'; h.state.rideRecovery.userId = 'driver';
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const guest = { ...h.booking, id: 'guest', pickedUp: true, isGuestRide: true, guestPassenger: { name: 'Invité test' } };
  const show = (preferredBookingId, preferredStage) => {
    h.props({ tripId: 'trip', bookings: [h.booking, guest], actor: 'driver',
      driverNavigation: true, mapCompact: true, preferredBookingId, preferredStage });
    h.render(); h.render();
  };
  show('booking', 'pickup');
  assert.equal(words(h.trigger()), 'Confirmer l’embarquement');
  const pressedKey = h.trigger().key;
  const old = h.trigger().props.onPress;
  show('guest', 'dropoff');
  assert.notEqual(h.trigger().key, pressedKey);
  old();
  assert.equal(h.sent.length, 0);
  assert.equal(words(h.trigger()), 'Confirmer la dépose');
  assert.match(h.trigger().props.accessibilityLabel, /Invité test/);
  assert.match(h.trigger().props.accessibilityHint, /Invité test/);
  assert.equal(all(h.tree()).find(node => node.type === 'List').props.data[0].item.id, 'guest');
  h.trigger().props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  show('booking', 'pickup');
  h.trigger().props.onPress();
  assert.deepEqual(h.sent.map(event => event.bookingId), ['guest']);
  now += 1000;
  h.trigger().props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.sent.map(event => event.bookingId), ['guest', 'booking']);
  h.hooks.unmount();
});

test('an incoming reservation cannot label another passenger one-tap confirmation as its own', () => {
  const h = setup(); h.state.auth.user.id = 'driver'; h.state.rideRecovery.userId = 'driver';
  const props = { tripId: 'trip', bookings: [h.booking], actor: 'driver', condensed: true, driverNavigation: true,
    preferredBookingId: 'booking', preferredStage: 'pickup' };
  h.props({ ...props, driverOverviewOnly: true }); h.render();
  assert.equal(words(h.trigger()), 'Mes passagers');
  assert.equal(h.question(), undefined, 'an overview is not a confirmation question');
  h.trigger().props.onPress(); h.render();
  assert.equal(h.sent.length, 0, 'overview never declares boarding for the incoming request');
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, true);
  h.props({ ...props, driverOverviewOnly: false }); h.render();
  assertAction(h, 'driver', 'pickup');
  h.hooks.unmount();
});

test('compact map uses one explicit confirmation button, preserves double-tap guards and offline feedback', async () => {
  for (const stage of ['pickup', 'dropoff']) {
    const h = setup(); h.state.auth.user.id = 'driver'; h.state.rideRecovery.userId = 'driver';
    h.props({ tripId: 'trip', bookings: [{ ...h.booking, pickedUp: stage === 'dropoff' }], actor: 'driver',
      driverNavigation: true, mapCompact: true, preferredBookingId: 'booking', preferredStage: stage });
    h.render();
    assert.equal(h.question(), undefined, 'no duplicate question above the action');
    assert.equal(words(h.trigger()), stage === 'pickup' ? 'Confirmer : passager à bord' : 'Confirmer l’arrivée du passager');
    assert.match(h.trigger().props.accessibilityLabel, /Test/);
    assert.match(words(h.tree()), /À confirmer uniquement à l’arrêt/);
    h.trigger().props.onPress(); h.trigger().props.onPress();
    await new Promise(resolve => setImmediate(resolve)); h.render();
    assert.equal(h.sent.length, 1); assert.equal(h.sent[0].stage, stage);
    assert.equal(words(h.trigger()), 'Confirmation enregistrée');
    assert.match(words(h.tree()), /Enregistré sur ce téléphone/);
    h.hooks.unmount();
  }
});

test('condensed passenger controls retain both confirmations and the offline receipt', async () => {
  for (const stage of ['pickup', 'dropoff']) {
    const h = setup({ pickedUp: stage === 'dropoff' });
    h.props({ tripId: 'trip', booking: { ...h.booking, pickedUp: stage === 'dropoff' }, actor: 'passenger', condensed: true });
    h.render();
    assert.match(words(h.tree()), stage === 'pickup' ? /Appuyez une fois dans le véhicule/ : /À destination, confirmez pour passer au paiement/);
    assert.match(h.trigger().props.accessibilityHint, /L’autre personne confirme de son côté/);
    h.trigger().props.onPress();
    await new Promise(resolve => setImmediate(resolve)); h.render();
    assert.deepEqual(h.sent, [{ bookingId: 'booking', tripId: 'trip', stage, decision: 'confirm' }]);
    assert.match(words(h.tree()), /Enregistré sur ce téléphone/);
    assert.equal(h.trigger().props.disabled, true);
    h.hooks.unmount();
  }
});

test('far from the stop the confirmation is a quiet row: same question, same single tap, no loss of state', async () => {
  const h = setup({ pickedUp: true }); h.state.zwangaApi.config.online = true;
  const onboard = { ...h.booking, pickedUp: true, passengerDestinationCoordinates: { latitude: -4.4, longitude: 15.3 } };
  const quiet = () => all(h.tree()).find(node => node.props?.testID === 'ride-action-quiet');
  h.props({ tripId: 'trip', booking: onboard, actor: 'passenger', condensed: true, subdued: true });
  h.render();
  assert.ok(quiet(), 'a single row replaces the question, the full-width button and the hint');
  assertAction(h, 'passenger', 'dropoff');
  assert.ok(all(quiet()).includes(h.question()) && all(quiet()).includes(h.trigger()));
  assert.doesNotMatch(words(h.tree()), /À destination, confirmez/);
  assert.equal(all(h.trigger()).find(node => node.type === 'Icon'), undefined);
  assert.ok(h.trigger().props.style.flat(Infinity).filter(Boolean).some(style => style.minHeight >= 44), 'the touch target stays at least 44 pt');
  // Without the option, or as soon as something needs attention, the main action comes back.
  h.props({ tripId: 'trip', booking: onboard, actor: 'passenger', condensed: true }); h.render();
  assert.equal(quiet(), undefined);
  const fix = { latitude: -4.4, longitude: 15.3, recordedAt: Date.now(), accuracy: 10 };
  h.props({ tripId: 'trip', booking: onboard, actor: 'passenger', condensed: true, subdued: true, fix }); h.render();
  assert.equal(quiet(), undefined, 'near the destination the confirmation is the main action again');
  h.state.zwangaApi.config.online = false;
  h.props({ tripId: 'trip', booking: onboard, actor: 'passenger', condensed: true, subdued: true }); h.render();
  assert.equal(quiet(), undefined, 'offline keeps the explicit action and its hint');
  h.state.zwangaApi.config.online = true; h.render();
  assert.ok(quiet());
  h.trigger().props.onPress();
  await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.deepEqual(h.sent, [{ bookingId: 'booking', tripId: 'trip', stage: 'dropoff', decision: 'confirm' }]);
  assert.equal(quiet(), undefined, 'the receipt is shown in full once answered');
  assert.match(words(h.tree()), /Confirmation enregistrée/);
  h.hooks.unmount();
});

test('before boarding the caller decides: standing at the pickup point does not bring the main button back, a pending answer does', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = setup(); h.state.zwangaApi.config.online = true;
  const origin = { latitude: -4.3, longitude: 15.2 };
  const waiting = { ...h.booking, passengerOriginCoordinates: origin };
  const fix = { ...origin, recordedAt: Date.now(), accuracy: 10 };
  const quiet = () => all(h.tree()).find(node => node.props?.testID === 'ride-action-quiet');
  h.props({ tripId: 'trip', booking: waiting, actor: 'passenger', condensed: true, subdued: true, fix }); h.render();
  assert.ok(quiet(), 'the passenger is at the pickup point long before the vehicle');
  assertAction(h, 'passenger', 'pickup');
  t.mock.timers.tick(25_000); h.render();
  assert.ok(quiet(), 'waiting for the driver is not a late validation');
  assert.doesNotMatch(words(h.tree()), /La validation tarde/);
  // The caller stops asking for a quiet row once the driver is recorded at the pickup point.
  h.props({ tripId: 'trip', booking: waiting, actor: 'passenger', condensed: true, subdued: false, fix }); h.render();
  assert.equal(quiet(), undefined);
  // The driver already confirmed boarding: the passenger's answer is awaited, whatever the caller knows.
  h.snapshots([{ bookingId: 'booking', pickup: { status: 'awaiting_other', driver: 'confirm' }, dropoff: { status: 'none' } }]);
  h.props({ tripId: 'trip', booking: waiting, actor: 'passenger', condensed: true, subdued: true, fix }); h.render();
  assert.equal(quiet(), undefined);
  h.hooks.unmount();
});

test('condensed driver controls confirm either stage without acting for the passenger', async () => {
  for (const stage of ['pickup', 'dropoff']) {
    const h = setup(); h.state.auth.user.id = 'driver'; h.state.rideRecovery.userId = 'driver';
    h.props({ tripId: 'trip', bookings: [{ ...h.booking, pickedUp: stage === 'dropoff' }], actor: 'driver', condensed: true });
    h.render(); h.render();
    assert.match(words(h.tree()), /Test · 1 place\(s\). À confirmer à l’arrêt/);
    assertAction(h, 'driver', stage);
    const press = h.trigger().props.onPress; press(); press();
    await new Promise(resolve => setImmediate(resolve)); h.render(); press();
    assert.deepEqual(h.sent, [{ bookingId: 'booking', tripId: 'trip', stage, decision: 'confirm' }]);
    assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
    assert.equal(h.booking.pickedUp, undefined); assert.equal(h.booking.droppedOff, undefined);
    assert.equal(h.results.length, 1); assert.equal(h.results[0].target.actor, 'driver'); assert.equal(h.results[0].target.stage, stage);
    assert.equal(h.trigger().props.disabled, true);
    h.hooks.unmount();
  }
});

test('bypassed pickup saves only the driver declaration then reports its result without another validation', async () => {
  const hooks = hookHarness();
  const booking = { id: 'booking', tripId: 'trip', status: 'accepted' };
  const confirmation = { waypoint: { booking, passenger: { name: 'Passager' } } };
  const calls = [], sent = [], results = [];
  let allowed = true;
  const props = {
    tripId: 'trip', pickupBypassAction: null,
    pickupBypassConfirmationRef: { current: confirmation }, pickupNoticeRef: { current: { waypoint: { booking } } },
    setPickupNotice: value => calls.push(['notice', value]), setPickupNoticeCountdown: value => calls.push(['countdown', value]),
    setPickupBypassConfirmation: value => calls.push(['reminder', value]), setPickupBypassAction() {},
    speakNavigationMessage: async text => calls.push(['speech', text]),
    showDialog: () => assert.fail('a successful declaration needs no dialog'),
    beginBookingAction: (item, operation) => { assert.equal(item, booking); assert.equal(operation, 'pickup-confirm');
      if (!allowed) return null; allowed = false;
      return { isCurrent: () => true, finish: () => { calls.push(['released']); allowed = true; } }; },
    cancelBooking: () => assert.fail('confirmation is not cancellation'),
    commitBookingDecision: () => assert.fail('a declaration must not invent final booking state'),
  };
  const { useDriverPickupActions } = loader({ react: { ...React, ...hooks.react },
    '@/hooks/navigation/useRideActionFeedback': { useRideActionFeedback: () => ({ saved: target => results.push(target), failed: () => assert.fail('no failure') }) },
    '@/services/rideOutbox': { rideOutbox: { enqueue: async input => sent.push(input) } },
  })('hooks/driver-navigation/useDriverPickupActions.ts');
  const actions = hooks.render(() => useDriverPickupActions(props));
  await Promise.all([actions.handleConfirmBypassedPickup(), actions.handleConfirmBypassedPickup()]);
  assert.deepEqual(sent, [{ bookingId: 'booking', tripId: 'trip', stage: 'pickup', decision: 'confirm' }]);
  assert.equal(results.length, 1); assert.equal(results[0].actor, 'driver');
  assert.equal(props.pickupBypassConfirmationRef.current, null);
  assert.equal(props.pickupNoticeRef.current, null); assert.equal(booking.pickedUp, undefined);
  assert.ok(calls.some(call => call[0] === 'released'));
  props.pickupBypassConfirmationRef.current = confirmation; allowed = false;
  const count = calls.length; await actions.handleConfirmBypassedPickup();
  assert.equal(calls.length, count); assert.equal(props.pickupBypassConfirmationRef.current, confirmation);
  hooks.unmount();
});

test('driver bypass modal explains dual confirmation and preserves cancellation or private-trip pause', () => {
  const { NavigationPickupBypassModal } = loader({
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, '@/features/navigation/RideModal': { RideModal: 'Modal' },
    '../screen-styles/app/trip/navigate/detail/index': { styles: {} },
  })('features/driver-navigation/NavigationPickupBypassModal.tsx');
  let confirmed = 0;
  const props = { pickupBypassConfirmation: { waypoint: { passenger: { name: 'Passager' } } },
    insets: { bottom: 0 }, trip: {}, handleConfirmBypassedPickup: () => { confirmed++; }, handleCancelBypassedPickup() {}, pauseTripWithoutPassengerConfirmation() {} };
  const tree = NavigationPickupBypassModal(props);
  assert.match(words(tree), /Le passager est dans le véhicule \?.*deux confirmations.*détection automatique/);
  const button = all(tree).find(node => node.type === 'Button' && words(node) === 'Oui, confirmer');
  assert.equal(button.props.accessibilityLabel, 'Le passager est dans le véhicule ? Oui, confirmer : Passager');
  button.props.onPress(); assert.equal(confirmed, 1);
  assert.match(words(tree), /Annuler la réservation/);
  assert.match(words(NavigationPickupBypassModal({ ...props, trip: { tripRequestId: 'request' } })), /Arrêter le trajet/);
  const requestedCopy = words(NavigationPickupBypassModal({ ...props, trip: { tripRequestId: 'request' } }));
  assert.match(requestedCopy, /votre confirmation suffit/); assert.doesNotMatch(requestedCopy, /deux confirmations/);
  const paused = NavigationPickupBypassModal({ ...props, isPausingTrip: true });
  assert.equal(all(paused).find(node => node.type === 'Button' && words(node) === 'Oui, confirmer').props.disabled, true);
});

test('waiting copy identifies the other actor and never calls a queued vote server-received', () => {
  for (const actor of ['driver', 'passenger']) {
    const h = setup(); h.state.auth.user.id = actor; h.state.rideRecovery.userId = actor;
    h.props({ tripId: 'trip', actor, ...(actor === 'driver' ? { bookings: [h.booking] } : { booking: h.booking }) });
    h.snapshots([{ bookingId: 'booking', pickup: { status: 'awaiting_other', [actor]: 'confirm' }, dropoff: { status: 'none' } }]);
    h.render(); h.render();
    assert.match(words(h.tree()), actor === 'driver' ? /Votre validation est reçue. En attente du passager/ : /Votre validation est reçue. En attente du conducteur/);
    const other = actor === 'driver' ? 'passenger' : 'driver';
    h.snapshots([{ bookingId: 'booking', pickup: { status: 'awaiting_other', [other]: 'confirm' }, dropoff: { status: 'none' } }]);
    h.render();
    assert.match(words(h.tree()), /a confirmé. Votre validation est attendue/);
    assert.doesNotMatch(words(h.tree()), /Votre validation est reçue/);
    h.state.rideRecovery.entries = [{ bookingId: 'booking', tripId: 'trip', stage: 'pickup', decision: 'confirm', state: 'queued' }];
    h.render();
    const modal = all(h.tree()).find(node => node.type === 'Modal');
    const inline = all(h.tree()).filter(node => node.type === 'Text' && !all(modal).includes(node)).map(words).join('');
    assert.match(inline, /Enregistré sur ce téléphone/);
    assert.doesNotMatch(inline, /Votre validation est reçue/);
    h.hooks.unmount();
  }
});

test('the optional status link preserves disagreement without adding a step to positive confirmation', async () => {
  const h = setup();
  h.snapshots([{ bookingId: 'booking', pickup: { status: 'awaiting_other', driver: 'confirm' }, dropoff: { status: 'none' } }]);
  h.render(); h.render();
  assertAction(h, 'passenger', 'pickup');
  const inspect = all(h.tree()).find(node => node.type === 'Button' && words(node) === 'Voir les confirmations');
  inspect.props.onPress(); h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, true);
  h.button('Ce n’est pas exact').props.onPress(); h.render();
  assert.equal(h.sent.length, 0, 'a disagreement still requires review');
  await h.button('Enregistrer ma réponse').props.onPress(); h.render();
  assert.deepEqual(h.sent, [{ bookingId: 'booking', tripId: 'trip', stage: 'pickup', decision: 'reject' }]);
  h.hooks.unmount();
});

test('a saved pickup allows queuing arrival, but neither is displayed as server-confirmed', () => {
  const h = setup();
  h.state.rideRecovery.entries = [{ bookingId: 'booking', tripId: 'trip', stage: 'pickup', state: 'queued', decision: 'confirm' }];
  h.render(); assert.ok(h.confirm('dropoff')); assert.equal(h.confirm('pickup'), undefined);
  assertAction(h, 'passenger', 'dropoff');
  assert.match(words(h.tree()), /Enregistré sur ce téléphone/);
  assert.doesNotMatch(words(h.tree()), /Confirmation validée/);
  h.hooks.unmount();
});

test('background screens stop polling and the sheet reserves the safe-area footer', () => {
  const h = setup(); h.state.zwangaApi.config.online = true; h.active(false); h.render();
  assert.equal(h.queries.at(-1).options.skip, true);
  assert.equal(h.queries.at(-1).options.pollingInterval, 0);
  const sheet = all(h.tree()).find(node => node.type === 'SafeAreaView');
  assert.equal(sheet.props.style.height, '85%'); assert.deepEqual(sheet.props.edges, ['bottom']);
  h.hooks.unmount();
});

test('manual driver dropoff shows this passenger revenue only after server confirmation, not a queued declaration', () => {
  const h = setup();
  h.props({ tripId: 'trip', bookings: [{ ...h.booking, pickedUp: true }], actor: 'driver' });
  h.state.rideRecovery.entries = [{ bookingId: 'booking', tripId: 'trip', stage: 'dropoff', state: 'queued', decision: 'confirm' }];
  h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'BookingRevenue'), undefined);
  h.snapshots([{ bookingId: 'booking', pickup: { status: 'confirmed' }, dropoff: { status: 'awaiting_other', driver: 'confirm' } }]);
  h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'BookingRevenue'), undefined);
  h.snapshots([{ bookingId: 'booking', pickup: { status: 'confirmed' }, dropoff: { status: 'confirmed' } }]);
  h.render();
  let receipt = all(h.tree()).find(node => node.type === 'BookingRevenue');
  assert.equal(receipt.props.bookingId, 'booking');
  assert.equal(receipt.props.active, false, 'a closed sheet does not request earnings');
  h.trigger().props.onPress(); h.render();
  receipt = all(h.tree()).find(node => node.type === 'BookingRevenue');
  assert.equal(receipt.props.active, true);
  h.active(false); h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'BookingRevenue').props.active, false);
  h.props({ tripId: 'trip', booking: { ...h.booking, droppedOff: true }, actor: 'passenger' }); h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'BookingRevenue'), undefined);
  h.hooks.unmount();
});

test('passenger arrival is saved in one tap with a result but no intermediate confirmation or invented payment', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
  const h = setup();
  assertAction(h, 'passenger', 'pickup');
  assert.equal(all(h.trigger()).find(node => node.type === 'Icon').props.name, 'car-outline');
  h.booking.pickedUp = true;
  h.props({ tripId: 'trip', booking: { ...h.booking }, actor: 'passenger' }); h.render();
  assertAction(h, 'passenger', 'dropoff');
  assert.equal(h.trigger().props.accessibilityLabel, 'Vous êtes arrivé ? Oui, confirmer');
  assert.equal(all(h.trigger()).find(node => node.type === 'Icon').props.name, 'flag-outline');
  assert.equal(h.trigger().props.disabled, true);
  t.mock.timers.tick(3000); h.render();
  h.trigger().props.onPress(); h.render();
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
  await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.deepEqual(h.sent, [{ bookingId: 'booking', tripId: 'trip', stage: 'dropoff', decision: 'confirm' }]);
  assert.equal(h.booking.droppedOff, undefined); assert.equal(h.booking.paymentStatus, undefined);
  assert.equal(h.results.length, 1); assert.equal(h.results[0].target.stage, 'dropoff');
  assert.equal(h.trigger().props.disabled, true); assert.match(words(h.trigger()), /Confirmation enregistrée/);
  h.hooks.unmount();
});

test('server pickup confirmation updates the question even if the booking cache is older', () => {
  const h = setup();
  h.snapshots([{ bookingId: 'booking', pickup: { status: 'confirmed' }, dropoff: { status: 'none' } }]); h.render();
  assertAction(h, 'passenger', 'dropoff');
  h.hooks.unmount();
});

test('driver labels cover pickup, dropoff and passengers at different stages', () => {
  const h = setup();
  const props = { tripId: 'trip', actor: 'driver', compact: true };
  h.props({ ...props, bookings: [h.booking] }); h.render();
  assertAction(h, 'driver', 'pickup');
  const onboard = { ...h.booking, id: 'onboard', passengerName: 'À bord', pickedUp: true };
  h.props({ ...props, bookings: [onboard] }); h.render();
  assertAction(h, 'driver', 'dropoff');
  h.props({ ...props, bookings: [h.booking, onboard] }); h.render();
  assert.equal(words(h.trigger()), 'Mes passagers');
  h.trigger().props.onPress(); h.render();
  all(h.tree()).find(node => node.props?.accessibilityLabel === 'Voir les confirmations de Test').props.onPress(); h.render();
  assert.ok(h.confirm('pickup')); assert.equal(h.confirm('dropoff'), undefined);
  assert.equal(h.confirm('pickup').props.accessibilityLabel, 'Le passager est dans le véhicule ? Oui, confirmer : Test');
  all(h.tree()).find(node => node.props?.accessibilityLabel === 'Voir les confirmations de À bord').props.onPress(); h.render();
  assert.ok(h.confirm('dropoff'));
  assert.equal(h.confirm('dropoff').props.accessibilityLabel, 'Le passager est descendu ? Oui, confirmer : À bord');
  assert.deepEqual(h.sent, []);
  assert.ok(h.trigger().props.style.flat().some(style => style?.maxWidth === 126));
  h.hooks.unmount();
});

test('the next stop confirms only its passenger in one tap and keeps every other passenger accessible', async () => {
  for (const stage of ['pickup', 'dropoff']) {
    const h = setup(); h.state.auth.user.id = 'driver'; h.state.rideRecovery.userId = 'driver';
    const next = { ...h.booking, id: 'next', passengerName: 'Prochain passager', pickedUp: stage === 'dropoff' };
    h.props({ tripId: 'trip', actor: 'driver', bookings: [h.booking, next],
      preferredBookingId: next.id, preferredStage: stage, condensed: true });
    h.render(); h.render();
    assertAction(h, 'driver', stage);
    assert.match(h.trigger().props.accessibilityLabel, /Prochain passager/);
    assert.match(words(h.tree()), /Prochain passager · 1 place/);
    all(h.tree()).find(node => node.type === 'Button' && words(node) === 'Tous les passagers').props.onPress(); h.render();
    assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, true);
    assert.deepEqual(all(h.tree()).find(node => node.type === 'List').props.data.map(row => row.item.id), ['booking', 'next']);
    all(h.tree()).find(node => node.props?.accessibilityLabel === 'Fermer les confirmations').props.onPress(); h.render();
    const press = h.trigger().props.onPress; press(); press();
    await new Promise(resolve => setImmediate(resolve)); h.render(); press();
    assert.deepEqual(h.sent, [{ bookingId: 'next', tripId: 'trip', stage, decision: 'confirm' }]);
    assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
    assert.equal(h.results.length, 1); assert.equal(h.results[0].target.bookingId, 'next');
    h.hooks.unmount();
  }
});

test('an obsolete next stop cannot silently confirm a different passenger or a different stage', () => {
  for (const condition of ['picked-up', 'cancelled', 'missing', 'arrival-before-boarding']) {
    const h = setup();
    const target = { ...h.booking, id: 'target', pickedUp: condition === 'picked-up',
      status: condition === 'cancelled' ? 'cancelled' : 'accepted' };
    h.props({ tripId: 'trip', actor: 'driver', bookings: [h.booking, target],
      preferredBookingId: condition === 'missing' ? 'missing' : target.id,
      preferredStage: condition === 'arrival-before-boarding' ? 'dropoff' : 'pickup' });
    h.render(); h.render(); h.trigger().props.onPress(); h.render();
    assert.deepEqual(h.sent, [], condition);
    assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, true, 'fallback opens explicit choices only');
    h.hooks.unmount();
  }
});

test('submitted or completed stages offer a status view instead of an unavailable action', () => {
  const h = setup();
  h.state.rideRecovery.entries = ['pickup', 'dropoff'].map(stage => ({ bookingId: 'booking', tripId: 'trip', stage, state: 'queued', decision: 'confirm' }));
  h.render(); assert.equal(words(h.trigger()), 'Voir les confirmations');
  assert.equal(h.question(), undefined, 'queued actions must not ask for confirmation again');
  assert.match(words(h.tree()), /Enregistré sur ce téléphone/);
  h.state.rideRecovery.entries = [];
  h.props({ tripId: 'trip', booking: { ...h.booking, pickedUp: true, droppedOff: true }, actor: 'passenger' });
  h.render(); assert.equal(words(h.trigger()), 'Voir les confirmations');
  assert.equal(h.confirm('pickup'), undefined);
  assert.equal(h.confirm('dropoff'), undefined);
  assert.equal(h.question(), undefined, 'completed stages have no confirmation question');
  h.hooks.unmount();
});

test('blocked, disputed or other-account pickup entries do not advertise arrival', () => {
  const h = setup();
  for (const state of ['blocked', 'disputed']) {
    h.state.rideRecovery.entries = [{ bookingId: 'booking', tripId: 'trip', stage: 'pickup', state, decision: 'confirm' }];
    h.render(); assert.equal(words(h.trigger()), 'Voir les confirmations');
    assert.equal(h.confirm('dropoff'), undefined);
  }
  h.state.rideRecovery.userId = 'someone-else'; h.render();
  assertAction(h, 'passenger', 'pickup');
  h.hooks.unmount();
});

test('three reserved seats require one holder confirmation, not three individual actions', async () => {
  const h = setup();
  h.props({ tripId: 'trip', booking: { ...h.booking, numberOfSeats: 3 }, actor: 'passenger' }); h.render();
  assert.match(h.trigger().props.accessibilityHint, /toutes les places/);
  const save = h.trigger().props.onPress;
  save(); save(); await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.deepEqual(h.sent, [{ bookingId: 'booking', tripId: 'trip', stage: 'pickup', decision: 'confirm' }]);
  h.hooks.unmount();
});

test('direct pickup stays busy during disk persistence, keeps the same action and rejects stale repeated taps', async () => {
  const h = setup(); let finish;
  h.io.enqueue = () => new Promise(resolve => { finish = resolve; });
  const press = h.trigger().props.onPress; press(); press(); h.render();
  assert.equal(h.sent.length, 1); assert.equal(h.trigger().props.disabled, true);
  assert.equal(h.trigger().props.accessibilityState.busy, true);
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
  finish(); await new Promise(resolve => setImmediate(resolve)); press(); h.render();
  assert.equal(h.sent.length, 1); assert.equal(h.trigger().props.disabled, true);
  h.hooks.unmount();
});

test('failures on both stages report the selected operation once and suppress late inactive results', async () => {
  for (const stage of ['pickup', 'dropoff']) for (const actor of ['passenger', 'driver']) for (const inactive of [false, true]) {
    const h = setup({ pickedUp: stage === 'dropoff' }); let reject;
    h.state.auth.user.id = actor; h.state.rideRecovery.userId = actor;
    const booking = { ...h.booking, pickedUp: stage === 'dropoff' };
    h.props({ tripId: 'trip', actor, ...(actor === 'driver' ? { bookings: [booking] } : { booking }) }); h.render(); h.render();
    h.io.enqueue = () => new Promise((_resolve, fail) => { reject = fail; });
    const press = h.trigger().props.onPress; press(); press();
    if (inactive) { h.active(false); h.render(); }
    reject(new Error('disk full')); await new Promise(resolve => setImmediate(resolve)); h.render();
    assert.equal(h.results.length, inactive ? 0 : 1);
    if (!inactive) { assert.equal(h.results[0].target.stage, stage); assert.equal(h.results[0].target.actor, actor); assert.ok(h.results[0].error); }
    h.hooks.unmount();
  }
});

test('a disk error reports a failure and leaves direct pickup available for retry', async () => {
  const h = setup(); h.io.enqueue = async () => { throw new Error('disk full'); };
  h.trigger().props.onPress(); await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.equal(h.trigger().props.disabled, false);
  assert.equal(h.results.length, 1); assert.equal(h.results[0].target.stage, 'pickup'); assert.ok(h.results[0].error);
  assert.match(words(h.tree()), /Impossible d’enregistrer/);
  assert.doesNotMatch(words(h.tree()), /disk full/);
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
  h.io.enqueue = async () => {}; h.trigger().props.onPress(); await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.equal(h.trigger().props.disabled, true); assert.equal(h.sent.length, 2);
  h.hooks.unmount();
});

test('an old pickup callback cannot submit after blur, account change or automatic boarding', () => {
  for (const change of ['inactive', 'account', 'boarded', 'cancelled']) {
    const h = setup(), press = h.trigger().props.onPress;
    if (change === 'inactive') h.active(false);
    if (change === 'account') h.state.auth.user = { id: 'another' };
    if (change === 'boarded') h.snapshots([{ bookingId: 'booking', pickup: { status: 'confirmed' }, dropoff: { status: 'none' } }]);
    if (change === 'cancelled') h.props({ tripId: 'trip', booking: { ...h.booking, status: 'cancelled' }, actor: 'passenger' });
    h.render(); press(); assert.equal(h.sent.length, 0, change); h.hooks.unmount();
  }
});

test('a late storage result cannot show success or a modal on a different account', async () => {
  const h = setup(); let finish;
  h.io.enqueue = () => new Promise(resolve => { finish = resolve; });
  h.trigger().props.onPress(); h.state.auth.user = { id: 'another' }; h.render();
  finish(); await new Promise(resolve => setImmediate(resolve)); h.render();
  assert.equal(words(h.trigger()), 'Voir les confirmations');
  assert.equal(h.results.length, 0, 'no result modal for a different account');
  assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
  h.hooks.unmount();
});

test('foreign holders/trips cannot produce manual declarations even with a supplied booking', () => {
  const h = setup();
  for (const patch of [{ passengerId: 'other' }, { tripId: 'another-trip' }]) {
    h.props({ tripId: 'trip', booking: { ...h.booking, ...patch }, actor: 'passenger' }); h.render();
    assert.equal(h.confirm('pickup'), undefined);
    assert.equal(all(h.tree()).find(node => node.type === 'List').props.data.length, 0);
  }
  assert.deepEqual(h.sent, []); h.hooks.unmount();
});

test('multiple groups confirm the selected reservation directly, including after reordering', async () => {
  const h = setup();
  const bookings = Array.from({ length: 100 }, (_, i) => ({ ...h.booking, id: `b${i}`, passengerName: `Titulaire ${i}`, numberOfSeats: 3, pickedUp: true }));
  const props = { tripId: 'trip', bookings, actor: 'driver' };
  h.props(props); h.render(); h.render(); h.trigger().props.onPress(); h.render();
  const select = name => all(h.tree()).find(node => node.props?.accessibilityLabel === `Voir les confirmations de ${name}`);
  select('Titulaire 1').props.onPress(); h.render();
  h.props({ ...props, bookings: [...bookings].reverse() }); h.render();
  assert.equal(select('Titulaire 1').props.accessibilityState.expanded, true);
  assert.equal(all(h.tree()).find(node => node.type === 'List').props.initialNumToRender, 6);
  const press = h.confirm('dropoff').props.onPress; press(); press();
  await new Promise(resolve => setImmediate(resolve)); h.render(); press();
  assert.deepEqual(h.sent, [{ bookingId: 'b1', tripId: 'trip', stage: 'dropoff', decision: 'confirm' }]);
  assert.equal(h.button('Enregistrer ma réponse'), undefined);
  assert.equal(h.button('Validation enregistrée').props.disabled, true);
  h.snapshots([{ bookingId: 'b1', pickup: { status: 'confirmed' }, dropoff: { status: 'confirmed' } }]); h.render(); press();
  assert.equal(h.sent.length, 1);
  assert.equal(all(h.tree()).find(node => node.type === 'BookingRevenue').props.bookingId, 'b1');
  h.hooks.unmount();
});

test('dropoff keeps the synchronous double-tap guard and stale-action checks for the holder', async () => {
  for (const change of ['none', 'inactive', 'account', 'arrived', 'cancelled']) {
    const h = setup({ pickedUp: true });
    h.props({ tripId: 'trip', booking: { ...h.booking, numberOfSeats: 3, pickedUp: true }, actor: 'passenger' }); h.render();
    const press = h.trigger().props.onPress;
    if (change === 'inactive') h.active(false);
    if (change === 'account') h.state.auth.user = { id: 'another' };
    if (change === 'arrived') h.snapshots([{ bookingId: 'booking', pickup: { status: 'confirmed' }, dropoff: { status: 'confirmed' } }]);
    if (change === 'cancelled') h.props({ tripId: 'trip', booking: { ...h.booking, pickedUp: true, status: 'cancelled' }, actor: 'passenger' });
    h.render(); press(); press(); await new Promise(resolve => setImmediate(resolve)); h.render(); press();
    assert.equal(h.sent.length, change === 'none' ? 1 : 0, change);
    assert.equal(all(h.tree()).find(node => node.type === 'Modal').props.visible, false);
    h.hooks.unmount();
  }
});
