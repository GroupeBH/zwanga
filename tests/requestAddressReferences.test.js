const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const hooks = hookHarness();
const load = loader({
  react: { ...React, ...hooks.react },
  'react-native': { View: 'View', Text: 'Text', TextInput: 'Input', TouchableOpacity: 'Button', ScrollView: 'Scroll',
    ActivityIndicator: 'Spinner', StyleSheet: { create: x => x } },
  '@expo/vector-icons': { Ionicons: 'Icon' },
  '@/utils/reanimated': { __esModule: true, default: { View: 'AnimatedView' }, FadeIn: {} },
  'react-native-maps': { __esModule: true, default: 'Map', Marker: 'Marker', Polyline: 'Line', PROVIDER_GOOGLE: 'google' },
  '@/components/maps/RoutePointMarker': { RoutePointMarker: 'Marker' },
  '@/assets/images/map-markers/trip-detail-marker-departure.png': 1,
  '@/assets/images/map-markers/trip-detail-marker-arrival.png': 2,
});
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!React.isValidElement(tree)) return [];
  return [tree, ...nodes(tree.props.children)];
}
function words(tree) {
  if (typeof tree === 'string') return tree;
  if (Array.isArray(tree)) return tree.map(words).join('');
  return React.isValidElement(tree) ? words(tree.props.children) : '';
}

test('departure and arrival have separate, labelled optional inputs in both map and manual mode', () => {
  const { RequestRouteStep } = load('components/trip-request/RequestRouteStep.tsx');
  for (const addressInputMode of ['map', 'manual']) {
    const changes = [];
    const tree = RequestRouteStep({ addressInputMode, addressSectionStep: 'departure', selectedVehicleTypes: ['car'], numberOfSeats: 1,
      favoriteSuggestions: [], vehicleOptions: [], showQuickLandmarks: false, departureReference: 'Pharmacie', arrivalReference: 'Portail bleu',
      departureAddress: 'Départ test', arrivalAddress: 'Arrivée test', hasDepartureAddress: true, hasArrivalAddress: true,
      departureManualAddress: '', departureTouchedRef: { current: false },
      setDepartureReference: value => changes.push(['departure', value]), setArrivalReference: value => changes.push(['arrival', value]),
    });
    const fields = nodes(tree).filter(n => n.type.name === 'RequestReferenceField');
    assert.deepEqual(fields.map(n => n.props.target), ['departure', 'arrival']);
    for (const field of fields) {
      assert.equal(field.props.collapsible, true);
      assert.equal(field.props.required, false);
    }
    const inputs = fields.map(field => {
      const optional = field.type(field.props);
      const input = hooks.render(() => optional.type(optional.props));
      assert.match(input.props.accessibilityLabel, /facultatif/);
      assert.equal(input.props.maxLength, 200);
      assert.ok(input.props.style.minHeight >= 44);
      return input;
    });
    assert.equal(inputs[0].props.value, 'Pharmacie'); assert.equal(inputs[1].props.value, 'Portail bleu');
    inputs[0].props.onChangeText('Entrée principale'); inputs[1].props.onChangeText('Devant le marché');
    assert.deepEqual(changes, [['departure', 'Entrée principale'], ['arrival', 'Devant le marché']]);
  }
});

test('empty optional landmarks expand on tap, keep focus when cleared and collapse only on blur', () => {
  const Field = load('components/trip-request/RequestReferenceField.tsx').RequestReferenceField;
  const props = { target: 'departure', collapsible: true, value: '', onChangeText: text => { props.value = text; } };
  const draw = () => {
    const optional = Field(props);
    return hooks.render(() => optional.type(optional.props));
  };
  assert.equal(draw().props.accessibilityLabel, 'Ajouter un repère au départ');
  draw().props.onPress();
  assert.equal(draw().props.autoFocus, true);
  draw().props.onChangeText('Portail');
  draw().props.onChangeText('');
  assert.equal(draw().type, 'Input');
  draw().props.onBlur();
  assert.equal(draw().type, 'Button');
  props.disabled = true;
  draw().props.onPress();
  assert.equal(draw().type, 'Button');
  const required = Field({ ...props, required: true, disabled: false });
  assert.equal(nodes(required).find(n => n.type === 'Input').props.accessibilityLabel, 'Repère au départ, obligatoire');
});

