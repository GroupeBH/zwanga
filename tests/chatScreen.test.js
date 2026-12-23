const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const native = {
  Text: 'Text', View: 'View', TouchableOpacity: 'Button', TextInput: 'Input', FlatList: 'List',
  RefreshControl: 'Refresh', ActivityIndicator: 'Loading', KeyboardAvoidingView: 'KeyboardAvoidingView',
  StyleSheet: { create: value => value }, Platform: { OS: 'ios' },
  Keyboard: { dismiss() {}, isVisible: () => false, addListener: () => ({ remove() {} }) },
  BackHandler: { addEventListener: () => ({ remove() {} }) },
};
const msg = (id, time, senderId = 'me') => ({ id, createdAt: time, senderId, content: `Message ${id}` });
function nodes(element) {
  if (Array.isArray(element)) return element.flatMap(nodes);
  if (!React.isValidElement(element)) return [];
  return [element, ...nodes(element.props.children)];
}

const flattenStyle = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

test('long messages use a measured outer width, without nested percentage or text truncation', () => {
  const hooks = hookHarness();
  let windowWidth = 390, fontScale = 1;
  const load = loader({ react: { ...hooks.react, memo: React.memo },
    'react-native': { ...native, useWindowDimensions: () => ({ width: windowWidth, fontScale }) },
    '@expo/vector-icons': { Ionicons: 'Icon' } });
  const { ChatMessageList } = load('components/chat/ChatMessageList.tsx');
  const content = 'Bonjour, je vous attends devant la pharmacie.\nEntrée à droite, merci ! 🙂 '.repeat(6).slice(0, 500);
  const message = { ...msg('long', '2026-12-15T12:00:00Z'), content };
  const props = { messages: [message], userId: 'me', onMessageActions() {}, onRefresh() {} };
  const render = () => hooks.render(() => ChatMessageList.type(props));
  const inspect = list => {
    const row = nodes(list.props.renderItem({ item: list.props.data[0] }));
    const bubble = row.find(node => node.type === 'Button');
    const text = row.find(node => node.type === 'Text' && node.props.children === content);
    const width = flattenStyle(bubble.props.style).maxWidth;
    assert.equal(typeof width, 'number');
    assert.equal(text.props.numberOfLines, undefined);
    assert.equal(flattenStyle(text.props.style).height, undefined);
    assert.equal(row.some(node => String(flattenStyle(node.props.style).maxWidth).includes('%')), false);
    return width;
  };
  const initial = inspect(render());
  assert.ok(initial >= 300 && initial < 358);
  render().props.onLayout({ nativeEvent: { layout: { width: 320 } } });
  const narrow = inspect(render());
  assert.ok(narrow >= 240 && narrow < 288);
  fontScale = 2;
  assert.ok(inspect(render()) > narrow, 'large fonts get more available line width');
  windowWidth = 900;
  render().props.onLayout({ nativeEvent: { layout: { width: 900 } } });
  assert.ok(inspect(render()) <= 600, 'tablet lines stay readable');
  hooks.unmount();
});

test('message list preserves chronological grouping, deduplication and own-message actions', () => {
  const hooks = hookHarness(), actions = [];
  const load = loader({ react: { ...hooks.react, memo: React.memo }, 'react-native': native,
    '@expo/vector-icons': { Ionicons: 'Icon' } });
  const { ChatMessageList } = load('components/chat/ChatMessageList.tsx');
  const a = msg('a', '2026-09-16T10:00:00Z'), b = msg('b', '2026-09-17T11:00:00Z', 'other');
  const props = { messages: [b, a, { ...a }], userId: 'me', loading: false, refreshing: false,
    onRefresh() {}, onMessageActions: message => actions.push(message) };
  const render = () => hooks.render(() => ChatMessageList.type(props));
  const first = render();
  assert.equal(first.type, 'List');
  assert.equal(first.props.inverted, true);
  assert.equal(first.props.removeClippedSubviews, false);
  assert.equal(first.props.windowSize, 7);
  assert.deepEqual(first.props.data.map(row => row.kind), ['message', 'date', 'message', 'date']);
  assert.deepEqual(first.props.data.filter(row => row.kind === 'message').map(row => row.id), ['b', 'a']);
  for (const item of first.props.data) {
    nodes(first.props.renderItem({ item })).filter(node => node.type === 'Button').forEach(node => node.props.onLongPress());
  }
  assert.deepEqual(actions.map(message => message.id), ['a']);
  const second = render();
  assert.equal(second.props.data, first.props.data);
  assert.equal(second.props.renderItem, first.props.renderItem);
  assert.equal(second.props.maintainVisibleContentPosition, first.props.maintainVisibleContentPosition);
  hooks.unmount();
});

