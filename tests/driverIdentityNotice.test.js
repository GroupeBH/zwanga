const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const words = tree => typeof tree === 'string' ? tree : Array.isArray(tree) ? tree.map(words).join(' ') : words(tree?.props?.children ?? '');
test('notice is passive, uses 48dp actions and offers follow-up rather than restarting a pending KYC', () => {
  const checks = [], identity = { kycStatus: 'pending', isIdentityVerified: false, checkIdentity: action => checks.push(action) };
  const { DriverIdentityNotice } = loader({
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Button', StyleSheet: { create: s => s } },
    '@/hooks/useIdentityCheck': { useIdentityCheck: () => identity },
  })('features/identity/DriverIdentityNotice.tsx');
  const tree = DriverIdentityNotice({});
  assert.deepEqual(checks, []); assert.match(words(tree), /choisir un autre conducteur sans annuler/);
  assert.match(words(tree), /Vos documents ne lui sont pas communiqués/);
  const action = nodes(tree).find(node => node.type === 'Button');
  assert.equal(words(action), 'Suivre ma vérification'); assert.equal(action.props.style.minHeight, 48);
  action.props.onPress(); assert.deepEqual(checks, ['driver_requirement']);
  nodes(DriverIdentityNotice({ disabled: true })).find(node => node.type === 'Button').props.onPress();
  assert.equal(checks.length, 1);
  identity.isIdentityVerified = true;
  assert.equal(nodes(DriverIdentityNotice({})).filter(node => node.type === 'Button').length, 0);
});
test('driver-specific prompt preserves the existing passenger KYC route and never forces navigation', () => {
  const hooks = hookHarness(), dialogs = [], routes = [];
  const identity = { isIdentityVerified: false, isIdentityStatusKnown: true, kycStatus: 'pending' };
  const { IdentityProvider } = loader({ react: { ...React, ...hooks.react },
    '@/hooks/identity/useAccountIdentityStatus': { useAccountIdentityStatus: () => identity },
    '@/components/ui/DialogProvider': { useDialog: () => ({ showDialog: dialog => dialogs.push(dialog) }) },
    'expo-router': { useRouter: () => ({ push: route => routes.push(route) }) },
  })('contexts/IdentityContext.tsx');
  const value = hooks.render(() => IdentityProvider({ children: null })).props.value;
  assert.equal(value.checkIdentity('driver_requirement'), false); assert.deepEqual(routes, []);
  assert.match(dialogs[0].message, /ne garantit pas à elle seule/);
  assert.equal(dialogs[0].actions[0].label, 'Plus tard');
  assert.equal(dialogs[0].actions[1].label, 'Suivre ma vérification');
  dialogs[0].actions[1].onPress(); assert.equal(routes[0].params.source, 'driver_requirement');
  hooks.unmount();
});
test('published-trip requirement offers a way back without launching KYC or cancelling a booking', () => {
  const hooks = hookHarness(), dialogs = []; let backs = 0;
  const { IdentityProvider } = loader({ react: { ...React, ...hooks.react },
    '@/hooks/identity/useAccountIdentityStatus': { useAccountIdentityStatus: () => ({ isIdentityVerified: false, isIdentityStatusKnown: true }) },
    '@/components/ui/DialogProvider': { useDialog: () => ({ showDialog: dialog => dialogs.push(dialog) }) },
    'expo-router': { useRouter: () => ({ canGoBack: () => true, back: () => { backs++; }, push: () => { throw Error('No forced KYC'); } }) },
  })('contexts/IdentityContext.tsx');
  hooks.render(() => IdentityProvider({ children: null })).props.value.checkIdentity('book');
  assert.equal(dialogs[0].actions[0].label, 'Choisir un autre trajet');
  dialogs[0].actions[0].onPress(); assert.equal(backs, 1); hooks.unmount();
});