test('editing exposes both saved references and marks only coarse addresses as required', () => {
  const { RequestEditReferences } = load('features/request-detail/RequestEditReferences.tsx');
  const changes = [];
  const tree = RequestEditReferences({ editAddressInputMode: 'manual', editDepartureAddress: 'Gombe',
    editArrivalAddress: 'Avenue de la Victoire', editDepartureReference: 'Pharmacie', editArrivalReference: 'Entrée B',
    setEditDepartureReference: value => changes.push(value), setEditArrivalReference() {} });
  const fields = nodes(tree).filter(n => n.type.name === 'RequestReferenceField');
  assert.equal(fields.length, 2);
  assert.equal(fields[0].props.required, true); assert.equal(fields[0].props.value, 'Pharmacie');
  assert.equal(fields[1].props.required, false); assert.equal(fields[1].props.value, 'Entrée B');
  fields[0].props.onChangeText('École'); assert.deepEqual(changes, ['École']);
});

test('route preview includes nonempty landmarks without replacing addresses or adding empty labels', () => {
  const { RequestRoutePreview } = load('components/trip-request/RequestRoutePreview.tsx');
  const props = { departureAddress: 'Départ test', arrivalAddress: 'Arrivée test', departureReference: '  Pharmacie  ',
    arrivalReference: 'Portail bleu', routeCoordinates: [], onEditRoute() {}, editDisabled: false };
  const draw = () => hooks.render(() => RequestRoutePreview.type(props));
  const preview = draw();
  assert.match(words(preview), /Départ testRéférence : Pharmacie/);
  assert.match(words(preview), /Arrivée testRéférence : Portail bleu/);
  assert.equal(nodes(preview).filter(n => n.type === 'Map').length, 0, 'the native map is not mounted until requested');
  nodes(preview).find(n => n.type === 'Button' && words(n) === 'Voir la carte').props.onPress();
  const expanded = draw();
  assert.equal(nodes(expanded).filter(n => n.type === 'Map').length, 1);
  nodes(expanded).find(n => n.type === 'Button' && words(n) === 'Masquer la carte').props.onPress();
  assert.equal(nodes(draw()).filter(n => n.type === 'Map').length, 0);
  let step;
  props.onEditRoute = () => { step = 'route'; };
  nodes(draw()).find(n => n.props.accessibilityLabel === 'Modifier le départ et la destination').props.onPress();
  assert.equal(step, 'route');
  props.editDisabled = true;
  assert.equal(nodes(draw()).find(n => n.props.accessibilityLabel === 'Modifier le départ et la destination').props.disabled, true);
  props.departureReference = '  '; props.arrivalReference = '';
  assert.doesNotMatch(words(draw()), /Référence/);
  hooks.unmount();
});

