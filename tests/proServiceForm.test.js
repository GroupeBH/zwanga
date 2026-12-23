const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const offering = {
  code: 'documents', name: 'Documents', availability: 'open', engagementEnabled: false,
  documentOptions: [{ code: 'permis', label: 'Permis' }, { code: 'assurance', label: 'Assurance' }],
};
const initial = { fullName: 'Compte de test', phone: '0000000000' };
const validForm = { ...initial, documentVehicleType: 'moto', vehicleDescription: '', plate: '', documents: ['permis'], description: '' };
const pack = { code: 'moto', version: 1, totalMinor: 55381, documents: [{ code: 'permis' }, { code: 'permis' }] };

test('vehicle changes retain selections, invalidate reviewed consent and remove obsolete pack prices', async () => {
  const f = setup(); f.render().choosePack(pack); f.advance(); f.render().toggleConsent();
  f.render().goTo(0); f.render().change('documentVehicleType', 'taxi');
  assert.equal(f.render().consent, false); assert.deepEqual(f.render().form.documents, ['permis']);
  assert.equal(f.render().form.documentPack, undefined); assert.equal(f.render().form.documentPackEstimate, undefined);
  f.advance(); f.render().toggleConsent(); await f.render().submit();
  assert.equal(f.calls[0].application.documentVehicleType, 'taxi');
  assert.equal(Object.hasOwn(f.calls[0].application, 'documentPackEstimate'), false); f.unmount();
});

test('review cannot bypass vehicle validation and uncertain retries cannot change the selected tariff', async () => {
  const f = setup(async (_body, n) => { if (n === 1) throw { status: 'TIMEOUT_ERROR' }; return { id: 'case' }; });
  f.render().change('documents', ['permis']); f.render().goTo(2); f.render().toggleConsent(); await f.render().submit();
  assert.equal(f.calls.length, 0); assert.equal(f.render().stepId, 'vehicle');
  assert.ok(f.render().errors.documentVehicleType);
  f.render().change('documentVehicleType', 'invalid'); f.render().next(); assert.equal(f.render().step, 0);
  f.review(); f.render().toggleConsent(); await f.render().submit();
  f.render().change('documentVehicleType', 'minibus'); await f.render().submit();
  assert.equal(f.calls[0], f.calls[1]); assert.equal(f.calls[1].application.documentVehicleType, 'moto'); f.unmount();
});

test('editable legacy packs prefill the vehicle; engaged legacy dossiers preserve the absent field', async () => {
  const { documentVehicleType: _type, ...legacy } = validForm;
  const application = { ...legacy, documentPack: { code: 'moto', version: 1 }, documentPackEstimate: pack };
  const full = setup(undefined, offering, { id: 'legacy', application });
  assert.equal(full.render().form.documentVehicleType, 'moto'); full.unmount();
  const locked = setup(undefined, offering, { id: 'legacy', updatedAt: '2026-12-11', editMode: 'add_documents', application });
  locked.render().change('documentVehicleType', 'taxi');
  assert.equal(Object.hasOwn(locked.render().form, 'documentVehicleType'), false);
  locked.render().change('documents', ['permis', 'assurance']); locked.advance(); locked.render().toggleConsent();
  await locked.render().submit(); assert.equal(Object.hasOwn(locked.updates[0].application, 'documentVehicleType'), false);
  assert.deepEqual(locked.updates[0].application.documentPack, application.documentPack); locked.unmount();
});

test('pack choice is atomic, resets consent, strips prices and keeps the selected version on retry', async () => {
  const f = setup(async (_body, n) => { if (n === 1) throw { status: 'FETCH_ERROR' }; return { id: 'case' }; });
  f.render().choosePack(pack);
  assert.deepEqual(f.render().form.documents, ['permis']);
  f.advance(); f.render().toggleConsent();
  await f.render().submit();
  assert.equal(f.render().uncertain, true);
  f.render().choosePack({ ...pack, version: 2 });
  await f.render().submit();
  assert.deepEqual(f.calls[1], f.calls[0]);
  assert.deepEqual(f.calls[0].application.documentPack, { code: 'moto', version: 1 });
  assert.equal(Object.hasOwn(f.calls[0].application, 'documentPackEstimate'), false);
});

