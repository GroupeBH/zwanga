const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { notificationEffects } = loader()('features/notifications/notificationEffects.ts');
const id = '11000000-0000-4100-a000-000000000001';

test('a rescue escalation refreshes Assistance without replaying the ride order', () => {
  const { tags, href } = notificationEffects({ data: {
    type: 'ride_rescue_support_opened', ticketId: id, bookingId: 'old', requestId: 'other',
  } });
  assert.ok(tags.includes('SupportTicket'));
  assert.ok(tags.includes('Notification'));
  assert.deepEqual(href, { pathname: '/notifications', params: { section: 'support' } });
});

test('a guest link preserves the remote monitor, a rescue leads to a price review', () => {
  for (const [type, pathname] of [['ride_rescue_available', '/ride-rescue'], ['guest_ride_linked', '/booking/navigate/[id]']]) {
    const { href, tags } = notificationEffects({ type, bookingId: id });
    assert.deepEqual(href, { pathname, params: { id } });
    assert.ok(tags.includes('Booking'));
    assert.equal(notificationEffects({ type, bookingId: '../x' }).href, null);
  }
});

test('API never accepts a phone from the app to link an account or a client fare for rescue', () => {
  const passthrough = spec => spec;
  const { guestRidesApi: api } = loader({
    './baseApi': { baseApi: { injectEndpoints: ({ endpoints }) => endpoints({ query: passthrough, mutation: passthrough }) } },
  })('store/api/guestRidesApi.ts');
  assert.deepEqual(api.guestRides.query('someone'), { url: '/guest-rides/sync', method: 'POST' });
  assert.deepEqual(api.confirmRescue.query({ bookingId: id, quoteId: 'approved', price: 1, accountId: 'x' }).body,
    { quoteId: 'approved' });
  assert.equal(api.rescuePrice.query({ bookingId: id }).url, '/ride-rescues/' + id + '/quote');
});

const flatten = node => !node || typeof node !== 'object' ? [] : Array.isArray(node)
  ? node.flatMap(flatten) : [node, ...flatten(node.props?.children)];
const words = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(words).join('') : node?.props ? words(node.props.children) : '';

test('one entry per action in Mes trajets, without duplicate tab banners or an automatic order', () => {
  const routes = [];
  let path = '/trips', focused = true;
  const { GuestRideEntry } = loader({
    '@react-navigation/native': { useIsFocused: () => focused },
    'expo-router': { useRouter: () => ({ push: route => routes.push(route) }), usePathname: () => path },
    'react-native': { Pressable: 'Button', Text: 'Text', StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0 }) },
    '@/store/hooks': { useAppSelector: () => ({ id: 'owner' }) },
    '@/store/api/guestRidesApi': {
      useRescueOffersQuery: () => ({ currentData: [{ bookingId: id, guest: true, destination: 'Test' }] }),
      useGuestRidesQuery: () => ({ currentData: [{ active: false }] }),
    },
  })('features/guest-rides/GuestRideEntry.tsx');
  assert.equal(GuestRideEntry({ activeOnly: true }), null);
  const buttons = flatten(GuestRideEntry({})).filter(n => n.type === 'Button');
  assert.equal(buttons.length, 2);
  assert.match(words(buttons[0]), /pour votre invité/);
  assert.deepEqual(routes, []);
  buttons.forEach(button => button.props.onPress());
  assert.deepEqual(routes, [{ pathname: '/ride-rescue', params: { id } }, '/guest-rides']);
  path = '/';
  assert.equal(flatten(GuestRideEntry({ activeOnly: true })).filter(n => n.type === 'Button').length, 1);
  focused = false;
  assert.equal(GuestRideEntry({}), null);
});

for (const guest of [true, false]) test('price review requires explicit approval and protects against double taps, guest=' + guest, async () => {
  const h = hookHarness(), calls = [], routes = [];
  const quote = { guest, previous: 3000, total: 6300, expiresAt: new Date(Date.now()+300000).toISOString(),
    quoteId: 'price', destination: 'Test', seats: 1, paymentMode: 'cash' };
  const page = loader({
    react: { ...require('react'), ...h.react },
    'react-native': { View: 'View', Text: 'Text', ScrollView: 'Scroll', Pressable: 'Button', StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaView: 'Safe' },
    'expo-router': { useRouter: () => ({ replace: path => routes.push(path) }), useLocalSearchParams: () => ({ id }) },
    '@/utils/requestNavigation': { getTripRequestDetailHref: value => value },
    '@/utils/errorHelpers': { getApiErrorMessage: () => 'error' },
    '@/store/hooks': { useAppSelector: () => 'owner' },
    '@/store/api/guestRidesApi': {
      useRescuePriceQuery: () => ({ currentData: quote }),
      useConfirmRescueMutation: () => [args => { calls.push(args); return { unwrap: async () => ({ requestId: 'new' }) }; }, {}],
    },
  })('app/ride-rescue.tsx').default;
  const entry = page();
  const tree = h.render(() => entry.type(entry.props));
  try {
    assert.match(words(tree).replace(/\s/g,''), /3000FC.*6300FC/);
    assert.match(words(tree), /3 min sans conducteur confirmé/);
    assert.equal(words(tree).includes('Pour votre invité'), guest);
    assert.equal(calls.length, 0);
    const send = flatten(tree).find(n => n.type === 'Button' && words(n).includes('Confirmer')).props.onPress;
    await Promise.all([send(), send()]);
    assert.deepEqual(calls, [{ bookingId: id, accountId: 'owner', quoteId: 'price' }]);
    assert.deepEqual(routes, ['new']);
  } finally { h.unmount(); }
});
