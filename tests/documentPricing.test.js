const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)];
const text = tree => nodes(tree).filter(n => typeof n === 'string').join(' ');
const native = { Text: 'Text', View: 'View', TouchableOpacity: 'Button', StyleSheet: { create: s => s } };
const estimate = { version: 1, documents: ['a'], complete: true, missingCodes: [],
  knownDocuments: { minMinor: 3850, maxMinor: 9900 }, financedTotal: { minMinor: 5413, maxMinor: 13919 } };

function fixture(component) {
  const hooks = hookHarness(), reads = [], retries = [];
  let state = {}, online = true;
  const load = loader({ react: hooks.react, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    './ServiceLayout': { ServiceButton: 'Action', s: {} }, './DocumentIllustration': { DocumentIllustration: 'Illustration' },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: a => a && online,
      displayReadOptions: enabled => ({ skip: !enabled }), useDisplayRefetch: enabled => () => { if (enabled) retries.push(true); } },
    '@/store/api/proServicesApi': { useGetDocumentEstimateQuery: (arg, options) => { reads.push({ arg, options }); return state; },
      useGetDocumentPricesQuery: (arg, options) => { reads.push({ arg, options }); return state; } },
  });
  const Render = load(`features/pro-services/${component}.tsx`)[component];
  return { render: props => hooks.render(() => Render(props)), state: value => { state = value; }, online: value => { online = value; },
    reads, retries, load, close: hooks.unmount };
}

test('price ranges distinguish equal, varying and missing amounts; additions exclude existing documents', () => {
  const f = fixture('DocumentEstimateReview');
  const { documentPriceLabel, documentsToEstimate } = f.load('features/pro-services/documentPricing.ts');
  assert.equal(documentPriceLabel(null), 'À confirmer');
  for (const price of [{}, { minMinor: -1, maxMinor: 5 }, { minMinor: 5, maxMinor: 1 }, { minMinor: NaN, maxMinor: 10 }]) {
    assert.equal(documentPriceLabel(price), 'À confirmer');
  }
  assert.equal(documentPriceLabel({ minMinor: 0, maxMinor: 0 }), '0,00 USD');
  assert.equal(documentPriceLabel({ minMinor: 3850, maxMinor: 9900 }), '38,50 – 99,00 USD');
  assert.deepEqual(documentsToEstimate(['b', 'a', 'b'], ['a'], true), ['b']);
  assert.deepEqual(documentsToEstimate(['b', 'a', 'b'], ['a'], false), ['a', 'b']); f.close();
});

test('review reveals every selected document and its price in one list, even when tariffs are unavailable', () => {
  const f = fixture('DocumentEstimateReview');
  const options = Array.from({ length: 13 }, (_, i) => ({ code: `document-${i}`, label: `Pièce ${i}` }));
  const props = { active: true, documents: options.map(line => line.code), options, fixedDocuments: [], additionsOnly: false };
  let tree = f.render(props);
  assert.doesNotMatch(text(tree), /Pièce 12/);
  nodes(tree).find(n => n.props?.accessibilityState?.expanded === false).props.onPress();
  tree = f.render(props); for (const doc of options) assert.ok(text(tree).includes(doc.label));
  assert.match(text(tree), /À confirmer/);
  f.state({ currentData: { ...estimate, documents: [...props.documents].sort(), items: options.map(doc => ({ ...doc, price: { minMinor: 1000, maxMinor: 1000 } })) } });
  tree = f.render(props); assert.equal((text(tree).match(/10,00 USD/g) ?? []).length, 13);
  nodes(tree).find(n => n.props?.accessibilityState?.expanded === true).props.onPress();
  assert.doesNotMatch(text(f.render(props)), /Pièce 12/); f.close();
});