test('customizing documents clears the pack and a stale legacy price returns to documents without trapping the user', async () => {
  const f = setup(async () => { throw { status: 409, data: { code: 'DOCUMENT_PACK_CHANGED', message: 'Actualisez les packs.' } }; });
  f.render().choosePack(pack);
  f.render().change('documents', ['permis', 'assurance']);
  assert.equal(f.render().form.documentPack, undefined);
  assert.equal(f.render().form.documentPackEstimate, undefined);
  f.render().choosePack(pack); f.advance(); f.render().toggleConsent();
  await f.render().submit();
  assert.equal(f.render().step, 0); assert.equal(f.render().locked, false); assert.equal(f.render().hasAttempt, false);
  assert.equal(f.render().form.documentPack, undefined); assert.equal(f.render().consent, false);
  assert.deepEqual(f.render().form.documents, ['permis']);
});

test('an accepted dossier retains its pack snapshot when adding documents and refuses changing packs', () => {
  const f = setup(undefined, offering, { id: 'existing', updatedAt: '2026-12-10', editMode: 'add_documents',
    application: { ...validForm, documentPack: { code: 'moto', version: 1 }, documentPackEstimate: pack } });
  f.render().choosePack({ ...pack, version: 2 });
  f.render().change('documents', ['permis', 'assurance']);
  assert.deepEqual(f.render().form.documentPackEstimate, pack);
  assert.equal(f.render().form.documentPack.version, 1);
});

function setup(respond = async () => ({ id: 'case-test' }), service = offering, existing) {
  const harness = hookHarness();
  const calls = [];
  const updates = [];
  let key = 0;
  let currentOffering = service;
  let active = true;
  let currentCase = async () => ({ request: null });
  const checks = [];
  const { useProServiceForm } = loader({
    react: harness.react,
    'expo-crypto': { randomUUID: () => `submission-${++key}` },
    '@/store/api/proServicesApi': {
      useLazyGetCurrentDocumentCaseQuery: () => [(arg, preferCache) => {
        checks.push({ arg, preferCache }); return { unwrap: () => currentCase() };
      }, {}],
      useCreateProCaseMutation: () => [body => {
        calls.push(body);
        return { unwrap: () => respond(body, calls.length) };
      }, { isLoading: false }],
      useUpdateDocumentCaseMutation: () => [body => {
        updates.push(body);
        return { unwrap: () => respond(body, updates.length) };
      }, { isLoading: false }],
    },
  })('features/pro-services/useProServiceForm.ts');
  const render = () => harness.render(() => useProServiceForm(currentOffering, initial, existing, active));
  const advance = () => {
    for (let i = 0; i < 10 && render().stepId !== 'review'; i++) {
      const step = render().step;
      render().next();
      assert.equal(render().step, step + 1, JSON.stringify(render().errors));
    }
    assert.equal(render().stepId, 'review');
    return render();
  };
  const review = () => {
    if (service.code === 'documents' && existing?.editMode !== 'add_documents') render().change('documentVehicleType', 'moto');
    render().change('documents', ['permis']);
    return advance();
  };
  return { render, review, advance, calls, updates, checks, unmount: harness.unmount,
    setActive: value => { active = value; }, setCurrent: value => { currentCase = value; }, setOffering: value => { currentOffering = value; } };
}

