const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { initialProfile, prepareProfile, OTHER_IDENTITY_TYPE } = loader()('features/pro-services/documentContract.ts');
const application = { fullName: 'Test', phone: '000 000 0000', vehicleDescription: 'Test car', plate: 'TEST' };
const identity = ['29/02/2000', 'Test', 'Test address', 'Test'];
const preview = { sections: [{ title: 'Contrat', body: 'Texte de test' }], digest: 'a'.repeat(56) + '12345678' };
const nodes = x => x == null || typeof x === 'boolean' ? [] : Array.isArray(x) ? x.flatMap(nodes)
  : [x, ...nodes(x.props?.children), ...nodes(x.props?.footer)];

test('checks real calendar dates and requires vehicle and language before preview', () => {
  const draft = { ...initialProfile(application), birthDate: identity[0], birthPlace: identity[1], address: identity[2],
    identityType: identity[3] };
  assert.equal(draft.mobileMoney, '0000000000');
  assert.equal(prepareProfile(draft, true).profile.birthDate, '2000-02-29');
  assert.equal(prepareProfile({ ...draft, birthDate: '30/04/2020' }, true).profile.birthDate, '2020-04-30');
  for (const birthDate of ['29/02/2001', '31/04/2020', '01/01/2099', '12/10/99']) {
    assert.equal(prepareProfile({ ...draft, birthDate }, true).profile, undefined);
  }
  assert.equal(prepareProfile({ ...draft, chassis: 'TEST' }).profile, undefined);
  assert.equal(prepareProfile({ ...draft, mobileMoney: 'invalid' }, true).profile, undefined);
  // « Autre » chosen but nothing typed: the screen marker is refused, never sent.
  assert.match(prepareProfile({ ...draft, identityType: OTHER_IDENTITY_TYPE }, true).error, /pièce d’identité/);
  assert.equal(prepareProfile({ ...draft, identityType: '' }, true).profile, undefined);
});

function fixture(contract, response = preview) {
  const hooks = hookHarness(), calls = [];
  const item = { id: 'case', canAccept: !contract, status: 'quoted', application, awaitingSignatures: !!contract,
    quote: { version: 3, contract, contractOffer: {}, validUntil: '2099-01-01' } };
  const mutation = kind => () => [body => ({ unwrap: async () => {
    calls.push({ kind, body });
    return kind === 'preview' ? response : { id: item.id };
  } })];
  const { ContractSteps } = loader({
    react: hooks.react, 'expo-router': {}, '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native': { Keyboard: { dismiss() {} }, Text: 'Text', View: 'View', TextInput: 'Input', TouchableOpacity: 'Press' },
    '@/hooks/useAppIsActive': {}, '@/hooks/useDisplayReads': {},
    '@/features/pro-services/ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} },
    '@/features/pro-services/DocumentSupportLink': { DocumentSupportLink: 'Help' },
    '@/store/api/proServicesApi': { usePreviewDocumentContractMutation: mutation('preview'), useAcceptProQuoteMutation: mutation('accept') },
  })('app/services/document-contract.tsx');
  const render = (ready = true) => nodes(hooks.render(() => ContractSteps({ item, ready, unavailable: !ready, refresh() {} })));
  const button = title => render().find(n => n.props?.title === title)?.props;
  const checks = () => render().filter(n => n.props?.accessibilityRole === 'checkbox').map(n => n.props);
  const review = async () => {
    const fields = render().filter(n => n.type === 'Input');
    // No identity document number; the document type is a choice, typed only for « Autre ».
    assert.deepEqual(fields.map(n => n.props.accessibilityLabel), ['Date de naissance', 'Lieu de naissance',
      'Adresse complète', 'Numéro Mobile Money']);
    identity.slice(0, 3).forEach((value, i) => fields[i].props.onChangeText(value));
    const radio = value => render().find(n => n.props?.accessibilityRole === 'radio' && n.props.children.props.children === value).props;
    const other = () => render().find(n => n.props?.accessibilityLabel === 'Précisez la pièce d’identité')?.props;
    const missing = 'Choisissez votre pièce d’identité, ou précisez-la avec « Autre ».';
    await button('Continuer').onPress();
    assert.ok(render().includes(missing));
    radio('Autre').onPress();
    assert.equal(radio('Autre').accessibilityState.checked, true);
    assert.equal(other().value, '');
    await button('Continuer').onPress();
    assert.ok(render().includes(missing));
    assert.equal(render().some(n => n.props?.accessibilityLabel === 'Plaque'), false);
    other().onChangeText('Test');
    radio('Passeport').onPress();
    assert.equal(other(), undefined);
    assert.equal(radio('Passeport').accessibilityState.checked, true);
    await button('Continuer').onPress();
    assert.equal(calls.length, 0);
    assert.equal(render().find(n => n.props?.accessibilityLabel === 'Plaque').props.editable, false);
    render().find(n => n.props?.accessibilityLabel === 'N° de châssis').props.onChangeText('TEST');
    for (const value of ['privé', 'lingala'])
      render().find(n => n.props?.accessibilityRole === 'radio' && n.props.children.props.children === value).props.onPress();
    await button('Voir le projet de contrat').onPress();
  };
  return { item, render, calls, checks, button, review, unmount: hooks.unmount };
}