test('selection lists each document price without showing a pack or total, including legacy drafts', () => {
  const f = fixture('DocumentSelectionStep');
  f.state({ currentData: { items: [{ code: 'a', price: estimate.knownDocuments }, { code: 'b', price: null }] } });
  const props = { active: true, offering: { documentOptions: [{ code: 'a', label: 'Permis' }, { code: 'b', label: 'Autre document' }] },
    controller: { form: { documents: [], documentPackEstimate: { name: 'Moto' } }, fixedDocuments: [] } };
  let output = text(f.render(props));
  assert.match(output, /38,50 – 99,00 USD/); assert.match(output, /À confirmer/); assert.doesNotMatch(output, /Moto|Total|5413/);
  f.state({ isError: true, currentData: { items: [{ code: 'a', price: estimate.knownDocuments }] } });
  output = text(f.render(props)); assert.doesNotMatch(output, /38,50/); assert.match(output, /Tarifs indisponibles/);
  f.online(false); f.render(props); assert.equal(f.reads.at(-1).options.skip, true); f.close();
});

test('final estimate only shows the current selection, never previous argument data or stale/error/offline prices', () => {
  const f = fixture('DocumentEstimateReview');
  const props = { active: true, documents: ['a'], fixedDocuments: [], additionsOnly: false };
  f.state({ currentData: estimate });
  assert.match(text(f.render(props)), /38,50 – 99,00 USD/);
  assert.match(text(f.render(props)), /54,13 – 139,19 USD/);
  assert.doesNotMatch(text(f.render({ ...props, documents: ['b'] })), /38,50|54,13/);
  for (const patch of [{ data: estimate }, { currentData: {} }, { isFetching: true, currentData: estimate }, { isError: true, currentData: estimate }]) {
    f.state(patch); assert.doesNotMatch(text(f.render(props)), /38,50|54,13/);
  }
  f.state({ currentData: estimate }); f.online(false);
  assert.doesNotMatch(text(f.render(props)), /38,50/); assert.equal(f.reads.at(-1).options.skip, true);
  f.online(true); f.render({ ...props, active: false }); assert.equal(f.reads.at(-1).options.skip, true); f.close();
});

test('missing prices yield a partial subtotal or a pending quote, never a misleading complete total', () => {
  const f = fixture('DocumentEstimateReview');
  const props = { active: true, documents: ['a', 'b'], fixedDocuments: [], additionsOnly: false };
  f.state({ currentData: { ...estimate, documents: ['a', 'b'], complete: false, missingCodes: ['b'], financedTotal: null } });
  let output = text(f.render(props)); assert.match(output, /Sous-total connu/); assert.match(output, /total à confirmer/);
  assert.doesNotMatch(output, /À crédit/);
  f.state({ currentData: { ...estimate, documents: ['a', 'b'], complete: false, missingCodes: ['a', 'b'], knownDocuments: null, financedTotal: null } });
  output = text(f.render(props)); assert.match(output, /À confirmer/); assert.doesNotMatch(output, /0,00/); f.close();
});

test('the optional requirements show a shared piece once and follow the vehicle and new selections only', () => {
  const f = fixture('DocumentSelectionStep');
  const controller = {form:{documents:['old','a','b'],documentVehicleType:'moto'},fixedDocuments:['old'], additionsOnly:true};
  const prices = [
    {vehicle:'moto',code:'old',pieces:['Ancienne pièce']},
    {vehicle:'moto',code:'a',pieces:['Identité']},
    {vehicle:'moto',code:'b',pieces:['Identité','Photo']},
    {vehicle:'taxi',code:'a',pieces:['Autre pièce']},
  ];
  const props = {active:true,controller,forSignature:true,offering:{documentOptions:[],intake:{prices}}};
  const tree = f.render(props);
  assert.doesNotMatch(text(tree),/Identité|Photo/);
  nodes(tree).find(n=>n.props?.accessibilityState?.expanded===false).props.onPress();
  const list = text(f.render(props));
  assert.equal((list.match(/Identité/g) ?? []).length,1);
  assert.match(list,/Photo/);
  assert.doesNotMatch(list,/Ancienne pièce|Autre pièce/);
  controller.form.documentVehicleType='taxi';
  assert.match(text(f.render(props)),/Autre pièce/);
  assert.doesNotMatch(text(f.render(props)),/Identité|Photo/);
  f.close();
});

