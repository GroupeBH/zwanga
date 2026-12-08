const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const style = value => Object.assign({}, ...[value].flat(Infinity).filter(Boolean));
function fixture(overrides = {}) {
  const calls = [];
  const load = loader({
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button',
      StyleSheet: { create: x => x }, Platform: { OS: 'android', select: x => x.android ?? x.default } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
  });
  const location = { id: 'synthetic-favorite', name: 'Lieu de test', address: 'Adresse fictive',
    notes: 'Note de test', type: 'home', isDefault: true };
  const props = { location, hasBorder: true, isDeleting: false,
    onEdit: value => calls.push(['edit', value]), onDelete: value => calls.push(['delete', value]), ...overrides };
  const tree = load('features/favorites/FavoriteLocationCard.tsx').FavoriteLocationCard(props);
  return { tree, all: nodes(tree), props, calls };
}

test('favorite card preserves texts, line limits, default badge and existing styles', () => {
  const f = fixture();
  for (const text of [f.props.location.name, f.props.location.address, f.props.location.notes, ' • Par défaut']) {
    assert.ok(f.all.some(n => n.type === 'Text' && [n.props.children].flat().includes(text)), text);
  }
  assert.equal(f.all.find(n => n.props.children === f.props.location.address).props.numberOfLines, 2);
  assert.equal(f.all.find(n => n.props.children === f.props.location.notes).props.numberOfLines, 1);
  assert.ok(f.tree.props.style[1]);
  assert.deepEqual(f.calls, []);
});

test('editing uses the exact favorite; deleting stops propagation before invoking deletion', () => {
  const f = fixture();
  f.tree.props.onPress();
  assert.deepEqual(f.calls, [['edit', f.props.location]]);
  f.calls.length = 0;
  const deletion = f.all.find(n => n.props.accessibilityLabel === 'Supprimer le lieu Lieu de test');
  deletion.props.onPress({ stopPropagation: () => f.calls.push('stop') });
  assert.deepEqual(f.calls, ['stop', ['delete', f.props.location]]);
});

test('delete retains its accessible name, 48dp target and disabled state while deleting', () => {
  for (const isDeleting of [false, true]) {
    const f = fixture({ isDeleting });
    const deletion = f.all.find(n => n.props.accessibilityLabel === 'Supprimer le lieu Lieu de test');
    assert.equal(deletion.props.accessibilityRole, 'button');
    assert.equal(deletion.props.disabled, isDeleting);
    assert.ok(style(deletion.props.style).minHeight >= 48);
    assert.ok(style(deletion.props.style).minWidth >= 48);
    assert.deepEqual(f.calls, []);
  }
});

test('last and nondefault favorites retain no separator, badge or empty notes', () => {
  const f = fixture({ hasBorder: false, location: { id: 'last', name: 'Autre lieu', address: 'Fictif', isDefault: false, notes: '' } });
  assert.equal(f.tree.props.style[1], false);
  assert.equal(f.all.filter(n => n.type === 'Text').length, 2);
});