test('signed supplements collect a missing vehicle and require a new document while preserving the initial lines', async () => {
  const intake = { prices: [{code:'assurance',vehicle:'moto'}] };
  const existing = { id:'source', editMode:'add_documents', application:{...validForm,documentVehicleType:undefined} };
  const env = setup(undefined,{...offering,intake},existing);
  assert.equal(env.render().stepId,'vehicle');
  env.render().next();
  assert.ok(env.render().errors.documentVehicleType);
  env.render().change('documentVehicleType','moto');
  env.render().next();
  assert.equal(env.render().stepId,'documents');
  env.render().next();
  assert.match(env.render().errors.documents,/ajouter/);
  env.render().change('documents',['assurance']);
  assert.deepEqual(env.render().form.documents,['permis']);
  env.render().change('documents',['permis','assurance']);
  env.advance();
  env.render().toggleConsent();
  await env.render().submit();
  assert.deepEqual(env.updates,[]);
  assert.deepEqual(env.calls,[]);
  env.unmount();
});

test('a legacy selection without a published tariff is identified before signing the revision', () => {
  const intake = { prices: [{code:'assurance',vehicle:'moto'}] };
  const env = setup(undefined,{...offering,intake},{id:'source',editMode:'full',application:validForm});
  env.render().next();
  env.render().next();
  assert.equal(env.render().stepId,'documents');
  assert.match(env.render().errors.documents,/Permis indisponible/);
  env.render().change('documents',['assurance']);
  env.advance();
  env.unmount();
});

test('editing prefills the same dossier and retries the same mutation after a lost response', async () => {
  const existing = { id: 'existing', updatedAt: '2026-11-09T12:00:00.000Z', application: validForm };
  const env = setup(async (_body, count) => { if (count === 1) throw { status: 'TIMEOUT_ERROR' }; return { id: 'existing' }; }, offering, existing);
  assert.deepEqual(env.render().form.documents, ['permis']);
  env.render().change('documents', ['permis', 'assurance']);
  env.advance(); env.render().toggleConsent();
  await env.render().submit();
  assert.equal(env.render().uncertain, true);
  await env.render().submit();
  assert.equal(env.calls.length, 0);
  assert.deepEqual(env.updates[0], env.updates[1]);
  assert.equal(env.updates[0].id, 'existing');
  assert.equal(env.updates[0].expectedUpdatedAt, existing.updatedAt);
  assert.deepEqual(env.updates[0].application.documents, ['permis', 'assurance']);
  assert.equal(env.render().sent, 'existing');
});

test('a dossier already financed only allows adding documents, not rewriting validated information', async () => {
  const existing = { id: 'existing', updatedAt: '2026-11-09T12:00:00.000Z', application: validForm, editMode: 'add_documents' };
  const env = setup(undefined, offering, existing);
  env.render().change('fullName', 'Must not replace');
  env.render().change('documents', []);
  assert.deepEqual(env.render().form, validForm);
  env.render().next();
  assert.equal(env.render().stepId, 'documents');
  assert.match(env.render().errors.documents, /ajouter/);
  env.render().goTo(1); env.render().toggleConsent();
  await env.render().submit();
  assert.equal(env.updates.length, 0);
  env.render().change('documents', ['permis', 'assurance']);
  env.advance(); env.render().toggleConsent();
  await env.render().submit();
  assert.equal(env.updates.length, 1);
});

test('a renewal keeps the selected document, drops historical prices and follows the returned new dossier', async () => {
  const existing = { id: 'original', status: 'completed', updatedAt: '2026-12-11', editMode: 'renewal',
    application: { ...validForm, documentPack: { code: 'moto', version: 1 }, documentPackEstimate: pack } };
  const f = setup(async () => ({ id: 'renewal' }), offering, existing);
  assert.equal(f.render().continuation, true); assert.equal(f.render().additionsOnly, false);
  assert.deepEqual(f.render().form.documents, ['permis']);
  assert.equal(f.render().form.documentPack, undefined); assert.equal(f.render().form.documentPackEstimate, undefined);
  f.render().change('documentVehicleType', 'taxi'); f.advance(); f.render().toggleConsent(); await f.render().submit();
  assert.equal(f.calls.length, 0); assert.equal(f.updates[0].id, 'original');
  assert.equal(f.updates[0].application.documentVehicleType, 'taxi'); assert.equal(f.render().sent, 'renewal');
  assert.equal(existing.application.documentPack.version, 1); f.unmount();
});

