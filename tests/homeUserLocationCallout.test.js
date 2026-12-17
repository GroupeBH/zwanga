const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');

function render(address, width = 390, fontScale = 1) {
  const { HomeUserLocationCallout } = loader({
    'react-native': { View: 'View', Text: 'Text',
      StyleSheet: { create: value => value, absoluteFillObject: {} },
      useWindowDimensions: () => ({ width, fontScale }) },
    'react-native-maps': { Callout: 'Callout' },
  })('components/home/HomeUserLocationCallout.tsx');
  return HomeUserLocationCallout({ address });
}
function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return React.isValidElement(node) ? [node, ...nodes(node.props.children)] : [];
}

test('bubble uses a regular native view, rounded surface, bounded text and unabridged accessible address', () => {
  const address = '12 Avenue Exemple, Quartier Test, Ville Test, Région Test';
  const tree = render(address);
  assert.equal(tree.type, 'View');
  const elements = nodes(tree);
  const texts = elements.filter(node => node.type === 'Text');
  assert.deepEqual(texts.map(node => node.props.children), ['Ma position', address]);
  assert.equal(texts[1].props.numberOfLines, 2);
  assert.equal(texts[1].props.ellipsizeMode, 'tail');
  assert.equal(elements.find(node => node.props.accessible).props.accessibilityLabel, `Ma position. ${address}`);
  assert.ok(elements.some(node => node.props.style?.borderRadius === 18));
});

test('bubble fits small phones, landscape and tablets without fixing height or disabling font scaling', () => {
  for (const width of [240, 320, 390, 768]) for (const fontScale of [1, 1.5, 2]) {
    const tree = render('Adresse synthétique très longue '.repeat(8), width, fontScale);
    assert.ok(tree.props.style.width <= width - 48);
    assert.ok(tree.props.style.width <= 320);
    for (const node of nodes(tree)) {
      if (node.type === 'Text') assert.equal(node.props.style?.height, undefined);
      assert.notEqual(node.props.allowFontScaling, false);
    }
  }
});

test('empty and resolving addresses are informative without inventing an address or GPS freshness', () => {
  for (const address of [null, undefined, '', '   ']) {
    assert.equal(nodes(render(address)).filter(node => node.type === 'Text')[1].props.children, 'Position sur la carte');
  }
  const pending = "Recherche de l'adresse actuelle...";
  assert.equal(nodes(render(pending)).filter(node => node.type === 'Text')[1].props.children, pending);
});