function screenFixture() {
  const hooks = hookHarness(), queryCalls = [], socketCalls = [];
  let active = true, editing = false;
  const dialogs = [];
  const router = { canGoBack: () => true, back() {}, replace() {} };
  const dispatch = () => {};
  const read = () => ({ unwrap: async () => ({}) });
  const messages = [msg('a', '2026-09-17T10:00:00Z')];
  const messagePages = { pages: [{ data: messages, nextCursor: null }], pageParams: [null] };
  const fetchNextPage = () => {};
  const conversation = { id: 'chat', bookingId: 'booking', participants: [] };
  const refetch = async () => {};
  const showDialog = value => dialogs.push(value);
  const load = loader({ react: { ...hooks.react, memo: React.memo }, 'react-native': native,
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => ({ id: 'chat' }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea', useSafeAreaInsets: () => ({ bottom: 34 }) },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => active },
    '@/components/ui/DialogProvider': { useDialog: () => ({ showDialog }) },
    '@/store/hooks': { useAppDispatch: () => dispatch, useAppSelector: () => ({ id: 'me' }) },
    '@/store/selectors': { selectUser() {} },
    '@/services/analytics': { trackEvent() {} }, '@/utils/phoneHelpers': { openWhatsApp() {} },
    '@/services/chatSocket': { chatSocket: {
      subscribeToReconnect: () => () => {},
      subscribeToMessages: () => { socketCalls.push('subscribe'); return () => socketCalls.push('unsubscribe'); },
      joinBookingRoom: async () => {}, leaveBookingRoom: async () => {},
    } },
    '@/store/api/baseApi': { baseApi: { util: { invalidateTags: tags => ({ refresh: tags }) } } },
    '@/store/api/messageApi': {
      useGetConversationQuery: (_args, options) => { queryCalls.push(options); return { data: conversation, refetch }; },
      useGetConversationMessagePagesInfiniteQuery: (_args, options) => {
        queryCalls.push(options);
        return { data: messagePages, refetch, hasNextPage: false, isFetchingNextPage: false, fetchNextPage };
      },
      useSendConversationMessageMutation: () => [read, { isLoading: false }],
      useEditConversationMessageMutation: () => [read, { isLoading: editing }], useDeleteConversationMessageMutation: () => [read],
      useMarkConversationAsReadMutation: () => [read],
    },
  });
  const { default: ChatScreen } = load('app/chat/[id].tsx');
  const { ChatMessageList } = load('components/chat/ChatMessageList.tsx');
  return { hooks, queryCalls, socketCalls, ChatMessageList, dialogs, setActive: value => { active = value; },
    setEditing: value => { editing = value; },
    render: () => nodes(hooks.render(ChatScreen)) };
}

test('conversation has a wide multiline composer, truthful header and only actionable buttons', () => {
  const app = screenFixture(), tree = app.render();
  const input = tree.find(node => node.type === 'Input');
  assert.equal(input.props.multiline, true);
  assert.equal(input.props.scrollEnabled, true);
  assert.equal(input.props.maxLength, 500);
  assert.ok(flattenStyle(input.props.style).maxHeight >= 120);
  assert.ok(!tree.some(node => node.props.children === 'En ligne'));
  assert.deepEqual(tree.find(node => node.type === 'SafeArea').props.edges, ['top', 'left', 'right']);
  for (const button of tree.filter(node => node.type === 'Button')) {
    assert.equal(typeof button.props.onPress, 'function');
    assert.equal(button.props.accessibilityRole, 'button');
    assert.ok(button.props.accessibilityLabel);
    assert.ok(flattenStyle(button.props.style).width >= 44);
  }
  const send = () => app.render().find(node => node.props.accessibilityLabel === 'Envoyer le message');
  assert.equal(send().props.disabled, true);
  input.props.onChangeText('Un message de plusieurs mots\nAvec une deuxième ligne.');
  assert.equal(send().props.disabled, false);
  input.props.onChangeText('a'.repeat(500));
  assert.ok(app.render().some(node => JSON.stringify(node.props.children) === '[500,"/500"]'));
  app.hooks.unmount();
});

test('editing is visible, cancellable, and cannot be cancelled or sent twice during mutation', () => {
  const app = screenFixture();
  app.render().find(node => node.type === app.ChatMessageList).props.onMessageActions(msg('edit', '2026-12-15T12:00:00Z'));
  app.dialogs[0].actions.find(action => action.label === 'Modifier').onPress();
  const button = label => app.render().find(node => node.props.accessibilityLabel === label);
  assert.equal(button('Enregistrer la modification').props.disabled, false);
  assert.equal(button('Annuler la modification').props.disabled, false);
  app.setEditing(true);
  assert.equal(button('Enregistrer la modification').props.accessibilityState.busy, true);
  assert.equal(button('Annuler la modification').props.disabled, true);
  assert.equal(app.render().find(node => node.type === 'Input').props.editable, false);
  app.setEditing(false);
  button('Annuler la modification').props.onPress();
  assert.equal(button('Enregistrer la modification'), undefined);
  assert.equal(app.render().find(node => node.type === 'Input').props.value, '');
  app.hooks.unmount();
});

test('typing a draft leaves memoized list props stable; back detaches it and stops reads/socket', () => {
  const app = screenFixture();
  const first = app.render().find(node => node.type === app.ChatMessageList);
  const textInput = app.render().find(node => node.type === 'Input');
  textInput.props.onChangeText('Bonjour');
  const secondNodes = app.render(), second = secondNodes.find(node => node.type === app.ChatMessageList);
  for (const key of Object.keys(first.props)) assert.equal(second.props[key], first.props[key], key);
  secondNodes.find(node => node.props.accessibilityLabel === 'Retour aux conversations').props.onPress();
  const leaving = app.render();
  assert.equal(leaving.some(node => node.type === app.ChatMessageList), false);
  assert.equal(leaving.find(node => node.type === 'KeyboardAvoidingView').props.enabled, false);
  assert.equal(leaving.find(node => node.type === 'Input').props.editable, false);
  assert.ok(app.queryCalls.slice(-2).every(options => options.skip));
  assert.deepEqual(app.socketCalls, ['subscribe', 'unsubscribe']);
  app.hooks.unmount();
});

test('moving chat to background stops its work and resumes a single subscription on foreground', () => {
  const app = screenFixture(); app.render();
  app.setActive(false);
  assert.equal(app.render().some(node => node.type === app.ChatMessageList), false);
  assert.ok(app.queryCalls.slice(-2).every(options => options.skip));
  app.setActive(true); app.render();
  assert.deepEqual(app.socketCalls, ['subscribe', 'unsubscribe', 'subscribe']);
  app.hooks.unmount();
  assert.deepEqual(app.socketCalls, ['subscribe', 'unsubscribe', 'subscribe', 'unsubscribe']);
});
