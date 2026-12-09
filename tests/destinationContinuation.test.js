const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const React = require('react');

test('receipt continuation reads only when visible and online, never exposes another booking or stale error data', () => {
  let online = true; const calls = [];
  const read = { currentData: { bookingId: 'booking', status: 'rejected' } };
  const { useDestinationContinuation } = loader({
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: active => active && online,
      displayReadOptions: (enabled, interval = 0) => ({ skip: !enabled, pollingInterval: interval }) },
    '@/store/api/destinationChangeApi': { useGetBookingDestinationChangeQuery: (id, options) => { calls.push({ id, ...options }); return read; } },
  })('hooks/destination-change/useDestinationContinuation.ts');
  assert.equal(useDestinationContinuation('booking', true), read.currentData);
  assert.deepEqual(calls.pop(), { id: 'booking', skip: false, pollingInterval: 0 });
  assert.equal(useDestinationContinuation('booking', false), null); assert.equal(calls.pop().skip, true);
  online = false; assert.equal(useDestinationContinuation('booking', true), null); assert.equal(calls.pop().skip, true);
  online = true; assert.equal(useDestinationContinuation('other', true), null);
  read.isError = true; assert.equal(useDestinationContinuation('booking', true), null); read.isError = false;
  read.currentData.status = 'accepted'; assert.equal(useDestinationContinuation('booking', true), null);
  read.currentData = undefined; assert.equal(useDestinationContinuation(undefined, true), null); assert.equal(calls.pop().skip, true);
});

test('completed booking history opens its own navigation, preserving the recovery entry after the receipt is closed', () => {
  const hooks = hookHarness(), routes = [];
  const Component = loader({ react: { ...React, ...hooks.react },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, '@/components/trip/CompactTripCard': { CompactTripCard: 'Card' },
  })('features/bookings/BookingListCard.tsx').BookingListCard;
  const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
  const props = { booking: { id: 'booking', tripId: 'trip', status: 'completed', numberOfSeats: 1 },
    activeTab: 'completed', router: { push: value => routes.push(value) } };
  const render = () => hooks.render(() => Component.type(props));
  let card = all(render()).find(n => n.type === 'Card'); assert.equal(card.props.accessibilityLabel, 'Voir ma course terminée');
  card.props.onPress(); assert.deepEqual(routes, ['/booking/navigate/booking']);
  props.booking.status = 'pending'; card = all(render()).find(n => n.type === 'Card');
  card.props.onPress(); assert.equal(routes[1], '/trip/trip'); hooks.unmount();
});
