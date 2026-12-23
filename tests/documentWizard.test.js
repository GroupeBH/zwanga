const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)];
const native = { Text: 'Text', View: 'View', TextInput: 'Input', TouchableOpacity: 'Button', StyleSheet: { create: s => s } };
const options = Array.from({ length: 13 }, (_, i) => ({ code: `doc-${i}`, label: `Document ${i + 1}` }));
const offering = { code: 'documents', name: 'Documents', availability: 'open', documentOptions: options };
const initial = { fullName: 'Compte de test', phone: '0000000000' };

test('vehicle selection offers four accessible choices without pack prices and guards inactive/locked presses', () => {
  const { DocumentVehicleStep } = loader({ 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    './ServiceLayout': { s: {} }, './ServiceForm.styles': { f: {} },
  })('features/pro-services/DocumentVehicleStep.tsx');
  const c = { form: {}, change: (key, value) => { c.form[key] = value; } };
  const render = active => nodes(DocumentVehicleStep({ controller: c, active }));
  const choices = render(true).filter(n => n.props?.accessibilityRole === 'radio');
  assert.deepEqual(choices.map(n => n.props.accessibilityLabel), ['Moto', 'Voiture privée', 'Taxi', 'Minibus']);
  assert.doesNotMatch(render(true).filter(n => typeof n === 'string').join(' '), /USD|FC|pack|\d/);
  choices[2].props.onPress(); assert.equal(c.form.documentVehicleType, 'taxi');
  assert.equal(render(true).filter(n => n.props?.accessibilityState?.checked).length, 1);
  render(false).filter(n => n.props?.accessibilityRole === 'radio')[0].props.onPress();
  c.locked = true; render(true).filter(n => n.props?.accessibilityRole === 'radio')[3].props.onPress();
  assert.equal(c.form.documentVehicleType, 'taxi');
});

function formFixture(existing) {
  const hooks = hookHarness(), calls = [];
  const { useProServiceForm } = loader({ react: hooks.react,
    'expo-crypto': { randomUUID: () => 'test-only' },
    '@/store/api/proServicesApi': {
      useCreateProCaseMutation: () => [body => ({ unwrap: async () => { calls.push(body); return { id: 'saved' }; } }), {}],
      useUpdateDocumentCaseMutation: () => [body => ({ unwrap: async () => { calls.push(body); return { id: 'saved' }; } }), {}],
      useLazyGetCurrentDocumentCaseQuery: () => [() => ({ unwrap: async () => ({ request: null }) }), {}],
    },
  })('features/pro-services/useProServiceForm.ts');
  return { calls, render: () => hooks.render(() => useProServiceForm(offering, initial, existing)), close: hooks.unmount };
}

test('vehicle-first flow reaches review in two transitions, validates contacts inline and requires consent', async () => {
  const f = formFixture();
  assert.deepEqual(f.render().steps.map(s => s.id), ['vehicle', 'documents', 'review']);
  assert.equal(f.render().stepId, 'vehicle');
  f.render().next(); assert.equal(f.render().stepId, 'vehicle'); assert.ok(f.render().errors.documentVehicleType);
  f.render().change('documentVehicleType', 'taxi'); f.render().next();
  f.render().next(); assert.equal(f.render().stepId, 'documents'); assert.ok(f.render().errors.documents);
  f.render().change('documents', ['doc-0', 'doc-12']);
  await f.render().submit(); assert.equal(f.calls.length, 0);
  f.render().next(); assert.equal(f.render().stepId, 'review');
  f.render().change('phone', 'invalid'); f.render().toggleConsent(); await f.render().submit();
  assert.equal(f.render().stepId, 'review'); assert.ok(f.render().errors.phone);
  assert.equal(f.calls.length, 0);
  f.render().change('phone', initial.phone); assert.equal(f.render().consent, false);
  await f.render().submit(); assert.equal(f.calls.length, 0);
  f.render().toggleConsent(); await f.render().submit();
  assert.equal(f.calls.length, 1); assert.deepEqual(f.calls[0].application.documents, ['doc-0', 'doc-12']);
  assert.equal(f.calls[0].application.description, '');
  assert.equal(f.calls[0].application.documentVehicleType, 'taxi'); f.close();
});

test('back, corrections and invalid step indices cannot lose draft information or bypass final validation', async () => {
  const f = formFixture(); f.render().change('documentVehicleType', 'moto'); f.render().next();
  f.render().change('documents', ['doc-4']); f.render().next();
  f.render().change('vehicleDescription', 'Véhicule test'); f.render().change('description', 'Commentaire test');
  f.render().goTo(1); f.render().next();
  assert.equal(f.render().form.vehicleDescription, 'Véhicule test'); assert.equal(f.render().form.description, 'Commentaire test');
  for (const index of [-1, 50, 1.5, NaN]) f.render().goTo(index);
  assert.equal(f.render().stepId, 'review');
  f.render().toggleConsent(); f.render().goTo(1); f.render().next();
  f.render().change('fullName', 'N'); assert.equal(f.render().consent, false);
  await f.render().submit();
  assert.equal(f.calls.length, 0); assert.equal(f.render().stepId, 'review');
  assert.ok(f.render().errors.fullName); f.close();
});

test('adding documents to an engaged dossier skips contact/details and preserves its terms and pack', async () => {
  const application = { ...initial, documents: ['doc-0'], vehicleDescription: 'Véhicule initial', description: 'Note initiale',
    documentPack: { code: 'moto', version: 1 }, documentPackEstimate: { name: 'Moto', totalMinor: 55381 } };
  const f = formFixture({ id: 'existing', updatedAt: '2026-12-11', editMode: 'add_documents', application });
  assert.deepEqual(f.render().steps.map(s => s.id), ['documents', 'review']);
  f.render().choosePack(); f.render().change('description', 'Not allowed');
  f.render().change('documents', ['doc-1']); assert.deepEqual(f.render().form.documents, ['doc-0']);
  f.render().change('documents', ['doc-0', 'doc-12']); f.render().next();
  f.render().toggleConsent(); await f.render().submit();
  assert.equal(f.calls[0].id, 'existing'); assert.equal(f.calls[0].application.description, 'Note initiale');
  assert.deepEqual(f.calls[0].application.documentPack, application.documentPack); f.close();
});