test('a competing supplement directs to the returned draft, not the committed parent', async () => {
  const f = setup(async () => { throw { status: 409, data: { code: 'DOCUMENT_REQUEST_ALREADY_EXISTS', existingCaseId: 'pending-child' } }; },
    offering, { id: 'parent', updatedAt: '2026-12-11', editMode: 'add_documents', application: validForm });
  f.render().change('documents', ['permis', 'assurance']); f.advance(); f.render().toggleConsent(); await f.render().submit();
  assert.equal(f.render().alreadyExists, true); assert.equal(f.render().existingId, 'pending-child');
  await f.render().submit(); assert.equal(f.updates.length, 1); f.unmount();
});

test('a duplicate creation offers the existing dossier and prevents more submissions', async () => {
  const env = setup(async () => { throw { status: 409, data: { code: 'DOCUMENT_REQUEST_ALREADY_EXISTS', message: 'Modifiez votre demande existante.' } }; });
  env.review(); env.render().toggleConsent(); await env.render().submit();
  assert.equal(env.render().alreadyExists, true);
  assert.equal(env.render().locked, true);
  await env.render().submit();
  assert.equal(env.calls.length, 1);
});

test('stale or no-longer-editable dossiers must be refreshed before resubmission', async () => {
  for (const code of ['DOCUMENT_REQUEST_CHANGED', 'DOCUMENT_REQUEST_NOT_EDITABLE']) {
    const env = setup(async () => { throw { status: 409, data: { code } }; }, offering, { id: 'existing', updatedAt: '2026-11-09T12:00:00.000Z', application: validForm });
    env.review(); env.render().toggleConsent(); await env.render().submit();
    assert.equal(env.render().mustReload, true);
    await env.render().submit();
    assert.equal(env.updates.length, 1);
  }
});

test('step validation is specific and accepts no financing by itself', () => {
  const { validateProStep } = loader()('features/pro-services/proServiceFormModel.ts');
  assert.ok(validateProStep({ ...validForm, documents: [] }, offering, 'documents', false).documents);
  assert.deepEqual(validateProStep(validForm, offering, 'documents', false), {});
  assert.ok(validateProStep({ ...validForm, documents: ['removed'] }, offering, 'review', true).documents);
  assert.ok(validateProStep({ ...validForm, fullName: ' A ' }, offering, 'contact', false).fullName);
  assert.ok(validateProStep({ ...validForm, phone: 'letters12345678' }, offering, 'contact', false).phone);
  assert.ok(validateProStep({ ...validForm, phone: '(-------)' }, offering, 'contact', false).phone);
  assert.ok(validateProStep(validForm, offering, 'review', false).consent);
  assert.deepEqual(validateProStep(validForm, offering, 'review', true), {});
});

test('a snapshot trims text without modifying the draft or sharing its document array', () => {
  const { applicationSnapshot } = loader()('features/pro-services/proServiceFormModel.ts');
  const form = { ...validForm, fullName: ` ${initial.fullName} `, plate: ' TEST ', documents: ['permis'] };
  const snapshot = applicationSnapshot(form);
  assert.equal(snapshot.fullName, initial.fullName);
  assert.equal(snapshot.plate, 'TEST');
  form.documents.push('assurance');
  assert.deepEqual(snapshot.documents, ['permis']);
});

test('the wizard validates before advancing and does not post until review and consent', async () => {
  const env = setup();
  assert.equal(env.render().form.phone, initial.phone);
  env.render().next();
  assert.equal(env.render().step, 0);
  assert.ok(env.render().errors.documentVehicleType);
  env.render().change('documentVehicleType', 'moto'); env.render().next();
  env.render().next(); assert.ok(env.render().errors.documents);
  assert.equal(env.review().stepId, 'review');
  await env.render().submit();
  assert.equal(env.calls.length, 0);
  assert.ok(env.render().errors.consent);
  env.render().toggleConsent();
  await env.render().submit();
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].contactConsent, true);
  assert.equal(env.render().sent, 'case-test');
  await env.render().submit();
  assert.equal(env.calls.length, 1);
});