test('selection passes the current vehicle and hides previous vehicle or legacy aggregate tariffs', () => {
  const f = fixture('DocumentSelectionStep');
  const props = { active: true, offering: { documentOptions: [{ code: 'a', label: 'Permis' }] },
    controller: { form: { documents: [], documentVehicleType: 'moto' }, fixedDocuments: [] } };
  const prices = { vehicleType: 'moto', items: [{ code: 'a', price: { minMinor: 3850, maxMinor: 3850 } }] };
  f.state({ currentData: prices }); assert.match(text(f.render(props)), /38,50 USD/);
  assert.equal(f.reads.at(-1).arg, 'moto');
  props.controller.form.documentVehicleType = 'taxi';
  assert.doesNotMatch(text(f.render(props)), /38,50/); assert.equal(f.reads.at(-1).arg, 'taxi');
  f.state({ currentData: { ...prices, vehicleType: undefined } }); assert.doesNotMatch(text(f.render(props)), /38,50/);
  f.state({ currentData: { ...prices, vehicleType: 'taxi' } }); assert.match(text(f.render(props)), /38,50/); f.close();
});

test('final estimate cache includes the vehicle even when selected document codes stay the same', () => {
  const f = fixture('DocumentEstimateReview');
  const props = { active: true, documents: ['a'], fixedDocuments: [], additionsOnly: false, vehicleType: 'moto' };
  f.state({ currentData: { ...estimate, vehicleType: 'moto' } });
  assert.match(text(f.render(props)), /54,13/);
  assert.doesNotMatch(text(f.render({ ...props, vehicleType: 'taxi' })), /54,13/);
  assert.deepEqual(f.reads.at(-1).arg, { documents: ['a'], vehicleType: 'taxi' });
  f.state({ currentData: estimate }); assert.doesNotMatch(text(f.render(props)), /54,13/); f.close();
});

test('vehicle label is shared by review and tracking and supports legacy pack-only dossiers', () => {
  const { applicationVehicleType, documentVehicleLabel } = loader()('features/pro-services/documentVehicleTypes.ts');
  assert.equal(applicationVehicleType({ documentPack: { code: 'private-car' } }), 'private-car');
  assert.equal(documentVehicleLabel('private-car'), 'Voiture privée');
  assert.equal(applicationVehicleType({ documentVehicleType: 'taxi', documentPack: { code: 'moto' } }), 'taxi');
  assert.equal(applicationVehicleType({}), undefined);
});

test('existing dossier estimation excludes its immutable documents and skips empty additions', () => {
  const f = fixture('DocumentEstimateReview');
  const props = { active: true, documents: ['a', 'b'], fixedDocuments: ['a'], additionsOnly: true };
  f.render(props); assert.deepEqual(f.reads.at(-1).arg, { documents: ['b'] });
  assert.equal(f.render({ ...props, documents: ['a'] }), null); assert.equal(f.reads.at(-1).options.skip, true); f.close();
});

test('estimate APIs send only document codes and vehicle type without application or payment mutations', () => {
  let endpoints;
  loader({ './baseApi': { baseApi: { injectEndpoints: definition => {
    endpoints = definition.endpoints({ query: value => value, mutation: value => value }); return {};
  } } } })('store/api/proServicesApi.ts');
  assert.deepEqual(endpoints.getDocumentPrices.query(), { url: '/pro-services/document-prices', params: undefined });
  assert.deepEqual(endpoints.getDocumentPrices.query('taxi'), { url: '/pro-services/document-prices', params: { vehicleType: 'taxi' } });
  assert.deepEqual(endpoints.getDocumentEstimate.query({ documents: ['a'], vehicleType: 'moto' }), {
    url: '/pro-services/document-estimate', method: 'POST', body: { documents: ['a'], vehicleType: 'moto' }, timeout: 15000,
  });
});

