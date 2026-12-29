const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : n ? [n, ...nodes(n.props?.children)] : [];
const flush = () => new Promise(resolve => setImmediate(resolve));
const contact = { fullName: 'Compte Test', phone: '0000000000' };
const policy = { version: 'v2', dossierRateBps: 1000, creditRateBps: 2000, taxRateBps: 1600, prices: [
  { vehicle: 'moto', code: 'nouveau-permis', amountMinor: 4000, pieces: ['Identité'] },
  { vehicle: 'moto', code: 'carte-rose', amountMinor: 6000, pieces: ['Identité', 'Photo'] },
] };
const offering = { code: 'documents', availability: 'open', intake: policy,
  documentOptions: [{ code: 'nouveau-permis', label: 'Permis' }, { code: 'carte-rose', label: 'Carte rose' }] };
const form = { ...contact, documentVehicleType: 'moto', documents: ['nouveau-permis'], description: '', plate: '', vehicleDescription: '' };
function open(store, account, existing, options = offering, broken = false) {
  const h = hookHarness();
  let finished = false;
  const unused = () => { throw Error('No remote call during local draft operations'); };
  const { useProServiceForm } = loader({ react: h.react, 'expo-secure-store': {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 4,
    getItemAsync: async k => { if (broken) throw Error('unavailable'); return store.get(k); },
    setItemAsync: async (k, v, flags) => { assert.equal(flags.keychainAccessible, 4); store.set(k, v); },
    deleteItemAsync: async k => store.delete(k),
  }, '@/store/api/proServicesApi': {
    useCreateProCaseMutation: () => [unused, {}], useUpdateDocumentCaseMutation: () => [unused, {}],
    useLazyGetCurrentDocumentCaseQuery: () => [unused, {}],
  } })('features/pro-services/useProServiceForm.ts');
  const render = () => h.render(() => useProServiceForm(options, contact, existing, true, { userId: account, finished }));
  return { render, close: h.unmount, finish: () => { finished = true; render(); } };
}

test('a draft resumes at the catalogue for its owner only, with no signature, file or consent', async () => {
  const store = new Map();
  const first = open(store, 'driver-a');
  assert.equal(first.render().locked, true); await flush();
  first.render().change('documentVehicleType', 'moto');
  first.render().change('documents', ['carte-rose']);
  first.render().toggleConsent();
  first.render().autosave.setProfile({ ...loader()('features/pro-services/documentContract.ts').initialProfile(form), birthPlace: 'Ville test' });
  first.render(); first.close(); await flush();
  assert.equal(store.size, 1);
  const raw = [...store.values()][0];
  assert.doesNotMatch(raw, /consent|signedName|mention|digest|submissionKey|files|file:|amountMinor/i);
  const other = open(store, 'driver-b'); other.render(); await flush();
  assert.deepEqual(other.render().form.documents, []); other.close();
  const same = open(store, 'driver-a'); same.render(); await flush();
  assert.equal(same.render().stepId, 'documents');
  assert.equal(same.render().consent, false);
  assert.equal(same.render().autosave.profile.birthPlace, 'Ville test');
  assert.deepEqual(same.render().form.documents, ['carte-rose']);
  same.finish(); same.close(); await flush();
  assert.equal(store.size, 0);
});

test('supplement restores only additions, never a changed dossier or outdated pricing policy', async () => {
  const store = new Map();
  const source = { id: 'case', updatedAt: 'old', application: form, editMode: 'add_documents' };
  const first = open(store, 'owner', source); first.render(); await flush();
  first.render().change('documents', [...form.documents, 'carte-rose']); first.render(); first.close(); await flush();
  const original = [...store.entries()];
  const same = open(store, 'owner', source); same.render(); await flush();
  assert.deepEqual(same.render().form.documents, ['nouveau-permis', 'carte-rose']);
  assert.deepEqual(same.render().fixedDocuments, ['nouveau-permis']);
  same.close(); await flush();
  for (const [item, catalogue] of [[{ ...source, updatedAt: 'new' }, offering],
    [source, { ...offering, intake: { ...policy, version: 'new' } }]]) {
    const refreshed = open(new Map(original), 'owner', item, catalogue);
    refreshed.render(); await flush();
    assert.equal(refreshed.render().autosave.restored, false);
    assert.deepEqual(refreshed.render().form.documents, form.documents);
    refreshed.close();
  }
});

test('unavailable secure storage never prevents a manual application', async () => {
  const f = open(new Map(), 'owner', undefined, offering, true);
  f.render(); await flush();
  assert.equal(f.render().autosave.failed, true);
  assert.equal(f.render().locked, false);
  f.close();
});

test('a delayed secure read cannot overwrite manual input after the deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = new Map();
  const seed = open(store, 'owner');
  seed.render(); await flush();
  seed.render().change('fullName', 'Ancien');
  seed.render(); seed.close(); await flush();
  const raw = [...store.values()][0];
  assert.ok(raw);
  let release;
  store.get = () => new Promise(resolve => { release = resolve; });
  const current = open(store, 'owner');
  current.render(); await flush();
  t.mock.timers.tick(3000); await flush();
  assert.equal(current.render().locked, false);
  current.render().change('fullName', 'Nouveau');
  release(raw); await flush();
  assert.equal(current.render().form.fullName, 'Nouveau');
  current.close(); await flush();
});

