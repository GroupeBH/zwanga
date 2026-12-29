const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)];
const native = { Text: 'Text', View: 'View', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: s => s } };
const svg = { __esModule: true, default: 'Svg', Rect: 'Rect', Circle: 'Circle', Path: 'Path', G: 'G' };
const load = loader({ 'react-native': native, 'react-native-svg': svg });
const { documentProgress, documentPresentation, documentNews } = load('features/pro-services/documentPresentation.ts');

test('all offered document types have local illustrations and a readable fallback', () => {
  const { DocumentIllustration } = load('features/pro-services/DocumentIllustration.tsx');
  for (const code of ['nouveau-permis', 'renouvellement-permis', 'plaque-immatriculation', 'carte-rose', 'mutation',
    'attestation-perte', 'vignette-annuelle', 'autocollant-hvk', 'controle-technique', 'autorisation-transport', 'assurance-auto', 'fiche-enregistrement', 'taxe-stationnement']) {
    assert.notEqual(documentPresentation(code).kind, 'document');
    const tree = DocumentIllustration({ code });
    assert.equal(tree.type, 'Svg'); assert.equal(tree.props.width, 76);
    assert.equal(nodes(tree).some(node => node.props?.href || node.props?.uri), false, 'no image download or personal data');
  }
  assert.equal(documentPresentation('unknown').label, 'Document demandé');
  assert.equal(documentPresentation('unknown', 'Libellé du catalogue').label, 'Libellé du catalogue');
});

test('status summaries distinguish waiting, action required and terminal outcomes', () => {
  for (const status of ['submitted', 'reviewing', 'needs_info', 'quoted', 'accepted', 'processing', 'ready', 'completed'])
    assert.ok(documentProgress(status).stage >= 0);
  for (const status of ['cancelled', 'rejected', 'future_unknown']) assert.equal(documentProgress(status).stage, -1);
  assert.match(documentProgress('needs_info').next, /complétez/);
  assert.match(documentProgress('quoted').next, /conditions/);
  assert.doesNotMatch(documentProgress('ready').title, /terminées/);
});

test('tracking uses only dated public events, with duplicates removed and no invented transition details', () => {
  const events = [
    { id: 'a', action: 'submitted', createdAt: '2026-12-01T10:00:00Z' },
    { id: 'b', action: 'status_changed', createdAt: '2026-12-02T10:00:00Z' },
    { id: 'b', action: 'status_changed', createdAt: '2026-12-02T10:00:00Z' },
    { id: 'c', action: 'private_internal_note', createdAt: '2026-12-03T10:00:00Z' },
    { id: 'd', action: 'quoted', createdAt: 'invalid' },
  ];
  const result = documentNews(events);
  assert.deepEqual(result.map(e => e.id), ['b', 'a']);
  assert.equal(result[0].label, 'Dossier mis à jour'); assert.equal(events.length, 5);
  assert.deepEqual(documentNews(), []);
});

test('detail summary and selected illustrations do not imply a cancelled request is completed', () => {
  const { DocumentCaseProgress, RequestedDocuments, DocumentCaseNews } = load('features/pro-services/DocumentCaseProgress.tsx');
  for (const status of ['cancelled', 'rejected']) {
    const tree = nodes(DocumentCaseProgress({ item: { status, updatedAt: '2026-12-01T10:00:00Z' } }));
    assert.equal(tree.some(node => node.props?.accessibilityLabel?.startsWith('Étape')), false);
  }
  const docs = nodes(RequestedDocuments({ codes: ['carte-rose', 'carte-rose', 'assurance-auto'] }));
  assert.equal(docs.filter(node => node.props?.code).length, 2);
  assert.ok(docs.includes('Carte rose')); assert.equal(DocumentCaseNews({ events: [] }), null);
});

