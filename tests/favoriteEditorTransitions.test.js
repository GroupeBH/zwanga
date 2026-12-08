const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

function fixture() {
  const editorHooks = hookHarness(), actionHooks = hookHarness();
  const state = { selectedLocation: null, editingLocation: null, showAddModal: false, showEditModal: false,
    locationName: '', locationType: 'other', isDefault: false, notes: '', showLocationPicker: false, isOpeningLocationPicker: false };
  const setters = Object.fromEntries(Object.keys(state).map(key => ['set' + key[0].toUpperCase() + key.slice(1), value => { state[key] = value; }]));
  const editor = loader({ react: { ...React, ...editorHooks.react } })('hooks/favorites/useFavoriteLocationEditor.ts').useFavoriteLocationEditor;
  const actions = loader({ react: { ...React, ...actionHooks.react },
    '@/hooks/useAccountScreenScope': { useAccountScreenScope: () => () => () => true },
    '@/utils/errorHelpers': { getApiErrorMessage: () => 'Synthetic failure' },
  })('hooks/favorites/useFavoriteLocationActions.ts').useFavoriteLocationActions;
  const writes = [];
  const mutation = kind => body => { writes.push({ kind, body }); return { unwrap: async () => ({ id: 'created-test-place' }) }; };
  return { state, writes, setters,
    editor: () => editorHooks.render(() => editor({ ...state, ...setters, locationPickerOpenTimerRef: { current: null } })),
    actions: () => actionHooks.render(() => actions({ ...state, ...setters, createFavoriteLocation: mutation('create'),
      updateFavoriteLocation: mutation('update'), deleteFavoriteLocation: mutation('delete'), refetch() {}, showDialog() {} })),
    close: () => { editorHooks.unmount(); actionHooks.unmount(); },
  };
}
const existing = { id: 'existing-test-place', name: 'Ancien lieu', address: 'Ancienne adresse', coordinates: { latitude: -4.3, longitude: 15.3 },
  notes: 'Ancienne note', type: 'home', isDefault: true };

test('edit then close then add creates a new favorite and never updates the previous one', async () => {
  const f = fixture();
  try {
    f.editor().handleEditLocation(existing);
    f.setters.setShowEditModal(false);
    f.setters.setShowAddModal(false);
    f.editor().handleAddLocation();
    assert.equal(f.state.editingLocation, null);
    assert.equal(f.state.showEditModal, false);
    assert.equal(f.state.showAddModal, true);
    assert.equal(f.state.selectedLocation, null);
    assert.equal(f.state.locationName, '');
    assert.equal(f.state.notes, '');
    assert.equal(f.state.isDefault, false);
    f.editor().handleLocationSelected({ title: 'Nouveau lieu', address: 'Nouvelle adresse', latitude: -4.4, longitude: 15.4 });
    await f.actions().handleSaveLocation();
    assert.deepEqual(f.writes, [{ kind: 'create', body: { name: 'Nouveau lieu', address: 'Nouvelle adresse',
      coordinates: { latitude: -4.4, longitude: 15.4 }, type: 'other', isDefault: false, notes: undefined } }]);
  } finally { f.close(); }
});

test('opening edit exits creation mode and still updates the selected favorite', async () => {
  const f = fixture();
  try {
    f.editor().handleAddLocation();
    f.editor().handleEditLocation(existing);
    assert.equal(f.state.showAddModal, false);
    assert.equal(f.state.showEditModal, true);
    await f.actions().handleSaveLocation();
    assert.equal(f.writes.length, 1);
    assert.equal(f.writes[0].kind, 'update');
    assert.equal(f.writes[0].body.id, existing.id);
  } finally { f.close(); }
});
