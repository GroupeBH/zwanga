// Offline diagnostic. Run separately from the release gate. No HTTP, device, secrets or persistent state.
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { hookHarness } = require('../../tests/helpers/hookHarness.cjs');
const { priceSelection } = loader()('features/pro-services/documentIntake.ts');
const tick = () => new Promise(resolve => setImmediate(resolve));
const digest = '0'.repeat(64);
const valid = { digest, sections: [{ title: 'Exemple', body: 'Contenu factice' }] };

function renderContract(contract) {
  const hooks = hookHarness();
  try {
    const { ContractSteps } = loader({
      react: hooks.react, 'expo-router': {}, '@expo/vector-icons': { Ionicons: 'Icon' },
      'react-native': { Keyboard: { dismiss() {} }, Text: 'Text', View: 'View', TextInput: 'Input', TouchableOpacity: 'Press' },
      '@/hooks/useAppIsActive': {}, '@/hooks/useDisplayReads': {},
      '@/features/pro-services/ServiceLayout': { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} },
      '@/features/pro-services/DocumentSupportLink': { DocumentSupportLink: 'Help' },
      '@/store/api/proServicesApi': {
        usePreviewDocumentContractMutation: () => [], useAcceptProQuoteMutation: () => [],
      },
    })('app/services/document-contract.tsx');
    const item = { id: 'test', application: { fullName: 'Test', documents: ['test'], phone: '' },
      awaitingSignatures: true, status: 'quoted', quote: { version: 1, contract, contractOffer: {} } };
    return hooks.render(() => ContractSteps({ item, ready: true, unavailable: false, refresh() {} }));
  } finally { hooks.unmount(); }
}

function renderMember(rating) {
  const hooks = hookHarness();
  try {
    const { PublicMemberContent } = loader({
      react: hooks.react, 'expo-router': { useRouter: () => ({}) }, '@expo/vector-icons': { Ionicons: 'Icon' },
      'react-native': { Text: 'Text', View: 'View', TouchableOpacity: 'Button', StyleSheet: { create: x => x } },
      'react-native-safe-area-context': { SafeAreaView: 'SafeArea' },
      '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
      '@/hooks/useDisplayReads': { displayReadOptions: () => ({}), useDisplayRefetch: () => () => {} },
      '@/store/hooks': { useAppSelector: () => true }, '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
      '@/store/api/publicMemberApi': { useGetPublicMemberQuery: () => ({ currentData: {
        id: 'test', firstName: 'Test', lastName: '', role: 'passenger', averageRating: rating, totalRatings: 1,
      } }) },
      '@/hooks/navigation/useTripContactMessaging': { useContactMessaging: () => ({}) },
    })('app/public-profile/[id].tsx');
    return hooks.render(() => PublicMemberContent({ id: 'test', viewerId: 'viewer', session: 1 }));
  } finally { hooks.unmount(); }
}

async function locationProbe() {
  let registrations = 0, removals = 0;
  const handles = [];
  const { requestCurrentLocation } = loader({ 'expo-location': {
    Accuracy: { High: 4 }, getLastKnownPositionAsync: async () => null,
    watchPositionAsync: () => {
      registrations++;
      return new Promise(resolve => { handles.push(() => resolve({ remove() { removals++; } })); });
    },
  } })('services/currentLocationRequest.ts');
  const read = controller => requestCurrentLocation(false, controller.signal, { fallback: false });
  const first = new AbortController(), pending = read(first);
  await tick();
  first.abort();
  await pending;
  // Simulate a provider that never returns the subscription handle until after retries.
  let retriesReturningNull = 0;
  for (let i = 0; i < 3; i++) {
    const retry = new AbortController(), result = read(retry);
    const early = await Promise.race([result, tick().then(() => 'pending')]);
    if (early === null) retriesReturningNull++;
    retry.abort();
    await result;
  }
  const beforeLateHandle = registrations;
  for (const finish of handles.splice(0)) finish();
  await tick();
  const last = new AbortController(), recovery = read(last);
  await tick();
  last.abort();
  for (const finish of handles.splice(0)) finish();
  await recovery;
  await tick();
  return { retriesReturningNull, beforeLateHandle, afterLateHandle: registrations, removals };
}

function check(label, action) {
  try {
    const output = action();
    console.log(label, output === null ? 'rejected' : 'no exception');
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    console.log(label, error.name, error.message);
  }
}

async function audit() {
  const app = { documents: ['test'], documentVehicleType: 'moto' };
  const policy = { version: 'test', dossierRateBps: 0, creditRateBps: 0, taxRateBps: 0,
    prices: [{ vehicle: 'moto', code: 'test', amountMinor: 1000, pieces: ['Test'] }] };
  // Run controls outside the catch to distinguish broken mocks from malformed responses.
  renderContract(valid);
  renderMember(4.5);
  if (priceSelection(policy, app)?.total !== 1000) throw Error('Invalid control');
  console.log('Controls passed');
  check('contract.missingDigest', () => renderContract({ sections: valid.sections }));
  check('contract.nullBody', () => renderContract({ digest, sections: [{ title: 'Test', body: null }] }));
  check('contract.noSections', () => renderContract({ digest }));
  check('member.stringRating', () => renderMember('4.5'));
  check('intake.noPrices', () => priceSelection({ ...policy, prices: undefined }, app));
  const corrupt = priceSelection({ ...policy, creditRateBps: undefined }, app);
  console.log('intake.invalidTotalAccepted', !!corrupt && !Number.isFinite(corrupt.total));
  console.log('location', await locationProbe());
}
audit().catch(error => { console.error(error); process.exitCode = 1; });
