const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const React = require('react');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { professionalCardState, professionalCardLink } = loader()('features/professional-card/professionalCardModel.ts');
const card = { valid: true, cardId: '11111111-1111-4111-8111-111111111111', accountActive: true, issuanceStatus: 'ACTIVE' };
test('admin-issued driver card needs no KYC, but hides its QR when unavailable, suspended or revoked', () => {
  assert.equal(professionalCardState(card, true).active, true);
  assert.equal(professionalCardState(card, false).active, false);
  for (const change of [{ valid: false }, { cardId: null }, { accountActive: false }, { issuanceStatus: 'REVOKED' }, { issuanceStatus: 'DRAFT' }]) assert.equal(professionalCardState({ ...card, ...change }, true).active, false);
  assert.equal(professionalCardState(undefined, true).label, 'En préparation');
});
test('driver card QR points to live public verification using only a card identifier', () => {
  assert.equal(professionalCardLink('https://api.example.test/api/v1/', card.cardId), `https://api.example.test/api/v1/public/professional-cards/${card.cardId}`);
  for (const base of ['javascript:alert(1)', 'https://user:pass@example.test', 'invalid']) assert.equal(professionalCardLink(base, card.cardId), null);
  assert.equal(professionalCardLink('https://api.example.test/api/v1', 'not-a-card'), null);
});

test('mobile screen shows the saved portrait and QR only for a current, online driver card', () => {
  const hooks = hookHarness();
  const state = { auth: { user: { id: 'driver-one', role: 'driver' } }, zwangaApi: { config: { online: true } } };
  const query = { currentData: { ...card, firstName: 'Aline', lastName: 'Test', photoUrl: 'https://s3.example.test/agents-profiles/portrait.jpg' }, isFetching: false, isError: false, isUninitialized: false, refetch() {} };
  let focused = true, queryOptions, queryId, appState;
  const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
  const load = loader({
    react: { ...React, ...hooks.react },
    'react-native': { View: 'View', Text: 'Text', ScrollView: 'Scroll', TouchableOpacity: 'Button', Image: 'Image', ActivityIndicator: 'Spinner', Share: { share: async () => {} }, StyleSheet: { create: value => value }, useWindowDimensions: () => ({ width: 320 }), AppState: { currentState: 'active', addEventListener: (_event, callback) => { appState = callback; return { remove() {} }; } } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
    'expo-router': { useRouter: () => ({}) }, '@react-navigation/native': { useIsFocused: () => focused },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'react-native-qrcode-svg': 'QR',
    '@/store/hooks': { useAppSelector: selector => selector(state) }, '@/store/selectors': { selectUser: value => value.auth.user },
    '@/config/env': { API_BASE_URL: 'https://api.example.test/api/v1' },
    '@/store/api/professionalCardApi': { useGetProfessionalCardQuery: (id, options) => { queryId = id; queryOptions = options; return query; } },
  });
  const Screen = load('app/professional-card.tsx').default;
  const entry = () => nodes(Screen()).find(node => typeof node.type === 'function');
  const render = () => hooks.render(() => { const node = entry(); return node?.type(node.props); });
  const qr = () => nodes(render()).find(node => node.type === 'QR');
  assert.equal(entry().key, 'driver-one');
  assert.equal(queryId, undefined);
  assert.ok(qr()); assert.equal(queryId, 'driver-one'); assert.equal(queryOptions.pollingInterval, 30000);
  assert.ok(qr().props.size + 24 + 16 + 48 + 2 <= 320 - 40, 'QR fits the narrow card');
  assert.equal(nodes(render()).find(node => node.type === 'Image').props.source.uri, query.currentData.photoUrl);
  query.isFetching = true; assert.equal(qr(), undefined); query.isFetching = false;
  query.isError = true; assert.equal(qr(), undefined); query.isError = false;
  state.zwangaApi.config.online = false; assert.equal(qr(), undefined); assert.equal(queryOptions.skip, true); assert.equal(queryOptions.pollingInterval, 0);
  state.zwangaApi.config.online = true; focused = false; assert.equal(qr(), undefined); focused = true;
  appState('background'); assert.equal(qr(), undefined); appState('active'); assert.ok(qr());
  query.currentData = { ...query.currentData, issuanceStatus: 'REVOKED' }; assert.equal(qr(), undefined);
  state.auth.user = { id: 'driver-two', role: 'driver' }; assert.equal(entry().key, 'driver-two');
  state.auth.user = { id: 'passenger', role: 'passenger' }; assert.equal(entry(), undefined);
  hooks.unmount();
});
