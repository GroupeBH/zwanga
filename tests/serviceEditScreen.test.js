const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
const words = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join(' ') : node?.props ? words(node.props.children) : '';

function screen() {
  const hooks = hookHarness();
  const state = { params: {}, dossier: { currentData: undefined, isFetching: false, isError: false, refetch() {} },
    catalogue: { data: [{ code: 'driving-licence' }], isFetching: false, isError: false, refetch() {} }, replaced: [], reads: [] };
  const Screen = loader({ react: { ...React, ...hooks.react }, 'react-native': { ActivityIndicator: 'Spinner', Text: 'Text' },
    'expo-router': { router: { replace: href => state.replaced.push(href) }, useLocalSearchParams: () => state.params },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/store/hooks': { useAppSelector: () => ({ id: 'owner' }) }, '@/store/selectors': { selectUser: () => {} },
    '@/store/api/proServicesApi': { useGetProCaseQuery: (id, options) => { state.reads.push({ id, skip: options.skip }); return state.dossier; },
      useGetProOfferingsQuery: () => state.catalogue },
    '@/features/pro-services/ServiceRequestForm': { ServiceRequestForm: 'Form' },
    '@/features/pro-services/ServiceLayout': { ServiceButton: 'Button', ServiceLayout: 'Layout', s: {} },
    '@/features/pro-services/model': { proError: () => 'Erreur de lecture' },
  })('app/services/edit.tsx').default;
  return { state, render: () => hooks.render(() => Screen()), unmount: () => hooks.unmount() };
}

test('opened without a dossier id (bare deep link) the edit screen explains itself instead of throwing', () => {
  const s = screen();
  let tree;
  assert.doesNotThrow(() => { tree = s.render(); tree = s.render(); }, 'no dossier is read while both the id and the data are undefined');
  assert.equal(s.state.reads.at(-1).skip, true, 'nothing is requested without an id');
  assert.equal(all(tree).some(node => node.type === 'Form'), false);
  assert.match(words(tree), /ne peut pas être modifiée/);
  const buttons = all(tree).filter(node => node.type === 'Button');
  assert.equal(buttons.find(node => node.props.title === 'Réessayer').props.disabled, true);
  buttons.find(node => node.props.title === 'Voir mon dossier').props.onPress();
  assert.deepEqual(s.state.replaced, ['/services']);
  // A dossier still cached for a previous link is never edited under a link without id.
  s.state.dossier.currentData = { id: 'previous', canEdit: true, serviceCode: 'driving-licence', application: {} };
  assert.doesNotThrow(() => { tree = s.render(); tree = s.render(); });
  assert.equal(all(tree).some(node => node.type === 'Form'), false);
  s.unmount();
});

test('with its id the editable dossier still opens in the form, and a foreign or locked one does not', () => {
  const s = screen(); s.state.params = { id: 'dossier' };
  s.state.dossier.currentData = { id: 'dossier', canEdit: true, serviceCode: 'driving-licence', application: { fullName: 'Compte test' } };
  s.render(); let tree = s.render();
  assert.equal(tree.type, 'Form'); assert.equal(tree.props.existing.id, 'dossier'); assert.equal(tree.props.initial.fullName, 'Compte test');
  s.unmount();
  for (const dossier of [{ id: 'other', canEdit: true, serviceCode: 'driving-licence' }, { id: 'dossier', canEdit: false, serviceCode: 'driving-licence' }]) {
    const next = screen(); next.state.params = { id: 'dossier' }; next.state.dossier.currentData = dossier;
    next.render(); tree = next.render();
    assert.equal(all(tree).some(node => node.type === 'Form'), false);
    next.unmount();
  }
});
