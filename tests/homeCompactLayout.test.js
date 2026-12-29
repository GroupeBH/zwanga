const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
let homeFontScale = 1;
const native = { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll',
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: homeFontScale, scale: 3 }),
  StyleSheet: { create: value => value }, Platform: { OS: 'ios', select: value => value.ios } };
const parts = ['HomeDriverStatus', 'HomeDriverEarnings', 'HomeDestinationShortcuts', 'HomeSheetLoadingState', 'SwipeableHomePriority', 'HomeSheetFrame', 'DriverPauseReminder'];
const load = loader({ 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
  '@/components/location/LocationAccessBanner': { LocationAccessBanner: 'LocationAccess' },
  './HomeBackgroundLocationButton': { HomeBackgroundLocationButton: 'LocationPermission' },
  ...Object.fromEntries(parts.map(name => [`./${name}`, { [name]: name }])) });
const { HomeHeader } = load('components/home/HomeHeader.tsx');
const { HomeTripsSheet } = load('components/home/HomeTripsSheet.tsx');
const { HomeSuggestionCard } = load('components/home/HomeSuggestionCard.tsx');
function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return React.isValidElement(node) ? [node, ...nodes(node.props.children)] : [];
}
function text(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join('');
  return React.isValidElement(node) ? text(node.props.children) : '';
}
const flatten = style => Object.assign({}, ...(Array.isArray(style) ? style : [style]));
const orderLabel = 'Où allez-vous ? Commander un trajet';
const base = { firstName: 'Alex', effectiveTripsSheetOpen: true, sheetHeight: 470, sheetBottomOffset: 96,
  sheetTitle: 'Trajets', availableDriverRequests: [], latestTrips: [], bookedTripIds: new Set(), hiddenHomePriorities: {},
  recentDestinations: [], router: { push() {} }, onSelectMode() {}, onDriverSetup() {} };
const trip = { id: 'trip', departure: { name: 'Départ' }, arrival: { name: 'Arrivée' }, departureTime: '2026-12-02T12:00:00Z',
  driverName: 'Conducteur test', availableSeats: 2, vehicleType: 'car', price: 0 };

test('transport Home hides publication only: orders, earnings and order navigation remain available', () => {
  const request = { id: 'order-test', status: 'pending', offers: [] };
  for (const driverCategory of ['transport', 'private', 'intercity', null, undefined]) {
    const calls = [];
    const tree = HomeTripsSheet.type({ ...base, isDriver: true, driverCategory,
      availableDriverRequests: [request], openTripRequestDetail: item => calls.push(item.id),
      openSheetIndex: () => calls.push('list'), router: { push: route => calls.push(route) } });
    const all = nodes(tree);
    const publish = all.find(n => n.type === 'Button' && text(n) === 'Publier un trajet');
    assert.equal(Boolean(publish), driverCategory !== 'transport');
    if (publish) { publish.props.onPress(); assert.equal(calls.pop(), '/publish'); }
    all.find(n => n.type === 'HomeDriverEarnings').props.onPress();
    assert.equal(calls.pop(), '/driver-earnings');
    const card = all.find(n => n.type === HomeSuggestionCard);
    assert.equal(card.props.item, request);
    card.props.onOpen(request);
    assert.equal(calls.pop(), request.id);
    all.find(n => n.props.accessibilityLabel === 'Voir tous les clients').props.onPress();
    assert.equal(calls.pop(), 'list');
    assert.match(text(HomeTripsSheet.type({ ...base, isDriver: false, driverCategory })), /Où allez-vous/);
  }
});

