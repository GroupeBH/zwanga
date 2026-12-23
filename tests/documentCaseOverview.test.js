const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)];
const native = { Text: 'Text', View: 'View', TouchableOpacity: 'Button', StyleSheet: { create: s => s } };

function fixture() {
  const hooks = hookHarness();
  const { DocumentCaseOverview } = loader({ react: hooks.react, 'react-native': native,
    '@expo/vector-icons': { Ionicons: 'Icon' }, './DocumentCaseProgress': { DocumentCaseProgress: 'Progress' },
  })('features/pro-services/DocumentCaseOverview.tsx');
  const props = { item: { id: 'TEST-CASE', status: 'submitted', canEdit: true,
    customerMessage: 'Message de démonstration complet.', updatedAt: '2026-12-11T12:00:00Z' }, canAct: true, onEdit: () => { calls++; } };
  let calls = 0;
  const render = () => nodes(hooks.render(() => DocumentCaseOverview(props)));
  return { props, render, words: () => render().filter(n => typeof n === 'string').join(' '), calls: () => calls,
    edit: () => render().find(n => n.type === 'Progress').props.action, close: hooks.unmount };
}

test('the team message is shown once, without opening anything, whatever the status', () => {
  const f = fixture();
  for (const status of ['submitted', 'needs_info', 'rejected', 'ready']) {
    f.props.item.status = status;
    assert.equal(f.words().split('Message de démonstration complet.').length - 1, 1);
  }
  assert.ok(f.render().some(n => n.type === 'Text' && n.props.selectable));
  f.props.item.customerMessage = ''; assert.doesNotMatch(f.words(), /Message/); f.close();
});

test('compact edit action preserves accessible labels, additions-only semantics and read-only guards', () => {
  const f = fixture();
  assert.equal(f.edit().props.accessibilityLabel, 'Modifier ma demande');
  f.edit().props.onPress(); assert.equal(f.calls(), 1);
  f.props.canAct = false;
  assert.equal(f.edit().props.disabled, true); f.edit().props.onPress(); assert.equal(f.calls(), 1);
  f.props.canAct = true; f.props.item.status = 'needs_info';
  assert.equal(f.edit().props.accessibilityLabel, 'Compléter ma demande');
  f.props.item.editMode = 'add_documents';
  assert.equal(f.edit().props.accessibilityLabel, 'Ajouter un document');
  f.props.item.editMode = 'renewal'; f.props.item.status = 'completed';
  assert.equal(f.edit().props.accessibilityLabel, 'Renouveler mes documents');
  f.props.item.canEdit = false; assert.equal(f.edit(), false); f.close();
});

test('cancelled case keeps edit and explains fresh requests without repeating the automatic cancellation', () => {
  const f=fixture();
  Object.assign(f.props.item,{status:'cancelled',canCreateNew:true,customerMessage:'Annulée par le demandeur.'});
  assert.doesNotMatch(f.words(),/Message de l’équipe/);
  assert.equal(f.edit().props.accessibilityLabel,'Modifier ma demande');
  f.props.item.customerMessage='Message de suivi';
  assert.match(f.words(),/Message de suivi/);
  const {DocumentCaseProgress}=loader({'react-native':native,'./DocumentIllustration':{}})('features/pro-services/DocumentCaseProgress.tsx');
  const copy=()=>nodes(DocumentCaseProgress({item:f.props.item})).filter(n=>typeof n==='string').join(' ');
  assert.match(copy(),/Demande annulée.*Modifiez.*créez/);
  f.props.item.currentDocumentId='active';
  assert.match(copy(),/autre dossier en cours/);
  f.close();
});

test('terminal statuses do not imply completion', () => {
  const { DocumentCaseProgress } = loader({ 'react-native': native,
    './DocumentIllustration': { DocumentIllustration: 'Illustration' },
  })('features/pro-services/DocumentCaseProgress.tsx');
  for (const status of ['cancelled', 'rejected', 'unknown']) {
    const tree = nodes(DocumentCaseProgress({ item: { status } }));
    assert.equal(tree.some(n => n.props?.accessibilityLabel?.startsWith('Étape')), false);
    assert.equal(tree.filter(n => typeof n === 'string').join(' ').includes('Démarches terminées'), false);
  }
});
