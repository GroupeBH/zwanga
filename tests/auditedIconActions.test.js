const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { loader } = require('./helpers/loadTypeScript.cjs');

const expected = {
  'app/settings.tsx': ['Retour'],
  'app/support.tsx': ['Retour', 'Créer un ticket de support', 'Nouveau ticket'],
  'app/my-requests.tsx': ['Retour', 'Retour'],
  'app/bookings.tsx': ['Actualiser les réservations'],
  'app/payment-history.tsx': ['Retour'],
  'app/referrals.tsx': ['Retour', 'Actualiser le parrainage', 'Inviter des contacts'],
  'app/recurring-trips.tsx': ['Retour'],
  'app/edit-profile.tsx': ['Retour'],
  'app/report.tsx': ['Retour'],
  'app/favorite-locations.tsx': ['Retour', 'Ajouter un lieu favori', 'Fermer le formulaire de lieu'],
  'features/publish/PublishRouteFields.tsx': ['Masquer le repère de départ', 'Masquer le repère d’arrivée'],
};
for (const [file, labels] of Object.entries(expected)) test(file + ': audited icon actions are named buttons with a 48dp target', () => {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const buttons = [];
  function walk(node) {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(source) === 'TouchableOpacity') buttons.push(node);
    ts.forEachChild(node, walk);
  }
  walk(source);
  const value = (node, name) => node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.text === name)?.initializer;
  for (const label of new Set(labels)) {
    const matches = buttons.filter(node => value(node, 'accessibilityLabel')?.text === label);
    assert.equal(matches.length, labels.filter(l => l === label).length, label);
    for (const button of matches) {
      assert.equal(value(button, 'accessibilityRole')?.text, 'button');
      assert.match(value(button, 'style').getText(source), /ICON_BUTTON_TARGET/);
      assert.ok(value(button, 'onPress'), 'original action is retained');
    }
  }
});
test('icon target has real minimum layout dimensions, not overlapping invisible hit slop', () => {
  const { ICON_BUTTON_TARGET: target } = loader()('constants/accessibility.ts');
  assert.ok(target.minWidth >= 48 && target.minHeight >= 48);
  assert.equal(target.alignItems, 'center');
  assert.equal(target.justifyContent, 'center');
});
test('support search has a persistent accessible label and a real 48dp input target', () => {
  const { styles } = loader({ 'react-native': { StyleSheet: { create: value => value }, Platform: { OS: 'android' } } })('components/support/supportStyles.ts');
  assert.ok(styles.searchInput.minHeight >= 48);
  const source = ts.createSourceFile('support.tsx', fs.readFileSync(path.join(__dirname, '../app/support.tsx'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const inputs = [];
  function walk(node) {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'TextInput') inputs.push(node);
    ts.forEachChild(node, walk);
  }
  walk(source);
  assert.equal(inputs.length, 1);
  const attr = name => inputs[0].attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.text === name)?.initializer;
  assert.equal(attr('accessibilityLabel').text, "Rechercher dans l'aide");
  assert.match(attr('style').getText(source), /styles\.searchInput/);
  assert.match(attr('onChangeText').getText(source), /setSearchQuery/);
});
