const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : React.isValidElement(n) ? [n, ...nodes(n.props.children)] : [];
const words = n => typeof n === 'string' ? n : Array.isArray(n) ? n.map(words).join(' ') : words(n?.props?.children ?? '');

test('a pause without historical evidence allows waiting and never reuses a stale fare', async t => {
  const hooks = hookHarness(), sent = [];
  let rejectStop;
  t.after(() => hooks.unmount());
  const state = {
    currentData: { id: 'stale', bookingId: 'b', requestId: 'r', passengerAmount: 1000, currency: 'CDF',
      originalPassengerAmount: 2000, travelledPercentage: 50 },
    isError: true, isFetching: false, error: { status: 409, data: { code: 'INTERRUPTION_DRIVER_LOCATION_UNAVAILABLE' } },
  };
  const { PassengerInterruptionChoice } = loader({
    react: { ...React, ...hooks.react },
    'react-native': { View: 'View', Text: 'Text', ScrollView: 'Scroll', TouchableOpacity: 'Button', StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-router': { useRouter: () => ({}) },
    '@/constants/styles': { Colors: { primary: '#fa0' } },
    '@/store/api/tripApi': {
      useGetDriverInterruptionFareQuery: () => state,
      useDecideDriverInterruptionMutation: () => [value => ({ unwrap: async () => { sent.push(value); if (rejectStop) throw rejectStop; } }), {}],
    },
  })('components/trip/PassengerInterruptionChoice.tsx');
  const render = () => hooks.render(() => PassengerInterruptionChoice({
    tripId: 't', bookingId: 'b', requestId: 'r', onResolved() {},
  }));
  const tree = render();
  assert.match(words(tree), /contacter le support/);
  assert.doesNotMatch(words(tree), /Réessayer le calcul|\d+ FC/);
  const buttons = nodes(tree).filter(n => n.type === 'Button');
  const stop = buttons.find(n => words(n).includes('payer'));
  assert.equal(stop.props.disabled, true);
  stop.props.onPress();
  assert.deepEqual(sent, []);
  buttons.find(n => words(n).includes('Attendre')).props.onPress();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, [{ tripId: 't', bookingId: 'b', requestId: 'r', decision: 'wait' }]);
  state.error = { status: 503 };
  assert.match(words(render()), /Réessayer le calcul/);

  // A legacy preview may have succeeded before confirmation hits the new server.
  state.isError = false;
  const pay = () => nodes(render()).find(n => n.type === 'Button' && words(n).includes('payer'));
  for (const code of ['INTERRUPTION_QUOTE_CHANGED', 'INTERRUPTION_DRIVER_LOCATION_UNAVAILABLE']) {
    state.currentData.id = 'old-' + code;
    rejectStop = { data: { code } };
    assert.equal(pay().props.disabled, false);
    pay().props.onPress();
    await new Promise(resolve => setImmediate(resolve));
    const count = sent.length;
    assert.equal(pay().props.disabled, true);
    pay().props.onPress();
    assert.equal(sent.length, count);
    assert.match(words(render()), code === 'INTERRUPTION_QUOTE_CHANGED' ? /nouveau prix/ : /contacter le support/);
  }
});

test('the mobile ticket query accepts both legacy ids and an opaque before cursor', () => {
  const { supportApi } = loader({
    './baseApi': { baseApi: { injectEndpoints: ({ endpoints }) => endpoints({ query: x => x, mutation: x => x }) } },
  })('store/api/supportApi.ts');
  const query = supportApi.getSupportTicketById;
  assert.equal(query.query('x'), '/support/tickets/x');
  const input = { id: 'x', before: 'opaque_cursor-Z' };
  assert.deepEqual(query.query(input), { url: '/support/tickets/x', params: { before: input.before } });
  assert.deepEqual(query.providesTags(null, null, input), query.providesTags(null, null, 'x'));
});