test('expired and broken drafts are discarded without changing the initial request', async () => {
  const store = new Map();
  const f = open(store, 'owner'); f.render(); await flush();
  f.render().change('documentVehicleType', 'moto');
  f.render(); f.close(); await flush();
  const [[key, raw]] = store;
  for (const value of ['{broken', JSON.stringify({ ...JSON.parse(raw), saved: Date.now() - 8 * 86400000 })]) {
    store.set(key, value);
    const next = open(store, 'owner'); next.render(); await flush();
    assert.equal(next.render().autosave.restored, false);
    assert.equal(next.render().form.documentVehicleType, undefined);
    assert.equal(store.size, 0);
    next.close();
  }
});

function ui(vehicles = [], estimate = () => ({})) {
  const h = hookHarness();
  const load = loader({ react: h.react,
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Press', StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, './ServiceLayout': { s: {} }, './DocumentIllustration': {},
    '@/store/api/vehicleApi': { useGetVehiclesQuery: () => ({ currentData: vehicles }) },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: value => value, displayReadOptions: enabled => ({ skip: !enabled }), useDisplayRefetch: () => () => {} },
    '@/store/api/proServicesApi': { useGetDocumentPricesQuery: () => ({}), useGetDocumentEstimateQuery: estimate },
  });
  return { h, load };
}

test('only one active owned vehicle preselects a tariff, manual choice survives refetch and edits', () => {
  const bike = { id: 'bike', ownerId: 'owner', type: 'motorcycle_2_wheels', brand: 'Test', model: 'Moto', licensePlate: 'TEST' };
  const { h, load } = ui([{ ...bike, ownerId: 'other' }, { ...bike, isActive: false }, bike]);
  const { DocumentGarage } = load('features/pro-services/DocumentGarage.tsx');
  const c = { form: {}, change: (key, value) => { c.form[key] = value; } };
  const render = () => h.render(() => DocumentGarage({ active: true, owner: { id: 'owner' }, controller: c, policy }));
  render();
  assert.deepEqual(c.form, { documentVehicleType: 'moto', plate: 'TEST', vehicleDescription: 'Test Moto' });
  const choices = nodes(render()).filter(n => n.type === 'Press');
  assert.equal(choices.length, 2); choices[1].props.onPress();
  render(); assert.equal(c.form.plate, ''); assert.equal(c.form.documentVehicleType, undefined);
  h.unmount();
  const edit = ui([bike]); c.form = { plate: 'OLD' };
  edit.h.render(() => edit.load('features/pro-services/DocumentGarage.tsx').DocumentGarage({
    active: true, owner: { id: 'owner' }, controller: c, editing: true }));
  assert.deepEqual(c.form, { plate: 'OLD' }); edit.h.unmount();
});

test('filters keep cross-category choices without requesting the contract attachments', () => {
  const { h, load } = ui();
  const { DocumentSelectionStep } = load('features/pro-services/DocumentSelectionStep.tsx');
  const c = { form: { ...form }, fixedDocuments: [], change: (key, value) => { c.form[key] = value; } };
  const render = () => nodes(h.render(() => DocumentSelectionStep({ active: true, offering, controller: c })));
  const buttons = role => render().filter(n => n.props?.accessibilityRole === role);
  buttons('tab')[1].props.onPress(); assert.equal(buttons('checkbox').length, 1);
  buttons('checkbox')[0].props.onPress();
  buttons('tab')[2].props.onPress(); assert.equal(buttons('checkbox')[0].props.accessibilityState.checked, true);
  assert.deepEqual(c.form.documents, ['nouveau-permis', 'carte-rose']);
  buttons('tab')[0].props.onPress();
  assert.equal(buttons('button').some(b => b.props.accessibilityState?.expanded === false), false);
  assert.equal(render().includes('Identité · Photo'), false);
  h.unmount();
});

test('the fixed summary includes fees and the 12 installments, never an incomplete published selection', () => {
  const { load } = ui();
  const { DocumentBasket } = load('features/pro-services/DocumentBasket.tsx');
  const summary = documents => DocumentBasket({ active: true, policy, application: { ...form, documents } });
  assert.equal(summary([]), null);
  assert.equal(summary(['carte-rose', 'x']).props.accessibilityRole, 'alert');
  const price = summary(['carte-rose','nouveau-permis']).props;
  assert.equal(price.total, '134,8 USD');
  assert.equal(price.monthly, '11,23 – 11,24 USD');
});

test('indicative basket waits for the latest selection and hides stale, partial and offline totals', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let enabled = false;
  const response = { currentData: { documents: form.documents, vehicleType: 'moto', missingCodes: [], complete: true,
    months: 12, financedTotal: { minMinor: 12000, maxMinor: 12000 } } };
  const { h, load } = ui([], (_, options) => { enabled = !options.skip; return response; });
  const { DocumentBasket } = load('features/pro-services/DocumentBasket.tsx');
  const render = (documents, active = true) => {
    const child = DocumentBasket({ active, application: { ...form, documents } });
    return h.render(() => child.type(child.props)).props;
  };
  render(form.documents);
  assert.equal(enabled, false);
  t.mock.timers.tick(300);
  assert.equal(render(form.documents).total, '120,00 USD');
  const changed = ['carte-rose'];
  assert.equal(render(changed).total, undefined);
  assert.equal(enabled, false);
  t.mock.timers.tick(300);
  assert.equal(render(changed).total, undefined);
  assert.equal(enabled, true);
  response.currentData.documents = changed;
  response.currentData.complete = false;
  assert.equal(render(changed).monthly, undefined);
  response.currentData.complete = true;
  assert.equal(render(changed).monthly, '10,00 USD');
  response.isError = true;
  assert.equal(render(changed).total, undefined);
  response.isError = false;
  assert.equal(render(changed, false).total, undefined);
  h.unmount();
});
