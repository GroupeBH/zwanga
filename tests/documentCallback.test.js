const test = require('node:test');
const assert = require('node:assert/strict');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { loader } = require('./helpers/loadTypeScript.cjs');
const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : n ? [n, ...nodes(n.props?.children)] : [];
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(query, files = new Map()) {
  const h = hookHarness(), changes = [], discarded = [];
  let picks = 0;
  const { DocumentIdentityStep } = loader({
    react: h.react, 'react-native': { View:'View', Text:'Text', Image:'Image', ActivityIndicator:'Spin', StyleSheet:{create:s=>s} },
    '@expo/vector-icons': { Ionicons:'Icon' }, './ServiceLayout':{ ServiceButton:'Button',s:{} },
    '@/store/api/proServicesApi': { useGetDocumentIdentityQuery: arg => {
      assert.deepEqual(arg,{account:'owner',caseId:'case'});
      return query;
    } },
    'expo-image-picker': { requestCameraPermissionsAsync: async () => ({granted:false}),
      launchImageLibraryAsync: async () => ({canceled:false, assets:[{uri:'local'+ ++picks}]}) },
    './documentPhoto': { prepareDocumentPhoto: async uri => 'copy-'+uri, discardDocumentPhoto: async uri => discarded.push(uri) },
  })('features/pro-services/DocumentIdentityStep.tsx');
  const onChange = state => changes.push(state);
  const render = (active = true) => nodes(h.render(() => DocumentIdentityStep({active,locked:false,
    account:'owner',caseId:'case',files,onChange})));
  const button = title => render().find(n=>n.props?.title === title)?.props;
  return {render,button,changes,discarded,files,close:h.unmount};
}

test('approved identity requires no photo, and a stale status cannot enable submission after failure or blur', () => {
  const query = {currentData:{source:'kyc'},isFetching:true};
  const f = fixture(query);
  f.render(); assert.equal(f.changes.at(-1),undefined);
  query.isFetching=false;
  assert.ok(f.render().includes('Identité vérifiée'));
  assert.equal(f.button('Caméra'),undefined);
  assert.equal(f.button('Galerie'),undefined);
  assert.deepEqual(f.changes.at(-1),{source:'kyc'});
  f.render(false); assert.equal(f.changes.at(-1),undefined);
  f.render(); query.isError=true;
  assert.ok(f.button('Réessayer'));
  assert.equal(f.changes.at(-1),undefined);
  f.close();
});

for (const source of ['upload','existing']) test('one identity photo, camera denial and replacement: '+source, async () => {
  const f = fixture({currentData:{source}});
  f.render();
  assert.deepEqual(f.changes.at(-1),source==='existing'?{source}:undefined);
  f.button('Caméra').onPress(); await flush();
  assert.ok(f.render().includes('Autorisez la caméra ou ouvrez la galerie.'));
  const add = f.button('Galerie');
  add.onPress(); add.onPress();
  f.render(); assert.equal(f.changes.at(-1),undefined);
  await flush();
  assert.equal(f.render().filter(n=>n.type==='Image').length,1);
  assert.deepEqual(f.changes.at(-1),{source:'upload',uri:'copy-local1'});
  f.button('Galerie').onPress();
  assert.equal(f.render().filter(n => n.type === 'Image').length, 0);
  await flush();
  f.render(); assert.equal(f.files.size,1);
  assert.deepEqual(f.discarded,['copy-local1']);
  f.close();
  assert.equal(f.changes.at(-1),undefined);
});

test('callback submission contains only the selected identity, consent and revision, without client KYC identifiers', () => {
  const passthrough = x => x;
  const { proServicesApi } = loader({ './baseApi': {baseApi: {injectEndpoints: ({endpoints}) =>
    endpoints({query:passthrough,mutation:passthrough})}} })('store/api/proServicesApi.ts');
  const application = { documents:['carte-rose'] };
  const create = proServicesApi.createProCase.query({serviceCode:'documents', application,contactConsent:true,
    submissionKey:'one',identity:{source:'kyc',kycId:'never-forward'}});
  assert.equal(create.url,'/pro-services/mine/document-callback');
  assert.equal(create.body.has('identity'),false);
  assert.deepEqual(JSON.parse(create.body.get('data')), {application,contactConsent:true,submissionKey:'one',source:'kyc'});
  const edit = proServicesApi.updateDocumentCase.query({id:'case',expectedUpdatedAt:'v1',application,contactConsent:true,
    mutationId:'two',identity:{source:'upload',uri:'photo'}});
  assert.equal(edit.url,create.url);
  assert.deepEqual(JSON.parse(edit.body.get('data')), {application,contactConsent:true,submissionKey:'two',source:'upload',
    revision:{id:'case',expectedUpdatedAt:'v1'}});
  assert.equal(edit.body.getAll('identity').length,1);
  assert.equal(proServicesApi.createProCase.query({serviceCode:'fleet',application}).url,'/pro-services/applications');
});
