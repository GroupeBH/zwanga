const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

function nodes(tree) {
  if (tree == null || typeof tree === 'boolean') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}
function nativeUI(extra = {}) {
  return {
    View: 'View', Text: 'Text', TextInput: 'TextInput', TouchableOpacity: 'Button',
    StyleSheet: { create: styles => styles }, ...extra,
  };
}
const offering = { code: 'documents', name: 'Documents', availability: 'open', documentOptions: [{ code: 'permis', label: 'Permis' }] };

test('service buttons keep their accessible title while idle, busy or disabled', () => {
  const { ServiceButton } = loader({
    'react-native': nativeUI({ ActivityIndicator: 'Spinner' }),
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'expo-router': { router: {}, Stack: {} },
    'react-native-safe-area-context': { SafeAreaView: 'Safe' },
  })('features/pro-services/ServiceLayout.tsx');
  let calls = 0;
  for (const state of [{}, { busy: true }, { disabled: true }, { busy: true, disabled: true }, { busy: false }]) {
    const tree = ServiceButton({ title: 'Actualiser mes dossiers', onPress: () => calls++, ...state });
    const disabled = !!(state.busy || state.disabled);
    assert.equal(tree.props.accessibilityLabel, 'Actualiser mes dossiers');
    assert.equal(tree.props.accessibilityRole, 'button');
    assert.deepEqual(tree.props.accessibilityState, { disabled, busy: !!state.busy });
    assert.equal(tree.props.disabled, disabled);
    assert.ok(nodes(tree).includes('Actualiser mes dossiers'));
    if (state.busy) assert.equal(nodes(tree).find(n => n.type === 'Spinner').props.accessible, false);
    if (!disabled) tree.props.onPress();
  }
  assert.equal(calls, 2);
});

test('catalogue opens the matching service and future services have no submit action', () => {
  const routes = [];
  const { OpenService, UnavailableService } = loader({
    'react-native': nativeUI(),
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'expo-router': { router: { push: route => routes.push(route) } },
    './ServiceLayout': { ServiceButton: 'ServiceButton', s: {} },
  })('features/pro-services/ServiceCatalogue.tsx');
  const button = nodes(OpenService({ item: offering })).find(node => node.type === 'Button');
  button.props.onPress();
  assert.equal(routes[0].params.service, 'documents');
  const future = nodes(UnavailableService({ item: { code: 'fleet', title: 'Flottes', description: 'Véhicules', availability: 'coming_soon' } }));
  assert.equal(future.filter(node => node.props?.onPress).length, 0);
  assert.ok(future.includes('À venir'));
});

test('document choices expose accessible multi-selection and toggle only the chosen document', () => {
  const harness = hookHarness();
  const changes = [];
  const { DocumentSelectionStep } = loader({
    react: harness.react, 'react-native': nativeUI(),
    '@expo/vector-icons': { Ionicons: 'Icon' }, './ServiceLayout': { s: {} },
    './DocumentIllustration': { DocumentIllustration: 'DocumentIllustration' },
    './DocumentPackPicker': { DocumentPackPicker: 'PackPicker' },
    '@/store/api/proServicesApi': { useGetDocumentPricesQuery: () => ({}) },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: a => a, displayReadOptions: () => ({}), useDisplayRefetch: () => () => {} },
  })('features/pro-services/DocumentSelectionStep.tsx');
  const controller = { form: { documents: ['permis'], description: '' }, fixedDocuments: [], errors: {}, change: (...args) => changes.push(args) };
  const tree = nodes(harness.render(() => DocumentSelectionStep({ controller, offering })));
  const checkbox = tree.find(node => node.props?.accessibilityRole === 'checkbox');
  assert.equal(checkbox.props.accessibilityState.checked, true);
  assert.equal(checkbox.props.accessibilityLabel, 'Permis');
  checkbox.props.onPress();
  assert.deepEqual(changes, [['documents', []]]);
});

test('an existing document dossier replaces the create button, including a completed dossier', () => {
  const routes = [];
  const { OpenService } = loader({
    'react-native': nativeUI(), '@expo/vector-icons': { Ionicons: 'Icon' },
    'expo-router': { router: { push: value => routes.push(value) } },
    './ServiceLayout': { ServiceButton: 'ServiceButton', s: {} },
  })('features/pro-services/ServiceCatalogue.tsx');
  for (const status of ['submitted', 'completed', 'rejected', 'cancelled']) {
    const tree = nodes(OpenService({ item: offering, current: { id: 'existing', status, canEdit: true } }));
    const button = tree.find(node => node.type === 'Button');
    assert.ok(tree.includes('Suivre ma demande'));
    button.props.onPress();
    assert.equal(routes.at(-1), '/services/existing');
  }
});

test('review keeps details visible and disables edit and consent after an uncertain send', () => {
  const harness = hookHarness();
  const { ServiceFormReview } = loader({
    react: harness.react,
    'react-native': nativeUI(), '@expo/vector-icons': { Ionicons: 'Icon' },
    './ServiceLayout': { s: {} },
    './DocumentEstimateReview': { DocumentEstimateReview: 'Estimate' },
  })('features/pro-services/ServiceFormReview.tsx');
  const tree = nodes(harness.render(() => ServiceFormReview({ offering, controller: {
    form: { fullName: 'Compte test', phone: '0000000000', documents: ['permis'], plate: '', description: '' },
    errors: {}, consent: true, locked: true, goTo() {}, toggleConsent() {},
  } })));
  const estimate = tree.find(node => node.type === 'Estimate');
  assert.deepEqual(estimate.props.documents, ['permis']);
  assert.deepEqual(estimate.props.options, offering.documentOptions);
  assert.ok(tree.includes('Compte test'));
  const controls = tree.filter(node => node.props?.onPress);
  assert.equal(controls.length, 3);
  assert.ok(controls.every(node => node.props.disabled === true));
});

test('form back subscription is removed when inactive and does not dismiss another screen keyboard', () => {
  const harness = hookHarness();
  let listeners = 0;
  let dismissals = 0;
  const c = { autosave: { files: { current: new Map() } }, step: 1, errors: {}, locked: false, goTo() {}, form: { documents: ['permis'], fullName: 'Test', phone: '00000000' } };
  const { ServiceRequestForm } = loader({
    react: harness.react,
    'react-native': nativeUI({
      BackHandler: { addEventListener: () => { listeners++; return { remove() { listeners--; } }; } },
      Keyboard: { dismiss: () => { dismissals++; } },
      ScrollView: 'ScrollView',
    }),
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-router': { router: {} },
    './useProServiceForm': { useProServiceForm: () => c },
    './DocumentIdentityStep': { DocumentIdentityStep: 'Identity' }, './DocumentBasket': {}, './DocumentGarage': {},
    './ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'ServiceButton', s: {} },
    './ServiceFormFields': { ServiceNeedStep: 'Need', ServiceContactStep: 'Contact' },
    './DocumentSelectionStep': { DocumentSelectionStep: 'Documents' },
    './ServiceFormReview': { ServiceFormReview: 'Review' },
  })('features/pro-services/ServiceRequestForm.tsx');
  const render = active => harness.render(() => ServiceRequestForm({ offering, initial: {}, active }));
  render(true);
  assert.equal(listeners, 1);
  assert.equal(dismissals, 1);
  render(false);
  assert.equal(listeners, 0);
  c.step = 2;
  render(false);
  assert.equal(dismissals, 1);
  render(true);
  assert.equal(listeners, 1);
  harness.unmount();
  assert.equal(listeners, 0);
});