test('back and review edits preserve draft values and require consent again after changes', () => {
  const env = setup();
  env.review();
  env.render().toggleConsent();
  env.render().goTo(1);
  env.render().change('vehicleDescription', 'Véhicule test');
  assert.equal(env.render().consent, false);
  assert.deepEqual(env.render().form.documents, ['permis']);
  env.render().next();
  assert.equal(env.render().form.vehicleDescription, 'Véhicule test');
  assert.equal(env.render().stepId, 'review');
  assert.equal(env.calls.length, 0);
});

test('future open services use a description, not mandatory document selections', async () => {
  const env = setup(undefined, { ...offering, code: 'equipment', documentOptions: [] });
  env.render().next();
  assert.ok(env.render().errors.description);
  env.render().change('description', 'Besoin de matériel pour mon activité');
  env.render().next();
  env.render().next();
  env.render().toggleConsent();
  await env.render().submit();
  assert.equal(env.calls[0].serviceCode, 'equipment');
  assert.deepEqual(env.calls[0].application.documents, []);
});

test('a synchronous guard blocks double taps and edits before RTK loading re-renders', async () => {
  let finish;
  const env = setup(() => new Promise(resolve => { finish = resolve; }));
  env.review();
  env.render().toggleConsent();
  const view = env.render();
  const first = view.submit();
  await view.submit();
  view.change('fullName', 'Changed while sending');
  assert.equal(env.calls.length, 1);
  assert.equal(env.render().form.fullName, initial.fullName);
  finish({ id: 'confirmed' });
  await first;
  assert.equal(env.render().sent, 'confirmed');
});

test('uncertain retries retain exact payload and key, even after a 429 and a catalogue change', async () => {
  const env = setup(async (_body, count) => {
    if (count === 1) throw { status: 'TIMEOUT_ERROR' };
    if (count === 2) throw { status: 429 };
    return { id: 'recovered' };
  });
  env.review();
  env.render().toggleConsent();
  await env.render().submit();
  assert.equal(env.render().uncertain, true);
  env.render().change('fullName', 'Must not change');
  env.render().goTo(0);
  env.render().toggleConsent();
  assert.equal(env.render().stepId, 'review');
  assert.equal(env.render().form.fullName, initial.fullName);
  assert.equal(env.render().consent, true);
  await env.render().submit();
  assert.equal(env.render().uncertain, true);
  env.setOffering({ ...offering, availability: 'paused', documentOptions: [] });
  await env.render().submit();
  assert.equal(env.render().sent, 'recovered');
  assert.equal(env.calls[0], env.calls[1]);
  assert.equal(env.calls[0], env.calls[2]);
});

test('a first definitive rejection unlocks corrections and allocates a new submission key', async () => {
  const env = setup(async (_body, count) => {
    if (count === 1) throw { status: 400, data: { message: 'Donnée refusée' } };
    return { id: 'corrected' };
  });
  env.review();
  env.render().toggleConsent();
  await env.render().submit();
  assert.equal(env.render().uncertain, false);
  assert.equal(env.render().message, 'Donnée refusée');
  env.render().goTo(2);
  env.render().change('fullName', 'Autre compte test');
  env.advance();
  env.render().toggleConsent();
  await env.render().submit();
  assert.notEqual(env.calls[0].submissionKey, env.calls[1].submissionKey);
  assert.equal(env.calls[0].application.fullName, initial.fullName);
  assert.equal(env.calls[1].application.fullName, 'Autre compte test');
});

test('a newly paused service cannot receive a new submission', async () => {
  const env = setup();
  env.review();
  env.render().toggleConsent();
  env.setOffering({ ...offering, availability: 'paused' });
  await env.render().submit();
  assert.equal(env.calls.length, 0);
  assert.match(env.render().message, /indisponibles/);
});

