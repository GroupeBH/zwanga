const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const native = {
  Text: 'Text', Pressable: 'Button', View: 'View', ActivityIndicator: 'Busy',
  ScrollView: 'ScrollView', StatusBar: 'StatusBar', StyleSheet: { create: styles => styles },
};
const flat = node => !node?.props ? [] : [node, ...[node.props.children].flat().flatMap(flat)];
function controls(viewer, emergency) {
  const hooks = hookHarness();
  const { RidePause } = loader({
    react: hooks.react, 'react-native': native,
    '@/utils/errorHelpers': { getApiErrorMessage: (_, message) => message },
  })('features/guest-rides/RidePause.tsx');
  const sent = [];
  const props = {
    viewer, pause: { id: 'request', emergency, response: 'pending', decision: null }, phase: 'ongoing',
    send: async cmd => {
      sent.push(cmd);
      if (cmd.action === 'quote') return { requestId: cmd.requestId, quoteId: 'approved', amount: 800 };
    },
  };
  const buttons = () => flat(hooks.render(() => RidePause(props))).filter(x => x.type === 'Button');
  const labels = () => buttons().map(x => x.props.children.props.children);
  return { buttons, labels, sent, props };
}
for (const viewer of ['guest', 'organizer']) {
  test(viewer + ' reads without controls when the other person decides', () => {
    const { labels, props } = controls(viewer, viewer !== 'guest');
    assert.deepEqual(labels(), []);
    props.phase = 'paused';
    props.pause.response = 'confirmed';
    assert.deepEqual(labels(), []);
  });
  test(viewer + ' can respond once, wait and see a price before leaving', async () => {
    const { buttons, labels, sent, props } = controls(viewer, viewer === 'guest');
    assert.deepEqual(labels(), [viewer === 'guest' ? 'Confirmer l’arrêt' : 'Accepter', 'Refuser']);
    const confirm = buttons()[0].props.onPress;
    await Promise.all([confirm(), confirm()]);
    assert.deepEqual(sent, [{ action: 'confirm', requestId: 'request' }]);
    props.pause.response = 'confirmed';
    assert.deepEqual(labels(), []);
    props.phase = 'paused';
    assert.equal(labels()[0], 'Attendre la reprise');
    await buttons()[0].props.onPress();
    props.pause.decision = 'wait';
    await buttons()[0].props.onPress();
    assert.equal(labels()[0], 'Confirmer la descente · 800 FC');
    props.pause.id = 'replacement';
    assert.equal(labels().length, 1);
    props.pause.id = 'request';
    await buttons()[0].props.onPress();
    assert.deepEqual(sent.map(x => x.action), ['confirm', 'wait', 'quote', 'stop']);
    assert.equal(sent.at(-1).quoteId, 'approved');
    props.phase = 'ended';
    assert.deepEqual(labels(), []);
  });
}

test('remote organizer is scoped to the guest booking and a current non-emergency request', async () => {
  const hooks = hookHarness();
  const { GuestRideMonitor } = loader({
    react: hooks.react, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/features/navigation/NavigationLoading': { NavigationLoading: 'Loading' },
    '@/store/api/guestRidesApi': {},
    '@/store/api/tripApi': { tripApi: { useLazyGetDriverInterruptionFareQuery: () => [] },
      useDecideDriverInterruptionMutation: () => [] },
    '@/features/guest-rides/RidePause': { RidePause: 'Pause' },
    './PassengerNavigationMap': { PassengerNavigationMap: 'Map' },
  })('features/passenger-navigation/GuestRideMonitor.tsx');
  const sent = [];
  const request = { id: 'r', tripId: 't', status: 'pending', reason: 'emergency',
    confirmations: [{ passengerId: 'owner', bookingId: 'b', status: 'pending' }] };
  const data = {
    booking: { id: 'b', tripId: 't', passengerId: 'owner', isGuestRide: true, pickedUp: true, status: 'accepted',
      tripInterruptionRequest: request },
    trip: { id: 't', status: 'ongoing' }, passengerId: 'owner', insets: { top: 0, bottom: 0 },
    isScreenActive: true, isOnline: true,
    rejectDriverTripInterruption(scope) { sent.push(scope); return { unwrap: async () => ({}) }; },
    commitDriverInterruptionResponse() {},
  };
  const render = () => {
    const model = { data, state: {}, driverCamera: {} };
    const child = flat(hooks.render(() => GuestRideMonitor({ model }))).find(n => n.type.name === 'OrganizerPause');
    return child && flat(child.type(child.props)).find(x => x.type === 'Pause');
  };
  assert.equal(render(), undefined);
  request.reason = 'personal';
  assert.equal(render().props.viewer, 'organizer');
  await render().props.send({ requestId: 'r', action: 'reject' });
  assert.deepEqual(sent, [{ requestId: 'r', tripId: 't', bookingId: 'b' }]);
  data.isOnline = false;
  assert.equal(render(), undefined);
  data.isOnline = true;
  request.confirmations[0].bookingId = 'different';
  assert.equal(render(), undefined);
});
