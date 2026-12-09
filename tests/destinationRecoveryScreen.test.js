const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { destinationRecoveryError } = loader()('features/destination-change/destinationRecoveryError.ts');
const unavailableEndpoint = { status: 404, data: { code: 'RESOURCE_NOT_FOUND',
  message: 'Cannot GET /api/v1/bookings/private-booking-id/destination-change/recovery' } };

test('a missing server endpoint is not presented as a missing booking and leaks no URL or identifier', () => {
  const result = destinationRecoveryError(unavailableEndpoint);
  assert.equal(result.title, 'Service pas encore disponible'); assert.equal(result.retry, true);
  assert.doesNotMatch(JSON.stringify(result), /private-booking-id|\/api|Cannot GET/);
  assert.notEqual(result.title, destinationRecoveryError({ status: 404, data: { message: 'Réservation introuvable.' } }).title);
});

for (const [status, title, retry] of [
  ['FETCH_ERROR', 'Connexion indisponible', true], ['TIMEOUT_ERROR', 'Connexion indisponible', true],
  [401, 'Accès à vérifier', false], [403, 'Accès à vérifier', false],
  [400, 'Course indisponible', false], [404, 'Course indisponible', false], [410, 'Course indisponible', false],
  [409, 'La situation a changé', true], [429, 'Patientez un instant', true],
  [500, 'Service momentanément indisponible', true], [503, 'Service momentanément indisponible', true],
]) test(`recovery screen classifies ${status} without displaying technical server data`, () => {
  const result = destinationRecoveryError({ status, data: { message: 'SELECT private_data; database credentials' } });
  assert.equal(result.title, title); assert.equal(result.retry, retry);
  assert.doesNotMatch(JSON.stringify(result), /SELECT|private_data|credentials/);
});

const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all)
  : [node, ...all(node.props?.children)];
const words = node => node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(words).join('')
  : typeof node === 'object' ? words(node.props?.children) : String(node);
const button = (tree, label) => all(tree).find(node => node.type === 'Button' && words(node) === label);
function fixture() {
  const calls = [];
  let id = 'booking';
  const model = { read: { isError: true, error: unavailableEndpoint, isFetching: false, refetch: () => calls.push('retry') },
    busy: false, error: null, safe: false, data: undefined, quote: null };
  const { default: Screen } = loader({
    'expo-router': { useLocalSearchParams: () => ({ id }), useRouter: () => ({ back: () => calls.push('back') }) },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'Scroll', ActivityIndicator: 'Spinner',
      StyleSheet: { create: value => value } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea' }, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/hooks/destination-change/useDestinationRecovery': { useDestinationRecovery: () => model },
  })('app/booking/change-driver/[id].tsx');
  return { calls, model, render: () => Screen(), invalidId: () => { id = undefined; } };
}

test('error screen provides only a read-only retry and a return to the ride, never a stale exit or search', () => {
  const f = fixture(); f.model.data = { canSearch: true }; f.model.quote = { amount: 1000 }; f.model.safe = true;
  const tree = f.render(); assert.match(words(tree), /mise à jour du serveur/);
  assert.equal(button(tree, 'Confirmer ma sortie'), undefined);
  assert.equal(button(tree, 'Chercher un autre conducteur'), undefined);
  button(tree, 'Réessayer').props.onPress(); button(tree, 'Revenir à la course').props.onPress();
  assert.deepEqual(f.calls, ['retry', 'back']);
});

test('retry is disabled during verification and invalid links never call a skipped query', () => {
  const f = fixture(); f.model.read.isFetching = true;
  assert.equal(button(f.render(), 'Vérification…').props.disabled, true);
  f.invalidId(); f.model.read.isError = false;
  const tree = f.render(); assert.match(words(tree), /Course indisponible/);
  assert.equal(button(tree, 'Réessayer'), undefined);
  assert.equal(all(tree).some(node => node.type === 'Spinner'), false);
  assert.ok(button(tree, 'Revenir à la course'));
});

test('successful verification restores the choices without submitting or opening another screen', () => {
  const f = fixture(); f.model.read.isError = false;
  f.model.data = { destination: 'Nouvelle destination', mode: null, exited: false, canSearch: false };
  const tree = f.render(); assert.ok(button(tree, 'Demander un arrêt au conducteur'));
  assert.ok(button(tree, 'Je suis descendu, chercher un autre conducteur'));
  assert.equal(button(tree, 'Réessayer'), undefined); assert.deepEqual(f.calls, []);
});

test('an already paid descent offers the next journey, not another stop or safety declaration', () => {
  const f = fixture(); f.model.read.isError = false;
  f.model.data = { destination: 'Nouvelle destination', mode: null, exited: true, canSearch: false, amountDue: 0 };
  f.model.chooseMode = mode => f.calls.push(mode);
  const tree = f.render(); assert.ok(button(tree, 'Préparer la nouvelle course'));
  assert.equal(button(tree, 'Demander un arrêt au conducteur'), undefined);
  assert.equal(button(tree, 'Je suis descendu, chercher un autre conducteur'), undefined);
  assert.deepEqual(f.calls, []); button(tree, 'Préparer la nouvelle course').props.onPress();
  assert.deepEqual(f.calls, ['driver_stop']);
  f.model.data.amountDue = 2000; assert.equal(button(f.render(), 'Préparer la nouvelle course'), undefined);
});
