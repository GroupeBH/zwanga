const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const options = Array.from({ length: 13 }, (_, i) => ({ code: `doc-${i}`, label: `Document ${i}` }));
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)];

test('document paging cannot jump pages, double advance, or retain a reviewed state after a catalogue/vehicle change', () => {
  const h = hookHarness();
  const { useDocumentPages } = loader({ react: h.react })('features/pro-services/useDocumentPages.ts');
  let active = true, context = 'moto', docs = options;
  const render = () => h.render(() => useDocumentPages(docs, context, active));
  let p = render(); assert.equal(p.reviewed, false); p.change(3); assert.equal(render().page, 0);
  p = render(); p.change(1); p.change(1); assert.equal(render().page, 1);
  p.change(2); assert.equal(render().page, 1, 'a stale first-page callback cannot skip another page');
  render().change(2); render().change(3); assert.equal(render().reviewed, true);
  render().change(2); assert.equal(render().reviewed, true);
  active = false; render().change(3); assert.equal(render().page, 2);
  active = true; context = 'taxi'; assert.equal(render().page, 0); assert.equal(render().reviewed, false);
  docs = [...options, { code: 'other', label: 'Autre' }]; assert.equal(render().page, 0);
  docs = options.slice(0, 1); assert.equal(render().reviewed, true); h.unmount();
});

for (const mode of ['create', 'full', 'add_documents', 'renewal']) test(`${mode}: sticky continue visits every page before leaving selection; no implicit submission`, () => {
  const h = hookHarness(); let calls = 0, active = true, back;
  const c = { step: mode === 'add_documents' ? 0 : 1, additionsOnly: mode === 'add_documents', locked: false,
    fixedDocuments: mode === 'add_documents' ? ['doc-0'] : [], errors: {},
    form: { documents: ['doc-0'], documentVehicleType: 'moto' },
    next: () => { c.step++; }, goTo: next => { c.step = next; }, submit: () => { calls++; } };
  let offering = { code: 'documents', availability: 'open', documentOptions: options };
  const { ServiceRequestForm } = loader({ react: h.react,
    'react-native': { Text: 'Text', View: 'View', StyleSheet: { create: s => s }, Keyboard: { dismiss() {} },
      BackHandler: { addEventListener: (_event, fn) => { back = fn; return { remove() { back = undefined; } }; } } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-router': { router: {} },
    './ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Action', s: {} },
    './useProServiceForm': { useProServiceForm: () => c }, './ServiceFormFields': {},
    './DocumentVehicleStep': {}, './ServiceFormReview': {}, './DocumentSupportLink': {},
    './DocumentSelectionStep': { DocumentSelectionStep: 'Documents' },
  })('features/pro-services/ServiceRequestForm.tsx');
  const render = () => h.render(() => ServiceRequestForm({ offering, initial: {}, active,
    ...(mode === 'create' ? {} : { existing: { id: 'same-case', editMode: mode, application: c.form } }) }));
  const action = tree => nodes(tree.props.footer).find(n => n.type === 'Action');
  const selection = tree => nodes(tree).find(n => n.type === 'Documents');
  for (let i = 0; i < 3; i++) {
    const tree = render(); assert.equal(selection(tree).props.navigation.page, i);
    assert.equal(action(tree).props.title, 'Voir les documents suivants');
    action(tree).props.onPress(); action(tree).props.onPress(); assert.equal(calls, 0);
  }
  let tree = render(); assert.equal(selection(tree).props.navigation.page, 3);
  back(); assert.equal(selection(render()).props.navigation.page, 2);
  action(render()).props.onPress(); tree = render(); assert.match(action(tree).props.title, /Continuer avec ma sélection/);
  c.locked = true; tree = render(); assert.equal(action(tree).props.disabled, true); action(tree).props.onPress(); assert.equal(calls, 0);
  c.locked = false; action(render()).props.onPress(); assert.equal(c.step, mode === 'add_documents' ? 1 : 2);
  c.step = mode === 'add_documents' ? 1 : 4;
  action(render()).props.onPress(); assert.equal(calls, 1);
  offering = { ...offering, documentOptions: [...options, { code: 'new', label: 'Nouveau' }] };
  tree = render(); assert.equal(action(tree).props.title, 'Vérifier les documents disponibles');
  action(tree).props.onPress(); assert.equal(calls, 1); assert.equal(c.step, mode === 'add_documents' ? 0 : 1);
  c.step = mode === 'add_documents' ? 1 : 4; c.uncertain = true; c.locked = true;
  tree = render(); assert.equal(action(tree).props.title, 'Vérifier mon envoi');
  action(tree).props.onPress(); assert.equal(calls, 2, 'an uncertain existing submission retains its safe retry');
  active = false; tree = render(); action(tree).props.onPress(); assert.equal(calls, 2); h.unmount();
});