test('successful form submission opens its tracking exactly once, delayed until foreground', () => {
  const hooks = hookHarness(), routes = [], c = { step: 2, sent: 'saved', errors: {}, form: {}, locked: true };
  const { ServiceRequestForm } = loader({ react: hooks.react,
    'react-native': { ...native, Keyboard: { dismiss() {} }, BackHandler: { addEventListener: () => ({ remove() {} }) } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-router': { router: { replace: r => routes.push(r) } },
    './ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} },
    './DocumentIdentityStep': { DocumentIdentityStep: 'Identity' }, './DocumentBasket': {}, './DocumentGarage': {}, './useProServiceForm': { useProServiceForm: () => c }, './ServiceFormFields': {}, './ServiceFormReview': {}, './DocumentSelectionStep': {},
  })('features/pro-services/ServiceRequestForm.tsx');
  const render = active => hooks.render(() => ServiceRequestForm({ offering: { code: 'documents' }, initial: {}, active }));
  render(false); assert.equal(routes.length, 0);
  render(true); render(true); render(false); render(true);
  assert.deepEqual(routes, ['/services/saved']); hooks.unmount();
});

test('other services retain their existing receipt without automatic document navigation', () => {
  const hooks = hookHarness(), routes = [];
  const { ServiceRequestForm } = loader({ react: hooks.react,
    'react-native': { ...native, Keyboard: { dismiss() {} }, BackHandler: { addEventListener: () => ({ remove() {} }) } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-router': { router: { replace: r => routes.push(r) } },
    './ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} },
    './DocumentIdentityStep': { DocumentIdentityStep: 'Identity' }, './DocumentBasket': {}, './DocumentGarage': {}, './useProServiceForm': { useProServiceForm: () => ({ step: 2, sent: 'saved', locked: true }) },
    './ServiceFormFields': {}, './ServiceFormReview': {}, './DocumentSelectionStep': {},
  })('features/pro-services/ServiceRequestForm.tsx');
  const tree = hooks.render(() => ServiceRequestForm({ offering: { code: 'fleet' }, initial: {}, active: true }));
  assert.deepEqual(routes, []); assert.equal(tree.props.title, 'Demande envoyée'); hooks.unmount();
});

test('visible tracking refreshes at a bounded interval and disables reads/actions offline or in background', () => {
  const hooks = hookHarness(), reads = [], routes = [];
  let active = true, online = true;
  const data = { id: 'case', serviceCode: 'documents', status: 'needs_info', canEdit: true,
    application: { fullName: 'Compte de démonstration', documents: [] }, quote: null, documents: [], events: [] };
  const Screen = loader({ react: hooks.react, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    'expo-router': { useLocalSearchParams: () => ({ id: 'case' }), router: { push: r => routes.push(r) } },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => active },
    '@/store/hooks': { useAppSelector: fn => fn({ zwangaApi: { config: { online } } }) },
    '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
    '@/features/pro-services/ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} },
    '@/features/pro-services/DocumentCaseProgress': { DocumentCaseProgress: 'Progress', RequestedDocuments: 'Documents', DocumentCaseNews: 'News' },
    '@/features/pro-services/DocumentCaseOverview': { DocumentCaseOverview: 'Overview' },
    '@/features/pro-services/DocumentPackSummary': { DocumentPackSummary: 'PackSummary' },
    '@/features/pro-services/DocumentFinanceSummary': { DocumentFinanceSummary: 'Finance' },
    '@/features/pro-services/DocumentSupportLink': { DocumentSupportLink: 'Support' },
    '@/features/pro-services/CaseDisclosure': { CaseDisclosure: 'Disclosure' },
    '@/store/api/proServicesApi': { useGetProCaseQuery: (_id, options) => { reads.push(options); return { currentData: data }; },
      useGetProOfferingsQuery: () => ({}), useAcceptProQuoteMutation: () => [() => assert.fail('no acceptance'), {}],
      useCancelProCaseMutation: () => [() => assert.fail('no cancellation'), {}] },
  })('app/services/[id].tsx').default;
  const render = () => nodes(hooks.render(Screen));
  const controls = render();
  assert.equal(reads.at(-1).pollingInterval, 30000); assert.equal(reads.at(-1).skip, false);
  const order = controls.map(n => n.type);
  assert.ok(order.indexOf('Overview') < order.indexOf('Finance'), 'status comes before prices');
  assert.equal(order.includes('Documents'), false, 'the document list is not repeated');
  assert.equal(controls.filter(n => n.type === 'Disclosure').length, 1, 'personal details are folded');
  controls.find(n => n.type === 'Overview').props.onEdit();
  assert.deepEqual(routes, ['/services/edit?id=case']);
  online = false;
  const offline = render().find(n => n.type === 'Overview');
  assert.equal(offline.props.canAct, false); offline.props.onEdit(); assert.equal(routes.length, 1);
  assert.equal(reads.at(-1).pollingInterval, 0); assert.equal(reads.at(-1).skip, true);
  online = true; active = false; render(); assert.equal(reads.at(-1).skip, true);
  active = true; render(); assert.equal(reads.at(-1).refetchOnMountOrArgChange, true);
  assert.equal(render().some(n=>n.props?.title==='Créer une nouvelle demande'),false);
  data.status='cancelled'; data.canCreateNew=true;
  const fresh=render().find(n=>n.props?.title==='Créer une nouvelle demande');
  assert.equal(fresh.props.disabled,false);
  fresh.props.onPress();
  assert.equal(routes.at(-1),'/services/new?service=documents');
  online=false;
  assert.equal(render().find(n=>n.props?.title==='Créer une nouvelle demande').props.disabled,true);
  fresh.props.onPress();
  assert.equal(routes.length,2);
  online=true; data.currentDocumentId='current'; data.canCreateNew=false; data.canEdit=false;
  assert.equal(render().some(n=>n.props?.title==='Créer une nouvelle demande'),false);
  render().find(n=>n.props?.title==='Voir le dossier en cours').props.onPress();
  assert.equal(routes.at(-1),'/services/current');
  hooks.unmount();
});

test('a resumed draft with an existing dossier opens tracking, but its own pending receipt stays mounted', () => {
  for (const hasAttempt of [false, true]) {
    const hooks = hookHarness(), routes = [];
    const c = { step: 0, errors: {}, form: {}, locked: hasAttempt, hasAttempt, busy: hasAttempt };
    const { ServiceRequestForm } = loader({ react: hooks.react,
      'react-native': { ...native, Keyboard: { dismiss() {} }, BackHandler: { addEventListener: () => ({ remove() {} }) } },
      '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-router': { router: { replace: r => routes.push(r) } },
      './ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} },
      './DocumentIdentityStep': { DocumentIdentityStep: 'Identity' }, './DocumentBasket': {}, './DocumentGarage': {}, './useProServiceForm': { useProServiceForm: () => c }, './ServiceFormFields': {}, './ServiceFormReview': {}, './DocumentSelectionStep': { DocumentSelectionStep: 'Documents' },
      './DocumentVehicleStep': { DocumentVehicleStep: 'Vehicle' },
    })('features/pro-services/ServiceRequestForm.tsx');
    const tree = hooks.render(() => ServiceRequestForm({ offering: { code: 'documents' }, initial: {}, active: true, currentDocumentId: 'existing' }));
    assert.deepEqual(routes, hasAttempt ? [] : ['/services/existing']);
    assert.equal(nodes(tree).some(node => node.type === 'Vehicle'), hasAttempt); hooks.unmount();
  }
});