test('published price changes can refresh the global estimate without resubmitting the request', () => {
  const f = fixture('DocumentEstimateReview');
  const props = { active: true, documents: ['a'], fixedDocuments: [], additionsOnly: false, vehicleType: 'moto' };
  f.state({ currentData: { ...estimate, vehicleType: 'moto' } });
  let tree = f.render(props);
  assert.match(text(tree), /Coût global estimé/);
  nodes(tree).find(n => n.props?.accessibilityLabel === 'Actualiser l’estimation').props.onPress();
  assert.equal(f.retries.length, 1);
  f.state({ isFetching: true, currentData: { ...estimate, vehicleType: 'moto' } });
  const pending = f.render(props);
  assert.doesNotMatch(text(pending), /38,50|54,13/);
  nodes(pending).find(n => n.props?.accessibilityLabel === 'Actualiser l’estimation').props.onPress();
  assert.equal(f.retries.length, 1);
  f.state({ currentData: { ...estimate, version: 2, vehicleType: 'moto', knownDocuments: { minMinor: 6000, maxMinor: 6000 },
    financedTotal: { minMinor: 8436, maxMinor: 8436 } } });
  tree = f.render(props);
  assert.match(text(tree), /60,00 USD/); assert.match(text(tree), /84,36 USD/);
  assert.doesNotMatch(text(tree), /38,50|54,13/);
  f.online(false); tree = f.render(props);
  const refresh = nodes(tree).find(n => n.props?.accessibilityLabel === 'Actualiser l’estimation');
  assert.equal(refresh.props.disabled, true); refresh.props.onPress(); assert.equal(f.retries.length, 1); f.close();
});

test('the personal draft displays all price lines, the monthly estimate and suggested pieces without transmitting profile fields', () => {
  const f = fixture('DocumentEstimateReview');
  const documents = ['assurance-auto','controle-technique','nouveau-permis'];
  const application = {fullName:'Compte Test',phone:'000000000',documentVehicleType:'moto',documents};
  const profile = {identityType:'Test',identityNumber:'TEST-1234',chassis:'DEMO-5678',
    vehicle:'Moto fictive',plate:'EXEMPLE',language:'lingala',usage:'privé'};
  const props = {active:true,documents,fixedDocuments:[],additionsOnly:false,vehicleType:'moto',application,profile};
  f.state({currentData:{...estimate,vehicleType:'moto',months:12,documents,
    items:documents.map((code,i)=>({code,price:{minMinor:(i+1)*1000,maxMinor:(i+1)*1000}}))}});
  const draft = hookHarness();
  const tree = () => {const wrapper=f.render(props);return draft.render(() => wrapper.type(wrapper.props));};
  const render = () => text(tree());
  const summary = render();
  assert.match(summary, /Estimation hors frais/);
  assert.match(summary, /Projet de contrat/);
  assert.doesNotMatch(summary, /30,00 USD|Mensualité indicative|Remboursement|Confirmation du contrat/);
  const expand = () => nodes(tree()).find(n=>n.props?.accessibilityState?.expanded === false);
  expand().props.onPress();
  assert.match(render(), /Voir mes 3 documents et prix/);
  assert.match(render(), /Confirmation du contrat/);
  assert.doesNotMatch(render(), /30,00 USD/);
  expand().props.onPress();
  const content = render();
  for (const value of ['Masquer le projet de contrat','Compte Test','Moto fictive','lingala','10,00 USD','20,00 USD','30,00 USD',
    'Mensualité indicative','Photo d’identité','Carte rose','Remboursement','Confirmation du contrat'])
    assert.ok(content.includes(value),value);
  assert.doesNotMatch(content,/TEST-1234|DEMO-5678/);
  assert.deepEqual(f.reads.at(-1).arg,{documents,vehicleType:'moto'});
  f.state({isError:true});
  const unavailable = render();
  assert.match(unavailable,/Estimation indisponible/);
  assert.match(unavailable,/Masquer le projet de contrat/);
  assert.doesNotMatch(unavailable,/Mensualité indicative|30,00 USD/);
  draft.unmount();
  f.close();
});
