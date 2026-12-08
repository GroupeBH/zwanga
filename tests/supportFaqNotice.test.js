const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

function fixture() {
  const hooks = hookHarness(), faq = { data: { data: [] }, isFetching: false, isError: false };
  const load = loader({
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    react: { ...hooks.react, useDeferredValue: value => value },
    '@react-native-async-storage/async-storage': { getItem: async () => null },
    '@/store/api/supportApi': {
      useGetSupportConfigQuery: () => ({ isFetching: false }),
      useGetSupportFaqQuery: () => faq,
      useGetMySupportTicketsQuery: () => ({ data: { data: [] } }),
      useCreateSupportTicketMutation: () => [() => { throw Error('No ticket write allowed'); }, { isLoading: false }],
    },
  });
  const { useSupportData } = load('hooks/support/useSupportData.ts');
  return { hooks, faq, render: () => hooks.render(useSupportData) };
}

test('HTTP success with empty FAQ keeps local answers without announcing a service failure', () => {
  const app = fixture(), state = app.render();
  assert.ok(state.filteredFaqEntries.length);
  assert.equal(state.faqStatusNotice.warning, false);
  assert.match(state.faqStatusNotice.message, /intégrées/);
  assert.doesNotMatch(state.faqStatusNotice.message, /indisponible|connexion|impossible/i);
  app.hooks.unmount();
});

test('loading, failure, recovery and cached remote answers have distinct status', () => {
  const app = fixture();
  app.faq.data = undefined; app.faq.isFetching = true;
  assert.equal(app.render().faqStatusNotice.warning, false);
  assert.match(app.render().faqStatusNotice.message, /met à jour/);
  app.faq.isFetching = false; app.faq.isError = true;
  assert.equal(app.render().faqStatusNotice.warning, true);
  assert.ok(app.render().filteredFaqEntries.length);
  const remote = { id: 'remote', question: 'Question test', answer: 'Réponse test', category: 'general' };
  app.faq.data = { data: [remote] };
  assert.deepEqual(app.render().filteredFaqEntries, [remote]);
  app.faq.isError = false;
  assert.equal(app.render().faqStatusNotice, null);
  app.hooks.unmount();
});