test('publication uses reference labels for both optional fields without changing their values or callbacks', () => {
  const loadPublication = loader({
    'react-native': { View: 'View', Text: 'Text', TextInput: 'Input', TouchableOpacity: 'Button', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '../screen-styles/app/publish/index': { styles: {} },
    '@/components/address/ManualAddressStatus': { ManualAddressStatus: 'Status' },
    '@/utils/reanimated': { default: { View: 'Animated' } },
  });
  const { PublishRouteFields } = loadPublication('features/publish/PublishRouteFields.tsx');
  const { PublishRouteStep } = loadPublication('features/publish/PublishRouteStep.tsx');
  const changes = [];
  const props = { departureReference: '', arrivalReference: '', renderGpsStatus: () => null,
    setShowDepartureReference: value => changes.push(['openDeparture', value]),
    setShowArrivalReference: value => changes.push(['openArrival', value]),
    setDepartureReference: value => changes.push(['departure', value]),
    setArrivalReference: value => changes.push(['arrival', value]) };
  const closed = PublishRouteStep(props);
  const add = nodes(closed).filter(n => n.props.accessibilityLabel === 'Ajouter des références de départ et d’arrivée');
  assert.equal(add.length, 1);
  add.forEach(button => button.props.onPress());
  const opened = PublishRouteFields({ ...props, shouldShowDepartureReference: true, shouldShowArrivalReference: true,
    departureReference: 'Entrée principale', arrivalReference: 'Portail bleu' });
  assert.match(words(opened), /Référence de départ.*Référence d’arrivée/);
  assert.doesNotMatch(words(opened), /Repère/);
  const inputs = nodes(opened).filter(n => n.type === 'Input');
  assert.deepEqual(inputs.map(n => n.props.accessibilityLabel), ['Référence de départ, facultative', 'Référence d’arrivée, facultative']);
  assert.deepEqual(inputs.map(n => n.props.value), ['Entrée principale', 'Portail bleu']);
  inputs[0].props.onChangeText('Pharmacie'); inputs[1].props.onChangeText('Station');
  assert.deepEqual(changes, [['openDeparture', true], ['openArrival', true], ['departure', 'Pharmacie'], ['arrival', 'Station']]);
});

test('controller exposes landmarks, preserves them across steps and swaps them with their addresses', () => {
  const hooks = hookHarness();
  const draft = { departureReference: 'Pharmacie', arrivalReference: 'Portail bleu',
    departureManualAddress: 'Départ test', arrivalManualAddress: 'Arrivée test',
    departureLocation: { latitude: -4.32, longitude: 15.3 }, arrivalLocation: { latitude: -4.35, longitude: 15.35 } };
  for (const name of ['DepartureReference', 'ArrivalReference', 'DepartureManualAddress', 'ArrivalManualAddress', 'DepartureLocation', 'ArrivalLocation']) {
    const key = name[0].toLowerCase() + name.slice(1);
    draft[`set${name}`] = value => { draft[key] = value; };
  }
  let submission;
  const { useRequestTripController } = loader({ react: { ...hooks.react, startTransition: fn => fn() },
    './useRequestDraft': { useRequestDraft: () => ({ ...draft }) },
    './useRequestSchedule': { useRequestSchedule: () => ({}) },
    './useRequestSubmission': { useRequestSubmission: props => { submission = props; return {}; } },
    './useRequestRouteEffects': { useRequestRouteEffects: () => ({}) },
    './useRequestQuickPlaces': { useRequestQuickPlaces: () => ({}) },
    './useRequestBudgetSummary': { useRequestBudgetSummary: () => ({ hasDepartureAddress: true, hasArrivalAddress: true }) },
    './useRequestRoutePrefill': { useRequestRoutePrefill: () => ({}) },
    './useDirectDriverPrefill': { useDirectDriverPrefill: () => ({ blocked: false }) },
    '@/hooks/useUserLocation': { useUserLocation: () => ({}) },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/store/api/googleMapsApi': { useGeocodeMutation: () => [() => {}] },
    '@/store/api/userApi': { useGetFavoriteLocationsQuery: () => ({}) },
    'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({}) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({}) },
  })('hooks/trip-request/useRequestTripController.ts');
  const render = () => hooks.render(useRequestTripController);
  let view = render();
  view.setDepartureReference('Devant la pharmacie'); view.setArrivalReference('Portail vert');
  render().setRequestFormStep('details');
  assert.equal(render().departureReference, 'Devant la pharmacie');
  render().setRequestFormStep('route');
  render().swapRoutePoints();
  view = render();
  assert.equal(view.departureReference, 'Portail vert'); assert.equal(view.arrivalReference, 'Devant la pharmacie');
  assert.equal(view.departureManualAddress, 'Arrivée test'); assert.equal(view.arrivalManualAddress, 'Départ test');
  assert.deepEqual(view.departureLocation, { latitude: -4.35, longitude: 15.35 });
  assert.equal(submission.departureReference, 'Portail vert'); assert.equal(submission.arrivalReference, 'Devant la pharmacie');
  hooks.unmount();
});