test('both confirmations are necessary, stale callbacks and double taps cannot approve again', async () => {
  const f = fixture();
  await f.review();
  assert.ok(f.render().includes('Texte de test'));
  assert.equal(f.calls[0].body.profile.birthDate, '2000-02-29');
  assert.equal('identityNumber' in f.calls[0].body.profile, false);
  assert.equal(f.calls[0].body.profile.identityType, 'Passeport');
  const submit = () => f.button('Donner mon accord de principe');
  f.checks()[0].onPress();
  assert.equal(submit().disabled, true);
  await submit().onPress();
  f.checks()[1].onPress();
  const approve = submit().onPress;
  f.render(false); await approve();
  f.item.canAccept = false; f.render(); await approve();
  assert.equal(f.calls.length, 1);
  f.item.canAccept = true; f.render();
  await Promise.all([approve(), approve()]);
  await approve();
  assert.deepEqual(f.calls.map(call => call.kind), ['preview', 'accept']);
  assert.deepEqual(f.calls[1].body, { id: 'case', quoteVersion: 3, consent: true, agreement: {
    digest: preview.digest, profile: f.calls[0].body.profile, informationConfirmed: true, mandateReviewed: true,
  } });
  assert.ok(f.render().includes('Accord de principe enregistré'));
  f.unmount();
});

test('correcting a draft forces a fresh preview and clears both acknowledgements', async () => {
  const f = fixture();
  await f.review();
  f.checks().forEach(check => check.onPress());
  const old = f.button('Donner mon accord de principe').onPress;
  f.button('Corriger mes informations').onPress();
  f.render().find(n => n.props?.accessibilityLabel === 'N° de châssis').props.onChangeText('CHANGED');
  await f.button('Voir le projet de contrat').onPress();
  assert.equal(f.checks().length, 2);
  assert.ok(f.checks().every(check => !check.accessibilityState.checked));
  await old();
  assert.deepEqual(f.calls.map(call => call.kind), ['preview', 'preview']);
  assert.equal(f.calls[1].body.profile.chassis, 'CHANGED');
  f.unmount();
});

test('an incomplete archived contract offers a safe refresh, never a new agreement', () => {
  for (const invalid of [{ digest: preview.digest }, { sections: preview.sections },
    { ...preview, sections: [null] }, { ...preview, sections: [{ title: 'Titre', body: null }] }]) {
    const f = fixture(invalid);
    assert.ok(f.button('Actualiser le dossier'));
    assert.ok(f.button('Retour au suivi'));
    assert.equal(f.button('Donner mon accord de principe'), undefined);
    assert.equal(f.calls.length, 0);
    f.unmount();
  }
});

test('an invalid preview cannot expose approval controls', async () => {
  const f = fixture(undefined, { ...preview, sections: [{ title: 'Titre', body: '  ' }] });
  await f.review();
  assert.ok(f.render().includes('Projet incomplet. Actualisez le dossier.'));
  assert.equal(f.checks().length, 0);
  assert.equal(f.button('Donner mon accord de principe'), undefined);
  assert.equal(f.calls.length, 1);
  f.unmount();
});

test('approved contract is readable with the paper reference and no edit or resubmit actions', () => {
  const f = fixture({ ...preview, approvedAt: '2026-12-17T09:00:00Z' });
  assert.ok(f.render().includes('12345678'));
  assert.ok(f.render().includes('Texte de test'));
  assert.equal(f.checks().length, 0);
  assert.equal(f.button('Donner mon accord de principe'), undefined);
  assert.equal(f.render().some(n => n.type === 'Input'), false);
  f.unmount();
});
