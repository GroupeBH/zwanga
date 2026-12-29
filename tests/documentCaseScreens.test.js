const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const offering = { code: 'documents', availability: 'open', documentOptions: [] };
const native = { ActivityIndicator: 'Spinner', Text: 'Text', View: 'View' };
const layout = { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} };
const form = { ServiceRequestForm: 'Form' };
function nodes(tree) {
  if (tree == null || typeof tree === 'boolean') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}

test('new document screen never creates before the existing dossier check has completed', t => {
  const harness = hookHarness();
  t.after(() => harness.unmount());
  let catalogue = { data: [offering], isSuccess:true, requestId:'previous-catalogue' };
  let current = { isSuccess:true, requestId:'previous-request', currentData: { request: {id:'stale'} } };
  const routes = [];
  const Screen = loader({
    react: harness.react,
    'react-native': native,
    'expo-router': { router: { replace: value => routes.push(value) }, useLocalSearchParams: () => ({ service: 'documents' }) },
    '@/features/pro-services/ServiceLayout': layout,
    '@/features/pro-services/ServiceRequestForm': form,
    '@/store/hooks': { useAppSelector: () => ({ id: 'owner' }) },
    '@/store/selectors': { selectUser: () => {} },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/store/api/proServicesApi': {
      useGetProOfferingsQuery: (_, options) => {
        assert.equal(options.refetchOnMountOrArgChange, true);
        return catalogue;
      },
      useGetCurrentDocumentCaseQuery: () => current,
    },
  })('app/services/new.tsx').default;
  const render = () => harness.render(Screen);
  assert.equal(nodes(render()).some(node => node.type === 'Form'), false);
  assert.deepEqual(routes, []);
  current = { isFetching: true, currentData: { request: null } };
  assert.equal(nodes(render()).some(node => node.type === 'Form'), false);
  current = { isError: true };
  assert.equal(nodes(render()).some(node => node.type === 'Form'), false);
  current = { currentData: { request: { id: 'existing', status: 'completed', canEdit: true } } };
  const tree = nodes(render());
  assert.equal(tree.some(node => node.type === 'Form'), false);
  const button = tree.find(node => node.type === 'Button');
  assert.equal(button.props.title, 'Suivre ma demande');
  button.props.onPress();
  assert.equal(routes[0], '/services/existing');
  current = { currentData: { request: null } };
  assert.notEqual(render().type, 'Form');
  catalogue = {data:[offering], isFetching:true};
  assert.notEqual(render().type, 'Form');
  catalogue = {data:[offering], isError:true};
  assert.notEqual(render().type, 'Form');
  const published = {...offering, intake:{version:'fresh'}};
  catalogue = {data:[published],isSuccess:true,requestId:'current-catalogue'};
  assert.equal(render().props.offering, published);
  catalogue = {data:[offering]};
  assert.equal(render().props.offering, published);
  const archived = {id:'old',createdAt:'2026-12-12T10:00:00Z'};
  current = { currentData: { request:null, cancelledRequest:archived } };
  const fresh = render();
  assert.equal(fresh.type,'Form');
  assert.equal(fresh.props.cancelledRequest,archived);
  assert.equal(fresh.props.currentDocumentId,undefined);
  assert.equal(fresh.props.existing,undefined);
  assert.equal(fresh.props.initial.documents,undefined);
  assert.ok(!routes.includes('/services/old'));
});

test('editing retains its original snapshot while the server refreshes, and never uses another dossier', t => {
  const harness = hookHarness();
  t.after(() => harness.unmount());
  let id = 'existing';
  const first = { id, serviceCode: 'documents', canEdit: true, updatedAt: 'first', application: {} };
  let result = { currentData: first, isFetching: true };
  let catalogue = { data: [offering], isFetching: true };
  const Screen = loader({
    react: harness.react, 'react-native': native,
    'expo-router': { router: {}, useLocalSearchParams: () => ({ id }) },
    '@/store/hooks': { useAppSelector: () => ({ id: 'owner' }) }, '@/store/selectors': { selectUser: () => {} },
    '@/features/pro-services/ServiceLayout': layout,
    '@/features/pro-services/ServiceRequestForm': form,
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/store/api/proServicesApi': {
      useGetProOfferingsQuery: () => catalogue,
      useGetProCaseQuery: () => result,
    },
  })('app/services/edit.tsx').default;
  const render = () => harness.render(Screen);
  assert.notEqual(render().type, 'Form');
  result.isFetching = false;
  render();
  assert.notEqual(render().type, 'Form');
  const published = { ...offering, intake: { version: '1' } };
  catalogue = { data: [published], isFetching: false };
  render();
  assert.equal(render().props.existing, first);
  assert.equal(render().props.offering, published);
  catalogue = { data: [{ ...offering, intake: { version: '2' } }] };
  result = { currentData: { ...first, updatedAt: 'newer' }, isFetching: true };
  assert.equal(render().props.existing, first);
  result.isFetching = false;
  render();
  assert.equal(render().props.existing, first);
  assert.equal(render().props.offering, published);
  id = 'another';
  assert.notEqual(render().type, 'Form');
});