test('free fare text keeps at least 4.5:1 contrast on its pale green background', () => {
  const colors = load('features/home/homeDashboardTheme.ts').HOME_DASHBOARD_COLORS;
  const luminance = hex => hex.match(/[a-f\d]{2}/gi).map(c => parseInt(c, 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
  const [light, dark] = [luminance(colors.greenInk), luminance(colors.paleGreen)].sort((a, b) => b - a);
  assert.ok((light + 0.05) / (dark + 0.05) >= 4.5);
});

test('map header adds truthful discovery without losing profile, notifications and active-trip feedback', () => {
  const calls = [];
  const props = { insets: { top: 20 }, profileInitial: 'A', unreadNotifications: 12, onDiscover: () => calls.push('discover'), router: { push: path => calls.push(path) } };
  const tree = HomeHeader.type(props);
  assert.equal(text(tree), 'Autour de vousExplorer les départs9+A');
  const buttons = nodes(tree).filter(node => node.type === 'Button');
  assert.equal(buttons.length, 3); buttons.forEach(button => button.props.onPress());
  assert.deepEqual(calls, ['discover', '/notifications', '/profile']);
  assert.equal(buttons[2].props.accessibilityLabel, 'Ouvrir le profil', 'profile at the right, notifications still available');
  assert.match(text(HomeHeader.type({ ...props, ongoingDriverTrip: {} })), /Trajet en cours/);
  assert.match(text(HomeHeader.type({ ...props, ongoingBookedTrip: {} })), /Trajet en cours/);
  assert.doesNotMatch(text(HomeHeader.type({ ...props, trackedTripInfo: { role: 'driver' } })), /en cours/);
});

test('Home header has no permission button; contextual onboarding replaces the blinking shortcut', () => {
  const base = { insets: { top: 20 }, profileInitial: 'A', unreadNotifications: 0 };
  for (const extra of [{ isDriver: false, userId: 'passenger' }, { isDriver: true }]) {
    assert.equal(nodes(HomeHeader.type({ ...base, ...extra })).some(n => n.type === 'LocationPermission'), false);
  }
  for (const isScreenActive of [true, false]) {
    const tree = HomeHeader.type({ ...base, isDriver: true, userId: 'driver', isScreenActive });
    const controls = nodes(tree).filter(n => ['Button', 'LocationPermission'].includes(n.type));
    assert.deepEqual(controls.map(n => n.type), ['Button', 'Button']);
  }
});

test('Home identity uses the signed-in first name for both roles, never an available photo or a fake city name', () => {
  for (const isDriver of [true, false]) {
    const hooks = hookHarness();
    const { useHomeSheet } = loader({ '@/hooks/useDisplayReads': { useDisplayReadsEnabled: () => true }, react: hooks.react, 'react-native': native })('hooks/home/useHomeSheet.ts');
    const props = { isDriver, width: 390, height: 844, insets: { bottom: 34 }, latestTrips: [], availableDriverRequests: [] };
    for (const [currentUser, expected, initial] of [
      [{ firstName: '  élise  ', name: 'Nom différent', profilePicture: 'photo-test', avatar: 'avatar-test' }, 'élise', 'N'],
      [{ firstName: ' \t ', name: '  Alex   Exemple ' }, 'Alex', 'A'],
      [{ firstName: '', name: ' ' }, '', '?'],
      [undefined, '', '?'],
      [{ firstName: 'Béatrice', profilePicture: 'autre-photo-test' }, 'Béatrice', 'B'],
      [{ name: 'e\u0301lise' }, 'e\u0301lise', 'É'],
      [{ name: 'ßurname' }, 'ßurname', 'S'],
    ]) {
      props.currentUser = currentUser;
      const result = hooks.render(() => useHomeSheet(props));
      assert.equal(result.firstName, expected);
      assert.equal(result.profileInitial, initial);
      assert.equal(Object.hasOwn(result, 'avatarUri'), false);
    }
    hooks.unmount();
  }
});

test('profile button renders only one uppercase initial even when photo props exist, and still opens the profile', () => {
  const calls = [];
  for (const initial of ['É', 'A', '?', 'B']) {
    const tree = HomeHeader.type({ profileInitial: initial, insets: { top: 20 }, unreadNotifications: 0,
      avatarUri: 'photo-test', profilePicture: 'photo-test', router: { push: path => calls.push(path) } });
    const button = nodes(tree).find(node => node.props.accessibilityLabel === 'Ouvrir le profil');
    assert.equal(text(button), initial);
    assert.deepEqual(nodes(button).map(node => node.type), ['Button', 'Text']);
    button.props.onPress();
  }
  assert.deepEqual(calls, Array(4).fill('/profile'));
});

test('passenger destination opens the request form; the driver tab changes only the Home view', () => {
  const calls = [], modes = [];
  const tree = HomeTripsSheet.type({ ...base, router: { push: route => calls.push(route) }, onSelectMode: mode => modes.push(mode) });
  for (const label of [orderLabel, 'Accueil conducteur']) {
    const button = nodes(tree).find(node => node.type === 'Button' && node.props.accessibilityLabel === label);
    assert.ok(button); assert.equal(button.props.accessibilityRole, label === 'Accueil conducteur' ? 'tab' : 'button');
    assert.ok(flatten(button.props.style).minHeight >= 44);
    for (const labelNode of nodes(button).filter(node => node.type === 'Text')) {
      assert.equal(labelNode.props.numberOfLines, undefined);
      assert.notEqual(labelNode.props.allowFontScaling, false);
      assert.notEqual(labelNode.props.adjustsFontSizeToFit, true);
    }
    button.props.onPress();
  }
  assert.deepEqual(calls, [{ pathname: '/request-create', params: { entry: 'home' } }]);
  assert.deepEqual(modes, ['driver']);
  assert.match(text(tree), /ConducteurPassager/);
  assert.equal(nodes(tree).find(node => node.props.accessibilityLabel === orderLabel).props.accessibilityHint,
    'Ouvre le choix de la destination.');
  assert.doesNotMatch(text(tree), /Trajets publiés ou véhicule à commander/);
  assert.equal(nodes(tree).find(node => node.props.accessibilityLabel === 'Accueil conducteur').props.accessibilityState.selected, false);
  assert.equal(nodes(tree).some(node => node.type === 'Button' && text(node) === 'Commander'), false);
  assert.doesNotMatch(text(tree), /Bonjour/);
  assert.equal(nodes(tree).some(node => node.type === 'HomeDestinationShortcuts'), false);
  assert.doesNotMatch(text(tree), /Maison|Travail|Récents/);
  const content = nodes(tree);
  assert.ok(content.findIndex(node => node.props.accessibilityLabel === orderLabel)
    < content.findIndex(node => node.props.testID === 'home-discovery-actions'));
  assert.ok(content.some(node => node.props.accessibilityLabel === 'Voir tous les trajets'));
  assert.doesNotMatch(text(tree), /Demander/);
});

test('driver dashboard keeps publishing, passenger travel, clients and revenue without public trip discovery', () => {
  const modes = [], calls = [];
  const tree = HomeTripsSheet.type({ ...base, isDriver: true, isRequestsSheetMode: true, isScreenActive: true,
    router: { push: path => calls.push(path) }, onSelectMode: mode => modes.push(mode), openSheetIndex: () => calls.push('all') });
  const elements = nodes(tree);
  for (const label of ['Publier un trajet', 'Voir tout']) {
    elements.find(node => node.type === 'Button' && text(node) === label).props.onPress();
  }
  elements.find(node => node.props.accessibilityLabel === 'Accueil passager').props.onPress();
  elements.find(node => node.props.accessibilityLabel === '0 clients disponibles').props.onPress();
  assert.equal(elements.some(node => node.type === 'HomeDriverStatus'), false);
  assert.doesNotMatch(text(tree), /Indisponible|Hors ligne|En ligne/);
  elements.find(node => node.type === 'HomeDriverEarnings').props.onPress();
  assert.deepEqual(modes, ['passenger']);
  assert.deepEqual(calls, ['/publish', 'all', 'all', '/driver-earnings']);
  const passengerButton = elements.find(node => node.props.accessibilityLabel === 'Accueil passager');
  assert.ok(flatten(passengerButton.props.style).minHeight >= 44);
  assert.equal(passengerButton.props.accessibilityHint, 'Afficher la vue passager sans quitter l’accueil.');
  assert.doesNotMatch(text(tree), /Bonjour/);
  assert.equal(elements.filter(node => node.props.accessibilityRole === 'tab').length, 2);
  assert.equal(elements.some(node => node.type === 'Button' && text(node) === 'Trajets'), false);
  assert.equal(elements.some(node => node.type === 'HomeDestinationShortcuts'), false);
  assert.equal(elements.find(node => node.type === 'HomeDriverEarnings').props.active, true);
});

test('passenger view offers a single full-size order button for either account, including with larger text', t => {
  t.after(() => { homeFontScale = 1; });
  for (const driverAccount of [true, false]) {
    for (const scale of [1, 1.8]) {
      homeFontScale = scale;
      const calls = [];
      const tree = HomeTripsSheet.type({ ...base, driverAccount, isDriver: false,
        router: { push: href => calls.push(href) } });
      const buttons = nodes(tree).filter(node => node.props.accessibilityLabel === orderLabel);
      assert.equal(buttons.length, 1);
      const [action] = buttons;
      const style = flatten(action.props.style);
      assert.ok(style.minHeight >= 64);
      assert.equal(style.height, undefined);
      assert.deepEqual(nodes(action).filter(node => node.type === 'Text').map(text),
        ['Où allez-vous ?', 'Commander un trajet']);
      const icons = nodes(action).filter(node => node.type === 'Icon');
      assert.deepEqual(icons.map(node => node.props.name), scale === 1 ? ['search', 'arrow-forward'] : ['search']);
      assert.ok(icons.every(icon => icon.props.accessible === false));
      action.props.onPress();
      assert.deepEqual(calls, [{ pathname: '/request-create', params: { entry: 'home' } }]);
    }
  }
});

test('passenger and driver primary actions have readable white labels on burnt orange', () => {
  const { HOME_DASHBOARD_COLORS: c } = load('features/home/homeDashboardTheme.ts');
  assert.equal(c.blue, '#1E2A4A');
  assert.equal(c.orange, '#D1430F');
  const elements = nodes(HomeTripsSheet.type(base));
  const driverElements = nodes(HomeTripsSheet.type({ ...base, isDriver: true }));
  const button = label => [...elements, ...driverElements].find(node => node.type === 'Button'
    && (text(node) === label || node.props.accessibilityLabel === label));
  const luminance = hex => {
    const values = hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
  };
  for (const [label, color, foreground] of [['Publier un trajet', c.orange, '#FFFFFF'], [orderLabel, c.orange, '#FFFFFF']]) {
    const action = button(label);
    assert.equal(flatten(action.props.style).backgroundColor, color);
    for (const line of nodes(action).filter(node => node.type === 'Text')) {
      assert.equal(flatten(line.props.style).color, foreground);
    }
    const levels = [luminance(foreground), luminance(color)].sort((a, b) => b - a);
    assert.ok((levels[0] + 0.05) / (levels[1] + 0.05) >= 4.5, `${label}: normal-size text contrast`);
  }
  const passengerAction = driverElements.find(node => node.props.accessibilityLabel === 'Accueil passager');
  for (const node of nodes(passengerAction)) {
    if (node.type === 'Text') assert.equal(flatten(node.props.style).color, c.muted);
  }
});

test('only one suggestion mounts, with reserved trips retained if no new trip is available', () => {
  const reserved = { ...trip, id: 'reserved' };
  const props = { ...base, latestTrips: [reserved, trip, { ...trip, id: 'later' }], bookedTripIds: new Set(['reserved']) };
  const suggestions = tree => nodes(tree).filter(node => node.type === HomeSuggestionCard);
  let cards = suggestions(HomeTripsSheet.type(props));
  assert.equal(cards.length, 1); assert.equal(cards[0].props.item.id, 'trip');
  cards = suggestions(HomeTripsSheet.type({ ...props, latestTrips: [reserved] }));
  assert.equal(cards[0].props.booked, true); assert.equal(cards[0].props.item.id, 'reserved');
});

test('reservations on the map are not duplicated; commands remain reachable in discovery after the modal closes', () => {
  const reserved = { ...trip, id: 'reserved' };
  const request = { id: 'nearest' }, otherRequest = { id: 'other-request' };
  const suggestions = props => nodes(HomeTripsSheet.type({ ...base, ...props })).filter(node => node.type === HomeSuggestionCard);
  assert.equal(suggestions({ featuredPassengerTrip: reserved, latestTrips: [reserved], bookedTripIds: new Set(['reserved']) }).length, 0);
  assert.equal(suggestions({ featuredPassengerTrip: reserved, latestTrips: [reserved, trip], bookedTripIds: new Set(['reserved']) })[0].props.item.id, 'trip');
  const driver = { isDriver: true, isRequestsSheetMode: true, highlightedDriverRequest: request };
  assert.equal(suggestions({ ...driver, availableDriverRequests: [request] }).length, 1);
  assert.equal(suggestions({ ...driver, availableDriverRequests: [request, otherRequest] })[0].props.item.id, 'nearest');
  assert.doesNotMatch(text(HomeTripsSheet.type({ ...base, ...driver, availableDriverRequests: [request] })), /sur la carte/);
});

test('passengers never get clients and dismissed requests do not reappear through the fallback', () => {
  const request = { id: 'request', departureDateMin: '2026-12-02', updatedAt: '2026-12-01' };
  const { homePriorityKeys } = load('features/home/homePriorityDismissal.ts');
  const props = { ...base, isRequestsSheetMode: true, availableDriverRequests: [request],
    hiddenHomePriorities: { [homePriorityKeys.nearbyRequest(request)]: true } };
  assert.equal(nodes(HomeTripsSheet.type(props)).some(node => node.type === HomeSuggestionCard), false);
  assert.equal(nodes(HomeTripsSheet.type({ ...props, isDriver: true })).some(node => node.type === HomeSuggestionCard), false);
});

test('no clients never falls back to public trip cards on driver Home', () => {
  for (const state of [{}, { sheetLoading: true }, { sheetError: true }]) {
    const tree = HomeTripsSheet.type({ ...base, ...state, isDriver: true, isRequestsSheetMode: false,
      latestTrips: [trip], availableDriverRequests: [] });
    assert.equal(nodes(tree).some(node => node.type === HomeSuggestionCard), false);
    assert.equal(nodes(tree).filter(node => node.props.accessibilityRole === 'tab').length, 2);
    assert.ok(nodes(tree).some(node => node.props.accessibilityLabel === 'Voir tous les clients'));
    if (!state.sheetLoading && !state.sheetError) assert.match(text(tree), /Aucune commande à proximité/);
  }
});

test('wider departures have an honest scope hint only in the expanded passenger trip feed', () => {
  const props = { ...base, latestTrips: [trip], suggestionScopeLabel: 'Autres départs · moins de 10 km, sous 48 h' };
  assert.match(text(HomeTripsSheet.type(props)), /10 km.*48 h/);
  assert.doesNotMatch(text(HomeTripsSheet.type({ ...props, isDriver: true, isRequestsSheetMode: true })), /10 km/);
  assert.doesNotMatch(text(HomeTripsSheet.type({ ...props, effectiveTripsSheetOpen: false })), /10 km/);
});

test('cached suggestions remain visible during loading and errors without a blocking state', () => {
  for (const state of [{ sheetLoading: true }, { sheetError: true }]) {
    const tree = HomeTripsSheet.type({ ...base, ...state, latestTrips: [trip] });
    assert.ok(nodes(tree).some(node => node.type === HomeSuggestionCard));
    assert.equal(nodes(tree).some(node => node.type === 'HomeSheetLoadingState'), false);
    assert.doesNotMatch(text(tree), /Chargement impossible/);
  }
});

test('loading or failed discovery never hides personal reservations supplied separately', () => {
  const hooks = hookHarness();
  const { useHomeSheet } = loader({ '@/hooks/useDisplayReads': { useDisplayReadsEnabled: () => true }, react: hooks.react, 'react-native': native })('hooks/home/useHomeSheet.ts');
  const props = { isDriver: false, width: 390, height: 844, insets: { bottom: 34 },
    latestTrips: [trip], availableDriverRequests: [], tripsLoading: true, tripsError: false };
  const draw = () => hooks.render(() => useHomeSheet(props));
  assert.equal(draw().sheetLoading, false);
  props.tripsLoading = false; props.tripsError = true; assert.equal(draw().sheetError, false);
  props.latestTrips = []; assert.equal(draw().sheetError, true);
  hooks.unmount();
});

test('dashboard starts open, preserves voluntary collapse and restores the choice after a ride', () => {
  for (const isDriver of [true, false]) {
    const hooks = hookHarness();
    const { useHomeSheet } = loader({ '@/hooks/useDisplayReads': { useDisplayReadsEnabled: () => true }, react: hooks.react, 'react-native': native })('hooks/home/useHomeSheet.ts');
    const props = { isDriver, width: 390, height: 844, insets: { bottom: 34 }, currentUser: {},
      latestTrips: [], availableDriverRequests: [], isScreenActive: true, isHomeSheetLockedRetracted: false };
    const draw = () => hooks.render(() => useHomeSheet(props));
    assert.equal(draw().effectiveTripsSheetOpen, true); assert.equal(draw().isRequestsSheetMode, isDriver);
    props.isHomeSheetLockedRetracted = true; assert.equal(draw().effectiveTripsSheetOpen, false);
    draw().toggleTripsSheet(); props.isHomeSheetLockedRetracted = false;
    assert.equal(draw().effectiveTripsSheetOpen, true);
    draw().toggleTripsSheet(); assert.equal(draw().effectiveTripsSheetOpen, false);
    props.isScreenActive = false; draw(); props.isScreenActive = true;
    assert.equal(draw().effectiveTripsSheetOpen, false);
    props.isHomeSheetLockedRetracted = true; draw(); props.isHomeSheetLockedRetracted = false;
    assert.equal(draw().effectiveTripsSheetOpen, false); hooks.unmount();
  }
});

test('bounded dashboard scrolls vertically and collapse unmounts its content', () => {
  const onLayout = () => {};
  const tree = HomeTripsSheet.type({ ...base, onSheetLayout: onLayout });
  assert.equal(flatten(tree.props.style).height, 470); assert.equal(flatten(tree.props.style).bottom, 96);
  assert.equal(tree.props.onLayout, onLayout);
  assert.equal(nodes(tree).filter(node => node.type === 'Scroll').length, 1);
  const closed = HomeTripsSheet.type({ ...base, effectiveTripsSheetOpen: false, sheetHeight: 78 });
  assert.equal(flatten(closed.props.style).height, 78);
  assert.equal(nodes(closed).some(node => node.type === 'Scroll'), false);
  assert.equal(nodes(closed).some(node => node.props.testID === 'home-discovery-actions'), false);
});

test('discovery follows the role even with an obsolete feed mode, without tabs or a fixed footer', () => {
  for (const isDriver of [true, false]) {
    for (const isRequestsSheetMode of [true, false]) {
      for (const state of [{}, { sheetLoading: true }, { sheetError: true }]) {
        const calls = [], modes = [];
        const tree = HomeTripsSheet.type({ ...base, ...state, isDriver, isRequestsSheetMode,
          latestTrips: Array.from({ length: 10 }, (_, i) => ({ ...trip, id: `trip-${i}` })),
          availableDriverRequests: Array.from({ length: 10 }, (_, i) => ({ id: `request-${i}` })),
          setHomeSheetMode: mode => modes.push(mode), openSheetIndex: () => calls.push('all'),
        });
        const elements = nodes(tree);
        const controls = elements.find(node => node.props.testID === 'home-discovery-actions');
        const scroll = elements.find(node => node.type === 'Scroll');
        assert.ok(controls);
        assert.equal(nodes(scroll).includes(controls), true, 'controls belong to the scrolling header, not a fixed footer');
        assert.equal(flatten(controls.props.style).position, undefined);
        assert.equal(elements.filter(node => node.props.testID === 'home-discovery-actions').length, 1);
        const cards = elements.filter(node => node.type === HomeSuggestionCard);
        assert.ok(cards.every(card => elements.indexOf(controls) < elements.indexOf(card)), 'longer lists cannot push controls below the suggestions');
        assert.equal(flatten(tree.props.style).height, base.sheetHeight, 'map space is preserved');
        const buttons = nodes(controls).filter(node => node.type === 'Button');
        assert.equal(buttons.length, 1);
        assert.equal(cards.length, 1);
        assert.equal(cards[0].props.kind, isDriver ? 'request' : 'trip');
        for (const button of buttons) {
          assert.ok(flatten(button.props.style).minHeight >= 44);
          button.props.onPress();
          for (const label of nodes(button).filter(node => node.type === 'Text')) {
            assert.equal(label.props.numberOfLines, undefined);
            assert.notEqual(label.props.allowFontScaling, false);
          }
        }
        assert.deepEqual(calls, ['all']);
        assert.deepEqual(modes, []);
        assert.equal(text(buttons.at(-1)), 'Voir tout');
        assert.equal(buttons.at(-1).props.accessibilityLabel, isDriver ? 'Voir tous les clients' : 'Voir tous les trajets');
        const tabs = buttons.filter(button => button.props.accessibilityRole === 'tab');
        assert.equal(tabs.length, 0);
      }
    }
  }
});

test('driver switches to passenger Home without navigation or role mutation; publishing stays primary', () => {
  for (const isRequestsSheetMode of [true, false]) {
    const calls = [], modes = [];
    const tree = HomeTripsSheet.type({ ...base, isDriver: true, isRequestsSheetMode,
      router: { push: route => calls.push(route) }, onSelectMode: mode => modes.push(mode) });
    const elements = nodes(tree);
    const order = elements.find(node => node.props.accessibilityLabel === 'Accueil passager');
    const publish = elements.find(node => node.type === 'Button' && text(node) === 'Publier un trajet');
    assert.equal(flatten(publish.props.style).flex, undefined, 'publish spans the full width');
    assert.equal(order.props.accessibilityRole, 'tab');
    assert.equal(text(order), 'Passager');
    assert.doesNotMatch(text(order), /Voyager comme passager|chercher un trajet/);
    assert.equal(elements.filter(node => node.type === 'Button' && ['Publier un trajet', 'Commander'].includes(text(node))).length, 1);
    for (const button of [order, publish]) {
      assert.ok(flatten(button.props.style).minHeight >= 44);
      for (const label of nodes(button).filter(node => node.type === 'Text')) {
        assert.equal(label.props.numberOfLines, undefined);
        assert.notEqual(label.props.allowFontScaling, false);
      }
    }
    order.props.onPress();
    assert.deepEqual(calls, []);
    assert.deepEqual(modes, ['passenger']);
  }
});

test('empty, loading and failed feeds retain inline discovery controls ahead of their state message', () => {
  for (const isDriver of [true, false]) {
    for (const state of [{}, { sheetLoading: true }, { sheetError: true }]) {
      const tree = HomeTripsSheet.type({ ...base, ...state, isDriver, isRequestsSheetMode: true });
      const scroll = nodes(tree).find(node => node.type === 'Scroll');
      const children = scroll.props.children.flat().filter(React.isValidElement);
      const controls = children.find(node => node.props.testID === 'home-discovery-actions');
      const stateNode = children.find(node => node.type === 'HomeSheetLoadingState'
        || /Aucune commande à proximité|Aucun trajet disponible|Chargement impossible/.test(text(node)));
      assert.ok(controls); assert.ok(stateNode);
      assert.ok(children.indexOf(controls) < children.indexOf(stateNode));
    }
  }
});

test('native measurements position the control without layout loops and reject invalid sizes', () => {
  for (const platform of ['ios', 'android']) {
    const hooks = hookHarness(); let changedMeasurements = 0;
    const react = { ...hooks.react, useState: initial => {
      const [value, set] = hooks.react.useState(initial);
      return [value, next => set(previous => {
        const updated = typeof next === 'function' ? next(previous) : next;
        if (updated?.height && updated !== previous) changedMeasurements++;
        return updated;
      })];
    } };
    const { useHomeSheet } = loader({ '@/hooks/useDisplayReads': { useDisplayReadsEnabled: () => true }, react, 'react-native': { ...native, Platform: { OS: platform } } })('hooks/home/useHomeSheet.ts');
    const { Spacing } = load('constants/styles.ts');
    const props = { isDriver: true, width: 390, height: 844, insets: { bottom: 34 }, latestTrips: [], availableDriverRequests: [] };
    const draw = () => hooks.render(() => useHomeSheet(props));
    const open = draw(), event = height => ({ nativeEvent: { layout: { height } } });
    open.onSheetLayout(event(470.2)); let state = draw();
    assert.equal(state.locationButtonBottom, state.sheetBottomOffset + 471 + Spacing.md);
    assert.equal(state.sheetHeight, open.sheetHeight); assert.equal(state.onSheetLayout, open.onSheetLayout);
    for (let i = 0; i < 100; i++) { state.onSheetLayout(event(470.2)); state = draw(); }
    assert.equal(changedMeasurements, 1);
    for (const invalid of [0, -1, NaN, Infinity]) state.onSheetLayout(event(invalid));
    assert.equal(draw().locationButtonBottom, state.locationButtonBottom);
    draw().toggleTripsSheet(); state = draw();
    assert.equal(state.locationButtonBottom, state.sheetBottomOffset + 78 + Spacing.md);
    props.width = 320; assert.equal(draw().sheetHeight, 78); hooks.unmount();
  }
});

test('Home forwards foreground state to the loader without changing dashboard height', () => {
  for (const active of [true, false]) {
    const tree = HomeTripsSheet.type({ ...base, sheetLoading: true, isScreenActive: active });
    assert.equal(nodes(tree).find(node => node.type === 'HomeSheetLoadingState').props.active, active);
    assert.equal(flatten(tree.props.style).height, base.sheetHeight);
  }
});

test('suggestion price distinguishes free from unknown and its action opens details, never accepts a ride', () => {
  const opened = [], props = { kind: 'trip', item: trip, onOpen: id => opened.push(id) };
  const tree = HomeSuggestionCard.type(props); assert.match(text(tree), /Gratuit.*Réserver/);
  tree.props.onPress(); assert.deepEqual(opened, ['trip']);
  assert.match(text(HomeSuggestionCard.type({ ...props, item: { ...trip, price: undefined } })), /À préciser/);
  assert.match(text(HomeSuggestionCard.type({ ...props, booked: true })), /Voir$/);
  assert.match(tree.props.accessibilityHint, /confirmer votre choix/);
  assert.equal(nodes(tree).some(node => node.type === 'Image'), false);
  const { HOME_DASHBOARD_COLORS: c } = load('features/home/homeDashboardTheme.ts');
  const reserveAction = nodes(tree).find(node => node.type === 'View' && text(node) === 'Réserver');
  assert.equal(flatten(reserveAction.props.style).backgroundColor, c.blue);
  assert.equal(flatten(nodes(reserveAction).find(node => node.type === 'Text').props.style).color, '#FFFFFF');
  const freeBadge = nodes(tree).find(node => node.type === 'View' && text(node) === 'Gratuit');
  assert.equal(flatten(freeBadge.props.style).backgroundColor, c.paleGreen);
});

test('driver publish action uses orange without changing its destination', () => {
  const { HOME_DASHBOARD_COLORS: c } = load('features/home/homeDashboardTheme.ts');
  const calls = [];
  const tree = HomeTripsSheet.type({ ...base, isDriver: true, router: { push: path => calls.push(path) } });
  const button = nodes(tree).find(node => node.type === 'Button' && text(node) === 'Publier un trajet');
  assert.equal(flatten(button.props.style).backgroundColor, c.orange);
  assert.equal(flatten(nodes(button).find(node => node.type === 'Text').props.style).color, '#FFFFFF');
  button.props.onPress(); assert.deepEqual(calls, ['/publish']);
});

test('Home has no separate followed-orders shortcut and keeps the client list accessible', () => {
  for (const isDriver of [true, false]) {
    const calls = [];
    const tree = HomeTripsSheet.type({ ...base, isDriver, openSheetIndex: () => calls.push('list') });
    assert.doesNotMatch(text(tree), /Commandes suivies|Mes propositions|Demandes suivies/);
    const seeAll = nodes(tree).find(node => node.type === 'Button' && text(node) === 'Voir tout');
    assert.ok(seeAll); seeAll.props.onPress();
    assert.deepEqual(calls, ['list']);
  }
});

test('passenger driver preview has no driver status/earnings subscriptions or background-discovery prompt', () => {
  const calls = [];
  const onDriverSetup = () => calls.push('setup');
  const header = HomeHeader.type({ isDriver: true, driverAccount: false, insets: { top: 0 }, onDriverSetup,
    router: { push: route => calls.push(route) } });
  assert.equal(nodes(header).some(node => node.type === 'HomeDriverStatus'), false);
  nodes(header).find(node => node.props.accessibilityLabel === 'Compléter mon profil conducteur').props.onPress();
  const tree = HomeTripsSheet.type({ ...base, isDriver: true, driverAccount: false, onDriverSetup });
  assert.equal(nodes(tree).some(node => node.type === 'HomeDriverEarnings'), false);
  assert.equal(nodes(tree).find(node => node.type === 'LocationAccess').props.background, undefined);
  nodes(tree).find(node => node.props.accessibilityLabel === 'Compléter mon profil conducteur').props.onPress();
  nodes(tree).find(node => node.props.accessibilityLabel === 'Voir tous les clients').props.onPress();
  assert.deepEqual(calls, ['setup', 'setup', 'setup']);
});

test('client acceptance shares the primary orange; green remains a status color', () => {
  const { HOME_DASHBOARD_COLORS: c } = load('features/home/homeDashboardTheme.ts');
  const tree = HomeSuggestionCard.type({ kind: 'request', item: {
    id: 'request', passengerName: 'Client test', departure: trip.departure, arrival: trip.arrival,
    departureDateMin: trip.departureTime, departureDateMax: trip.departureTime, numberOfSeats: 1,
  }, onOpen() {} });
  const action = nodes(tree).find(node => node.type === 'View' && text(node) === 'Accepter');
  assert.equal(flatten(action.props.style).backgroundColor, c.orange);
  assert.equal(flatten(nodes(action).find(node => node.type === 'Text').props.style).color, '#FFFFFF');
  const { styles } = load('features/home/HomeTripsSheet.styles.ts');
  assert.equal(styles.availabilityDotOnline.backgroundColor, c.green);
  assert.equal(styles.availabilityOnline.backgroundColor, c.paleGreen);
});
