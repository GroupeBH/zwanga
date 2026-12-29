// Offline checks for admission to the document wizard, with synthetic HTTP 200 payloads.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { hookHarness } = require('../../tests/helpers/hookHarness.cjs');

const services = [{ code: 'documents', availability: 'open', documentOptions: [] }];
const empty = { request: null };
const cases = [
  ['No existing request', services, empty, 'Form'],
  ['Existing request', services, { request: { id: 'test' } }, '/services/test'],
  ['Wrapped catalogue', { items: services }, empty, 'Réessayer'],
  ['Null catalogue item', [null], empty, 'Réessayer'],
  ['Missing request key', services, {}, 'Réessayer'],
  ['Missing request ID', services, { request: {} }, 'Réessayer'],
];

function render(data, currentData) {
  const h = hookHarness();
  let route;
  const Screen = loader({
    react: h.react,
    'react-native': { ActivityIndicator: 'Spinner', Text: 'Text', View: 'View' },
    'expo-router': { router: { replace: value => { route = value; } }, useLocalSearchParams: () => ({ service: 'documents' }) },
    '@/features/pro-services/ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} },
    '@/features/pro-services/ServiceRequestForm': { ServiceRequestForm: 'Form' },
    '@/store/hooks': { useAppSelector: () => ({ id: 'owner' }) },
    '@/store/selectors': { selectUser: () => {} },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/store/api/proServicesApi': {
      useGetProOfferingsQuery: () => ({ data }),
      useGetCurrentDocumentCaseQuery: () => ({ currentData }),
    },
  })('app/services/new.tsx').default;
  const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : n ? [n, ...nodes(n.props?.children)] : [];
  try {
    const tree = nodes(h.render(Screen));
    const follow = tree.find(n => n.type === 'Button' && n.props.title === 'Suivre ma demande');
    if (!route && follow && !follow.props.disabled) follow.props.onPress();
    return route || (tree.some(n => n.type === 'Form') ? 'Form' :
      tree.find(n => n.type === 'Button')?.props.title || 'No action');
  } finally { h.unmount(); }
}

for (const [label, catalogue, current, expected] of cases) {
  test(label, t => {
    let observed;
    try { observed = render(catalogue, current); }
    catch (e) {
      if (!(e instanceof TypeError)) throw e;
      observed = e.message;
    }
    t.diagnostic(JSON.stringify({ observed, expected }));
    assert.equal(observed, expected);
  });
}

// A single runtime keeps the module queue, even across independent screens.
for (const stall of [false, true]) {
  test('SecureStore first read ' + (stall ? 'stalls' : 'returns'), async t => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100_000 });
    const flush = () => new Promise(resolve => setImmediate(resolve));
    const requests = [];
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const first = hookHarness(), second = hookHarness();
    let active = first;
    const react = Object.fromEntries(Object.keys(first.react).map(name => [name, (...args) => active.react[name](...args)]));
    const { useDocumentAutosave } = loader({
      react,
      'expo-secure-store': {
        async getItemAsync(key) {
          requests.push(key);
          if (requests.length === 1 && stall) await gate;
          return null;
        },
      },
    })('features/pro-services/useDocumentAutosave.ts');
    const form = { documents: [] };
    const restore = () => {};
    const open = owner => active.render(() => useDocumentAutosave(owner, services[0], undefined, undefined, form, restore, false));
    open('first');
    await flush();
    t.mock.timers.tick(3000);
    await flush();
    const firstLoading = open('first').loading;
    first.unmount();
    active = second;
    open('second');
    await flush();
    t.mock.timers.tick(60_000);
    await flush();
    const secondLoading = open('second').loading;
    const started = requests.length;
    release();
    await flush();
    const afterRelease = open('second').loading;
    second.unmount();
    t.diagnostic(JSON.stringify({ firstLoading, secondLoading, started, afterRelease }));
    assert.equal(afterRelease, false);
    assert.equal(started, 2);
    assert.deepEqual([firstLoading, secondLoading], [false, false]);
  });
}