test('manual selection pages cover all documents without losing choices and keep already engaged documents locked', () => {
  const hooks = hookHarness();
  const { DocumentSelectionStep } = loader({ react: hooks.react, 'react-native': native,
    '@expo/vector-icons': { Ionicons: 'Icon' }, './DocumentIllustration': { DocumentIllustration: 'Illustration' },
    './ServiceLayout': { ServiceButton: 'Action', s: {} },
    '@/store/api/proServicesApi': { useGetDocumentPricesQuery: () => ({}) },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: a => a, displayReadOptions: () => ({}), useDisplayRefetch: () => () => {} },
  })('features/pro-services/DocumentSelectionStep.tsx');
  const c = { form: { documents: ['doc-0'] }, fixedDocuments: ['doc-0'], additionsOnly: true, locked: false,
    change: (key, value) => { c.form[key] = value; } };
  let catalogue = offering;
  let pageChanges = 0;
  const render = () => nodes(hooks.render(() => DocumentSelectionStep({ controller: c, offering: catalogue, onPageChange: () => pageChanges++ })));
  const seen = [];
  for (let page = 0; page < 4; page++) {
    const tree = render(), boxes = tree.filter(n => n.props?.accessibilityRole === 'checkbox');
    assert.ok(boxes.length <= 4); seen.push(...boxes.map(n => n.props.accessibilityLabel));
    if (page === 0) { assert.equal(boxes[0].props.disabled, true); boxes[1].props.onPress(); }
    if (page === 3) boxes[0].props.onPress();
    const next = tree.find(n => n.props?.title === 'Suivants');
    if (page < 3) next.props.onPress(); else assert.equal(next.props.disabled, true);
  }
  assert.deepEqual(seen, options.map(o => o.label)); assert.deepEqual(c.form.documents, ['doc-0', 'doc-1', 'doc-12']);
  assert.equal(pageChanges, 3);
  render().find(n => n.props?.title === 'Précédents').props.onPress();
  c.locked = true;
  assert.ok(render().filter(n => n.props?.accessibilityRole === 'checkbox' || n.type === 'Action').every(n => n.props.disabled));
  render().find(n => n.props?.title === 'Suivants').props.onPress();
  assert.equal(pageChanges, 4, 'locked pagination must not change the page or scroll');
  catalogue = { ...offering, documentOptions: options.slice(0, 3) };
  assert.equal(render().filter(n => n.props?.accessibilityRole === 'checkbox').length, 3);
  hooks.unmount();
});

test('review keeps details and contact editing inline while selection edits reopen the catalogue', () => {
  const hooks = hookHarness(), destinations = [];
  const { ServiceFormReview } = loader({ react: hooks.react, 'react-native': native,
    '@expo/vector-icons': { Ionicons: 'Icon' }, './ServiceLayout': { s: {} },
    './DocumentEstimateReview': { DocumentEstimateReview: 'Estimate' },
    './ServiceFormFields': { ServiceContactStep: 'Contact', DocumentDetailsFields: 'Details' },
  })('features/pro-services/ServiceFormReview.tsx');
  const c = { form: { ...initial, documents: options.map(o => o.code), description: 'Commentaire test' },
    errors: {}, goTo: s => destinations.push(s), toggleConsent() {} };
  const render = () => nodes(hooks.render(() => ServiceFormReview({ controller: c, offering })));
  assert.equal(render().filter(n => typeof n === 'string' && /^Document \d+$/.test(n)).length, 0);
  const pricedList = render().find(n => n.type === 'Estimate');
  assert.deepEqual(pricedList.props.documents, options.map(o => o.code));
  assert.deepEqual(pricedList.props.options, options);
  assert.ok(!render().some(n => n.type === 'Contact' || n.type === 'Details'));
  render().find(n => n.props?.accessibilityLabel === 'Modifier mes coordonnées').props.onPress();
  assert.equal(render().find(n => n.type === 'Contact').props.controller, c);
  render().find(n => n.props?.accessibilityState?.expanded === false).props.onPress();
  assert.equal(render().find(n => n.type === 'Details').props.controller.form.description, 'Commentaire test');
  render().find(n => n.props?.accessibilityLabel === 'Modifier mon besoin').props.onPress();
  assert.deepEqual(destinations, [1]); hooks.unmount();
});

test('an invalid saved phone automatically opens the editor with the validation message', () => {
  const h = hookHarness();
  const { ServiceFormReview } = loader({ react: h.react, 'react-native': native,
    '@expo/vector-icons': { Ionicons: 'Icon' }, './ServiceLayout': { s: {} },
    './DocumentEstimateReview': { DocumentEstimateReview: 'Estimate' },
    './ServiceFormFields': { ServiceContactStep: 'Contact', DocumentDetailsFields: 'Details' },
  })('features/pro-services/ServiceFormReview.tsx');
  const controller = { form: { ...initial, documents: ['doc-0'], phone: '' }, errors: {} };
  const contactErrors = { phone: 'Numéro invalide' };
  const tree = nodes(h.render(() => ServiceFormReview({ offering, controller, contactErrors })));
  assert.equal(tree.find(n => n.type === 'Contact').props.inlineErrors, contactErrors);
  assert.ok(!tree.some(n => n.type === 'Details'));
  h.unmount();
});
