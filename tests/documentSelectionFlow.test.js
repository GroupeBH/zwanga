const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const options = Array.from({ length: 13 }, (_, i) => ({ code: `doc-${i}`, label: `Document ${i}` }));
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)];

test('one catalogue requires a fresh explicit choice when the vehicle or document list changes', () => {
  const h = hookHarness();
  const { useDocumentReview } = loader({ react: h.react })('features/pro-services/useDocumentReview.ts');
  let active = true, context = 'moto', docs = options;
  const render = () => h.render(() => useDocumentReview(docs, context, active));
  const initial = render();
  assert.equal(initial.reviewed, false);
  assert.equal(initial.confirm(), true);
  assert.equal(render().reviewed, true);
  active = false; assert.equal(render().confirm(), false);
  active = true; context = 'taxi'; assert.equal(render().reviewed, false);
  assert.equal(initial.confirm(), false);
  assert.equal(render().confirm(), true);
  docs = [...options, { code: 'other', label: 'Autre' }]; assert.equal(render().reviewed, false);
  h.unmount();
});

for (const mode of ['create', 'full', 'add_documents', 'renewal']) test(`${mode}: first selection can continue immediately, browsing is optional and never submits`, () => {
  const h = hookHarness(); let calls = 0, active = true, back;
  const c = { autosave: { files: { current: new Map() } }, consent: false, step: mode === 'add_documents' ? 0 : 1, additionsOnly: mode === 'add_documents', locked: false,
    fixedDocuments: mode === 'add_documents' ? ['doc-0'] : [], errors: {},
    form: { documents: mode === 'add_documents' ? ['doc-0'] : [], documentVehicleType: 'moto', phone:'00000000', fullName:'Compte Test' },
    next: () => { c.step++; }, goTo: next => { c.step = next; }, submit: () => { calls++; } };
  let offering = { code: 'documents', availability: 'open', documentOptions: options };
  const { ServiceRequestForm } = loader({ react: h.react,
    'react-native': { Text: 'Text', View: 'View', StyleSheet: { create: s => s }, Keyboard: { dismiss() {} },
      BackHandler: { addEventListener: (_event, fn) => { back = fn; return { remove() { back = undefined; } }; } } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-router': { router: {} },
    './ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Action', s: {} },
    './useProServiceForm': { useProServiceForm: () => c }, './ServiceFormFields': {},
    './DocumentIdentityStep': { DocumentIdentityStep: 'Identity' }, './DocumentBasket': { DocumentBasket: 'Basket' }, './DocumentVehicleStep': {}, './ServiceFormReview': {}, './DocumentSupportLink': {},
    './DocumentSelectionStep': { DocumentSelectionStep: 'Documents' },
  })('features/pro-services/ServiceRequestForm.tsx');
  const render = () => h.render(() => ServiceRequestForm({ offering, initial: {}, active,
    ...(mode === 'create' ? {} : { existing: { id: 'same-case', editMode: mode, application: c.form } }) }));
  const action = tree => nodes(tree.props.footer).find(n => n.type === 'Action');
  const selection = tree => nodes(tree).find(n => n.type === 'Documents');
  let tree = render();
  assert.equal(action(tree).props.disabled, true);
  action(tree).props.onPress();
  assert.equal(calls, 0);
  assert.equal(selection(tree).props.offering.documentOptions.length, 13);
  c.form.documents.push('doc-1');
  tree = render();
  assert.equal(action(tree).props.title, 'Continuer avec ma sélection (1)');
  assert.deepEqual(nodes(tree.props.footer).find(n => n.type === 'Basket').props.application.documents, ['doc-1']);
  assert.equal(typeof back, mode === 'add_documents' ? 'undefined' : 'function');
  c.locked = true; tree = render(); assert.equal(action(tree).props.disabled, true); action(tree).props.onPress(); assert.equal(calls, 0);
  c.locked = false; action(render()).props.onPress(); assert.equal(c.step, mode === 'add_documents' ? 1 : 2);
  assert.equal(action(render()).props.disabled, true);
  nodes(render()).find(n => n.type === 'Identity').props.onChange({ source: 'kyc' });
  assert.equal(action(render()).props.disabled, true);
  c.consent = true;
  action(render()).props.onPress(); assert.equal(calls, 1);
  offering = { ...offering, documentOptions: [...options, { code: 'new', label: 'Nouveau' }] };
  tree = render(); assert.equal(action(tree).props.title, 'Vérifier les documents disponibles');
  action(tree).props.onPress(); assert.equal(calls, 1); assert.equal(c.step, mode === 'add_documents' ? 0 : 1);
  c.step = mode === 'add_documents' ? 1 : 2; c.uncertain = true; c.locked = true;
  tree = render(); assert.equal(action(tree).props.title, 'Vérifier mon envoi');
  action(tree).props.onPress(); assert.equal(calls, 2, 'an uncertain existing submission retains its safe retry');
  active = false; tree = render(); action(tree).props.onPress(); assert.equal(calls, 2); h.unmount();
});