test('responses received after unmount do not publish UI state', async () => {
  let finish;
  const env = setup(() => new Promise(resolve => { finish = resolve; }));
  env.review();
  env.render().toggleConsent();
  const promise = env.render().submit();
  await new Promise(resolve => setImmediate(resolve));
  env.unmount();
  finish({ id: 'late' });
  await promise;
  assert.equal(env.render().sent, undefined);
});

test('a dossier created while the draft is open blocks the POST and opens tracking, not another form', async () => {
  for (const status of ['submitted', 'reviewing', 'needs_info', 'quoted', 'completed', 'cancelled']) {
    const env = setup(); env.review(); env.render().toggleConsent();
    env.setCurrent(async () => ({ request: { id: 'existing-case', status, canEdit: true } }));
    await env.render().submit();
    assert.equal(env.calls.length, 0); assert.equal(env.render().alreadyExists, true);
    assert.equal(env.render().existingId, 'existing-case'); assert.equal(env.render().locked, true);
    await env.render().submit(); assert.equal(env.checks.length, 1);
    assert.equal(env.checks[0].preferCache, false); env.unmount();
  }
});

test('failed or malformed existence checks never become permission to create', async () => {
  for (const answer of [undefined, {}, { request: undefined }, { request: {} }, 'network']) {
    const env = setup(); env.review(); env.render().toggleConsent();
    env.setCurrent(async () => { if (answer === 'network') throw { status: 'FETCH_ERROR' }; return answer; });
    await env.render().submit(); assert.equal(env.calls.length, 0); assert.equal(env.render().uncertain, false);
    assert.ok(env.render().message); env.unmount();
  }
});

test('a slow preflight cannot double-submit, accept edits, or post after blur/unmount', async () => {
  for (const leaving of ['blur', 'unmount', 'none']) {
    let finish;
    const env = setup(); env.review(); env.render().toggleConsent();
    env.setCurrent(() => new Promise(resolve => { finish = resolve; }));
    const old = env.render(), promise = old.submit();
    await old.submit(); old.change('fullName', 'Must not change');
    assert.equal(env.checks.length, 1); assert.equal(env.calls.length, 0);
    assert.equal(env.render().form.fullName, initial.fullName);
    if (leaving === 'blur') { env.setActive(false); env.render(); }
    if (leaving === 'unmount') env.unmount();
    finish({ request: null }); await promise;
    assert.equal(env.calls.length, leaving === 'none' ? 1 : 0); env.unmount();
  }
});

test('an uncertain send reuses its key without a preflight that could confuse its own dossier with a duplicate', async () => {
  const env = setup(async (_body, count) => { if (count === 1) throw { status: 'TIMEOUT_ERROR' }; return { id: 'saved' }; });
  env.review(); env.render().toggleConsent(); await env.render().submit();
  env.setCurrent(async () => ({ request: { id: 'saved', status: 'submitted' } }));
  await env.render().submit();
  assert.equal(env.checks.length, 1); assert.equal(env.calls[0], env.calls[1]);
  assert.equal(env.render().sent, 'saved'); env.unmount();
});

test('the UI keeps safe-area/keyboard handling and adds no global polling or native modal', () => {
  const root = path.join(__dirname, '../features/pro-services');
  for (const filename of fs.readdirSync(root).filter(name => /\.tsx?$/.test(name))) {
    const source = fs.readFileSync(path.join(root, filename), 'utf8');
    assert.doesNotMatch(source, /setInterval|pollingInterval|<Modal\b/);
    assert.ok(source.split('\n').length <= 400, filename);
  }
  const layout = fs.readFileSync(path.join(root, 'ServiceLayout.tsx'), 'utf8');
  assert.match(layout, /<SafeAreaView/);
  assert.match(layout, /<KeyboardAvoidingView/);
  assert.match(layout, /ref=\{scrollRef\}/);
  const wizard = fs.readFileSync(path.join(root, 'ServiceRequestForm.tsx'), 'utf8');
  assert.match(wizard, /subscription.remove\(\)/);
  assert.match(wizard, /allowBackGesture=\{!c.locked\}/);
});
