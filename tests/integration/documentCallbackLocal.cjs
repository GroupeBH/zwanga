/* global Blob, FormData */
'use strict';
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

// Run inside the offline document probe. RTK makes the requests against a real
// Nest server. Only the React Native URI-to-part bridge and external storage are simulated.
module.exports = async function callbackJourney({ db, sharp, denied, mobile }) {
  const owner = randomUUID(), other = randomUUID(), kycId = randomUUID();
  await db.query('INSERT INTO users(id) VALUES($1),($2)', [owner, other]);
  await db.query('INSERT INTO kyc_documents(id, "userId", status) VALUES ($1,$2,$3)', [kycId, other, 'approved']);
  const user = mobile(owner), verified = mobile(other);
  const application = {
    fullName: 'Synthetic callback', phone: '+0000000000', vehicleDescription: '', plate: '',
    documents: ['carte-rose'], documentVehicleType: 'moto', description: '',
  };
  const make = identity => ({ serviceCode: 'documents', identity, application, submissionKey: randomUUID(), contactConsent: true });
  const identity = async (call, caseId) => call('getDocumentIdentity', { caseId });
  const current = () => user('getCurrentDocumentCase');
  const catalogue = await user('getProOfferings');
  assert.ok(catalogue.find(item => item.code === 'documents')?.documentOptions.some(item => item.code === 'carte-rose'));
  assert.equal((await current()).request, null);
  assert.deepEqual(await identity(user), { source: 'upload' });
  assert.deepEqual(await identity(verified), { source: 'kyc' });
  await denied(user('createProCase', make({ source: 'kyc' })), 400);
  const uri = 'file:///test/identity.jpg';
  const image = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'green' } }).jpeg().toBuffer();
  const WebForm = FormData;
  globalThis.FormData = class extends WebForm {
    append(key, value, ...args) {
      if (key !== 'identity') return super.append(key, value, ...args);
      assert.deepEqual(value, { uri, type: 'image/jpeg', name: 'identity.jpg' });
      return super.append(key, new Blob([image], { type: value.type }), value.name);
    }
  };
  try {
    const payload = make({ source: 'upload', uri });
    const { id } = await user('createProCase', payload);
    assert.ok(id);
    assert.equal((await user('createProCase', payload)).id, id);
    assert.equal((await current()).request.id, id);
    await denied(user('createProCase', make(payload.identity)), 409);
    await denied(verified('getProCase', id), 403, 404);
    const detail = await user('getProCase', id);
    assert.equal(detail.callback, true);
    assert.equal(detail.status, 'submitted');
    assert.equal(detail.quote, null);
    const existing = await identity(user, id);
    assert.deepEqual(existing, { source: 'existing' });
    const change = { id, mutationId: randomUUID(), contactConsent: true, expectedUpdatedAt: detail.updatedAt,
      identity: existing, application: { ...application, description: 'Correction' } };
    assert.equal((await user('updateDocumentCase', change)).id, id);
    assert.equal((await user('getProCase', id)).application.description, 'Correction');
    await denied(user('updateDocumentCase', { ...change, mutationId: randomUUID() }), 409);
    await user('cancelProCase', id);
    const history = await current();
    assert.equal(history.request, null);
    assert.equal(history.cancelledRequest.id, id);
    const fresh = await user('createProCase', make(payload.identity));
    assert.notEqual(fresh.id, id);
    assert.equal((await current()).request.id, fresh.id);
    console.log('OK document upload, retry, ownership, revision, stale edit, cancellation and new request');
    const fromKyc = await verified('createProCase', make({ source: 'kyc' }));
    const saved = await verified('getProCase', fromKyc.id);
    assert.equal(saved.callback, true);
    assert.equal((await verified('getCurrentDocumentCase')).request.id, fromKyc.id);
    assert.ok(!JSON.stringify(saved).includes(kycId));
    assert.doesNotMatch(JSON.stringify([detail, saved]), /fileKey|fingerprint|kyc\//);
    console.log('OK verified document request without reupload or KYC identifiers in the response');
  } finally {
    globalThis.FormData = WebForm;
  }
};
