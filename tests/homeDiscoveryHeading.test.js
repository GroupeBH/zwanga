const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const nodes = node => Array.isArray(node) ? node.flatMap(nodes)
  : React.isValidElement(node) ? [node, ...nodes(node.props.children)] : [];
const children = node => [node.props.children].flat().filter(React.isValidElement);
const text = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('')
  : React.isValidElement(node) ? text(node.props.children) : '';
const flatten = style => Object.assign({}, ...(Array.isArray(style) ? style : [style]));

for (const isDriver of [true, false]) {
  test(`Home discovery aligns the ${isDriver ? 'driver' : 'passenger'} heading independently of its subtitle`, t => {
    const hooks = hookHarness(); t.after(() => hooks.unmount());
    let dimensions = { width: 390, height: 844, fontScale: 1 };
    const stubs = ['HomeDriverEarnings', 'DriverPauseReminder', 'HomeDestinationShortcuts', 'HomeEntryStatus',
      'HomeSheetLoadingState', 'HomeSuggestionCard', 'SwipeableHomePriority', 'HomeSheetFrame'];
    const load = loader({
      react: { ...React, ...hooks.react },
      'react-native': { View: 'View', Text: 'Text', ScrollView: 'Scroll', TouchableOpacity: 'Button',
        useWindowDimensions: () => dimensions, StyleSheet: { create: value => value } },
      '@expo/vector-icons': { Ionicons: 'Icon' },
      '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'LocationAccess' },
      ...Object.fromEntries(stubs.map(name => [`./${name}`, { [name]: name }])),
    });
    const { HomeTripsSheet } = load('components/home/HomeTripsSheet.tsx');
    for (const width of [320, 390]) for (const fontScale of [1, 1.5, 2]) {
      dimensions = { ...dimensions, width, fontScale };
      let opened = 0;
      const tree = hooks.render(() => HomeTripsSheet.type({ isDriver, effectiveTripsSheetOpen: true,
        availableDriverRequests: [], latestTrips: [], bookedTripIds: new Set(), hiddenHomePriorities: {},
        recentDestinations: [], suggestionScopeLabel: 'Moins de 10 km · sous 48 h',
        openSheetIndex: () => opened++, router: { push() {} } }));
      const section = nodes(tree).find(node => node.props.testID === 'home-discovery-actions');
      const title = nodes(section).find(node => node.props.accessibilityRole === 'header');
      const action = nodes(section).find(node => node.type === 'Button');
      const row = nodes(section).find(node => children(node).includes(title) && children(node).includes(action));
      assert.ok(row, 'title and action must be direct siblings in the same horizontal row');
      assert.equal(flatten(row.props.style).flexDirection, 'row');
      assert.equal(flatten(row.props.style).alignItems, 'center');
      assert.equal(flatten(title.props.style).lineHeight, flatten(children(action)[0].props.style).lineHeight);
      for (const label of [title, children(action)[0]]) {
        assert.equal(flatten(label.props.style).includeFontPadding, false);
        assert.equal(label.props.numberOfLines, undefined);
        assert.notEqual(label.props.allowFontScaling, false);
      }
      assert.ok(flatten(action.props.style).minHeight >= 44);
      assert.equal(flatten(row.props.style).height, undefined, 'large fonts must be able to grow the row');
      assert.equal(text(title), isDriver ? 'Clients' : 'Départs près de vous');
      assert.equal(action.props.accessibilityLabel, isDriver ? 'Voir tous les clients' : 'Voir tous les trajets');
      assert.equal(text(action), 'Voir tout');
      action.props.onPress(); assert.equal(opened, 1);
      assert.doesNotMatch(text(row), /Moins de 10 km/);
      if (isDriver) assert.doesNotMatch(text(section), /Moins de 10 km/);
      else assert.ok(children(section).some(node => text(node) === 'Moins de 10 km · sous 48 h'));
    }
  });
}
