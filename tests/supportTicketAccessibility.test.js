const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const style = value => Object.assign({}, ...[value].flat(Infinity).filter(Boolean));
function fixture(overrides = {}) {
  const calls = [];
  const load = loader({ 'react-native': { View: 'View', Text: 'Text', TextInput: 'Input', ScrollView: 'Scroll',
    TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: x => x }, Platform: { OS: 'android' } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'react-native-safe-area-context': { SafeAreaView: 'Safe' },
    '@/components/forms/FormLayout': { FormModal: 'Modal' } });
  const props = { showTicketModal: true, ticketSubject: 'Sujet synthétique', ticketMessage: 'Message synthétique',
    ticketCategory: 'general', isCreatingTicket: false,
    handleCloseTicketModal: () => calls.push('close'), setTicketSubject: x => calls.push(['subject', x]),
    setTicketMessage: x => calls.push(['message', x]), setTicketCategory: x => calls.push(['category', x]),
    handleSubmitTicket: async () => { calls.push('submit'); }, ...overrides };
  const tree = load('features/support/SupportTicketModal.tsx').SupportTicketModal(props);
  return { all: nodes(tree), calls, props };
}
test('support form close, categories and submit have names and actual 48dp targets', () => {
  const f = fixture(), buttons = f.all.filter(n => n.type === 'Button');
  for (const button of buttons) {
    assert.equal(button.props.accessibilityRole, 'button');
    assert.ok(button.props.accessibilityLabel);
    assert.ok(style(button.props.style).minHeight >= 48, button.props.accessibilityLabel);
  }
  const close = buttons.find(n => n.props.accessibilityLabel === 'Fermer le formulaire de support');
  assert.ok(style(close.props.style).minWidth >= 48);
  close.props.onPress();
  assert.deepEqual(f.calls, ['close']);
  assert.equal(f.all.find(n => n.type === 'Modal').props.onRequestClose, f.props.handleCloseTicketModal);
});
test('category selection and labeled input callbacks remain unchanged', () => {
  const f = fixture();
  const categories = f.all.filter(n => n.props.accessibilityState?.selected !== undefined);
  assert.equal(categories.length, 7);
  assert.equal(categories.filter(n => n.props.accessibilityState.selected).length, 1);
  assert.equal(categories.find(n => n.props.accessibilityLabel === 'Général').props.accessibilityState.selected, true);
  categories.find(n => n.props.accessibilityLabel === 'Paiement').props.onPress();
  const inputs = f.all.filter(n => n.type === 'Input');
  assert.deepEqual(inputs.map(n => n.props.maxLength), [120, 4000]);
  assert.deepEqual(inputs.map(n => n.props.accessibilityLabel), ['Sujet de la demande', 'Message de la demande']);
  inputs[0].props.onChangeText('Sujet modifié'); inputs[1].props.onChangeText('Message modifié');
  assert.deepEqual(f.calls, [['category', 'payment'], ['subject', 'Sujet modifié'], ['message', 'Message modifié']]);
});
test('empty or sending forms keep submission disabled with an announced state', () => {
  for (const overrides of [{ ticketSubject: ' ' }, { ticketMessage: '' }, { isCreatingTicket: true }]) {
    const f = fixture(overrides), submit = f.all.find(n => n.props.accessibilityLabel === 'Envoyer ma demande');
    assert.equal(submit.props.disabled, true);
    assert.equal(submit.props.accessibilityState.disabled, true);
    assert.equal(submit.props.accessibilityState.busy, Boolean(overrides.isCreatingTicket));
    assert.deepEqual(f.calls, []);
  }
});
test('a completed form retains its submit callback and visibility contract', async () => {
  const f = fixture({ showTicketModal: false });
  assert.equal(f.all.find(n => n.type === 'Modal').props.visible, false);
  const submit = f.all.find(n => n.props.accessibilityLabel === 'Envoyer ma demande');
  assert.equal(submit.props.disabled, false); await submit.props.onPress();
  assert.deepEqual(f.calls, ['submit']);
});
