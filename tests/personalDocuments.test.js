const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { loader } = require('./helpers/loadTypeScript.cjs');

function allNodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(allNodes);
  return React.isValidElement(tree) ? [tree, ...allNodes(tree.props.children)] : [];
}

function fixture(acceptance = true) {
  const hooks = hookHarness(), events = [];
  const doc = { id: 'a2345678-1234-1234-1234-123456789abc', title: 'Test', acceptance, version: 2,
    content: 'Contenu', digest: 'f'.repeat(64), issuedAt: '2031-01-01' };
  let current = true;
  const reset = () => {};
  const myDocuments = {
    usePersonalDocumentListQuery: ({ owner }) => {
      assert.equal(owner, 'test-account');
      return { currentData: [doc], refetch: () => events.push('refresh') };
    },
    usePersonalDocumentOpenMutation: () => [() => ({ unwrap: async () => doc }), { reset }],
    usePersonalDocumentAcceptMutation: () => [payload => ({ unwrap: async () => { events.push(payload); return doc; } })],
    usePersonalDocumentDownloadMutation: () => [() => ({ unwrap: async () => ({ base64: 'JVBERg==' }) }), { reset }],
  };
  const Screen = loader({
    react: { ...React, ...hooks.react },
    'react-native': { View:'View', Text:'Text', TouchableOpacity:'Touch', ActivityIndicator:'Spinner' },
    '@expo/vector-icons': { Ionicons:'Icon' },
    'expo-file-system/legacy': { cacheDirectory:'cache/', EncodingType:{ Base64:'base64' },
      writeAsStringAsync: async () => events.push('write'), deleteAsync: async () => events.push('delete') },
    '@/features/pro-services/ServiceLayout': { ServiceLayout:'Layout', ServiceButton:'Button', s:{} },
    '@/hooks/useAccountScreenScope': { useAccountScreenScope: () => () => () => current },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: () => true },
    '@/store/hooks': { useAppSelector: () => ({ id: 'test-account' }) },
    '@/store/selectors': { selectUser: () => null },
    '@/store/api/personalDocumentsApi': { myDocuments },
    '@/utils/expoCapabilities': { sharingModule: async () => ({ isAvailableAsync: async () => true, shareAsync: async () => events.push('share') }) },
  })('app/services/mes-contrats.tsx').default;
  const render = () => hooks.render(() => {
    const root = Screen();
    return allNodes(root.type(root.props));
  });
  const action = title => render().find(n => n.props.title === title);
  return { doc, events, action, render, blur: () => { current = false; },
    open: () => render().find(n => n.type === 'Touch').props.onPress() };
}

test('accord explicite et une seule confirmation pour la version ouverte', async () => {
  const f = fixture();
  await f.open();
  assert.equal(f.action('Confirmer mon accord').props.disabled, true);
  f.render().find(n => n.props.accessibilityRole === 'checkbox').props.onPress();
  const button = f.action('Confirmer mon accord');
  assert.equal(button.props.disabled, false);
  await Promise.all([button.props.onPress(), button.props.onPress()]);
  assert.deepEqual(f.events, [{ id: f.doc.id, digest: f.doc.digest }, 'refresh']);
});

test('le partage du PDF de consultation supprime le fichier temporaire', async () => {
  const f = fixture(false);
  await f.open();
  assert.equal(f.action('Confirmer mon accord'), undefined);
  await f.action('Enregistrer le PDF').props.onPress();
  assert.deepEqual(f.events, ['write', 'share', 'delete']);
});

test('une réponse tardive ne révèle pas le document après changement de session', async () => {
  const f = fixture();
  const pending = f.open();
  f.blur();
  await pending;
  assert.equal(f.action('Enregistrer le PDF'), undefined);
});

