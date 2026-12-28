const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/loadTypeScript.cjs');
test('service amounts convert minor units and do not round away repayments', () => {
  const { proAmount, proError, statusNames } = loader()('features/pro-services/model.ts');
  assert.match(proAmount(150125, 'CDF'), /1.501,25 CDF/);
  assert.equal(proError({ data: { message: 'Contrat absent' } }), 'Contrat absent');
  assert.equal(proError({ data: { message: ['A', 'B'] } }), 'A\nB');
  assert.equal(statusNames.quoted, 'Devis proposé');
});
test('services API uses the authenticated RTK transport and isolated cache tags', () => {
  let endpoints;
  loader({ './baseApi': { baseApi: { injectEndpoints: config => { endpoints = config.endpoints({ query: value => value, mutation: value => value }); return {}; } } } })('store/api/proServicesApi.ts');
  assert.equal(endpoints.createProCase.query({ test: true }).method, 'POST');
  assert.equal(endpoints.createProCase.query({ test: true }).timeout, 15000);
  assert.equal(endpoints.acceptProQuote.query({ id: 'case', quoteVersion: 2, consent: true }).url, '/pro-services/mine/case/accept');
  assert.deepEqual(endpoints.acceptProQuote.invalidatesTags, [{ type: 'ProServices', id: 'DOCUMENTS' }]);
  assert.match(endpoints.getProCase.query('case/a'), /case%2Fa/);
  const current = endpoints.getCurrentDocumentCase.query();
  assert.equal(current.url, '/pro-services/mine/current-documents');
  assert.equal(current.validateStatus({status:200}, {request:null}), true);
  assert.equal(current.validateStatus({status:200}, {request:{}}), false);
  assert.equal(current.validateStatus({status:500}, {request:null}), false);
  const catalogue = endpoints.getProOfferings.query();
  assert.equal(catalogue.url, '/pro-services/catalogue');
  assert.equal(catalogue.validateStatus({status:200}, [null]), false);
  assert.equal(catalogue.validateStatus({status:200}, [{code:'documents',documentOptions:[null]}]), false);
  assert.equal(endpoints.getDocumentIdentity.query({}).validateStatus({status:200}, {source:'other'}), false);
  const update = endpoints.updateDocumentCase.query({ id: 'case/a', mutationId: 'edit', expectedUpdatedAt: 'date', application: {} });
  assert.equal(update.method, 'PATCH');
  assert.equal(update.url, '/pro-services/mine/case%2Fa');
  assert.equal(update.body.id, undefined);
  assert.equal(update.body.expectedUpdatedAt, 'date');
  assert.deepEqual(endpoints.updateDocumentCase.invalidatesTags, [{ type: 'ProServices', id: 'DOCUMENTS' }]);
});
test('services screens introduce no global polling, native modals or automatic payment', () => {
  for (const filename of ['features/pro-services/ServicesScreen.tsx', 'app/services/new.tsx', 'app/services/[id].tsx']) {
    const source = fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
    assert.doesNotMatch(source, /setInterval|pollingInterval|<Modal\b|FlexPay|use.*Location/);
    assert.match(source, /useScreenIsActive/);
    assert.ok(source.split('\n').length <= 400);
  }
});
