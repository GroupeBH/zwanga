const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)];
const native = { Text: 'Text', View: 'View', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: s => s } };
const pack = { code: 'moto', version: 1, name: 'Moto', totalMinor: 55381, installments: [...Array(11).fill(4615), 4616],
  capitalMinor: 39389, dossierFeeMinor: 3939, creditFeeMinor: 9847, taxMinor: 2206, roundingMinor: 0,
  dossierRateBps: 1000, creditRateBps: 2500, taxRateBps: 1600, exchangeRateMinor: 230000,
  documents: [{ code: 'permis', label: 'Permis', note: 'Tarif à confirmer.' }] };

test('summary announces an estimate, exact last installment and no immediate commitment', () => {
  const hooks = hookHarness();
  const { DocumentPackSummary } = loader({ react: hooks.react, 'react-native': native, './ServiceLayout': { s: {} } })('features/pro-services/DocumentPackSummary.tsx');
  let tree = nodes(hooks.render(() => DocumentPackSummary({ pack })));
  const text = tree.filter(n => typeof n === 'string').join(' ');
  assert.match(text, /Estimation/); assert.match(text, /553,81/); assert.match(text, /46,16/); assert.match(text, /devis définitif/);
  tree.find(n => n.props?.onPress).props.onPress();
  tree = nodes(hooks.render(() => DocumentPackSummary({ pack })));
  assert.match(tree.filter(n => typeof n === 'string').join(' '), /pas un taux annuel effectif/);
  assert.equal(tree.find(n => n.props?.onPress).props.accessibilityState.expanded, true);
  const historical = nodes(hooks.render(() => DocumentPackSummary({ pack, historical: true }))).filter(n => typeof n === 'string').join(' ');
  assert.match(historical, /pas une échéance à payer/);
});

test('picker pauses offline/background, has no polling and keeps the selected estimate during errors', () => {
  let online = true, state = { currentData: { items: [pack] } };
  const reads = [], choices = [], retries = [];
  const { DocumentPackPicker } = loader({ 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: active => online && active,
      displayReadOptions: enabled => ({ skip: !enabled, pollingInterval: 0 }) },
    '@/store/api/proServicesApi': { useGetDocumentPacksQuery: (_, options) => { reads.push(options); return { ...state, refetch: () => retries.push(true) }; } },
    './DocumentPackSummary': { DocumentPackSummary: 'Summary', packAmount: n => String(n) },
    './ServiceLayout': { ServiceButton: 'Action', s: {} },
  })('features/pro-services/DocumentPackPicker.tsx');
  const controller = { form: { documentPack: { code: 'moto', version: 1 }, documentPackEstimate: pack }, locked: false, choosePack: value => choices.push(value) };
  const render = active => nodes(DocumentPackPicker({ controller, active }));
  render(true).find(n => n.props?.accessibilityRole === 'radio').props.onPress(); assert.deepEqual(choices, [pack]);
  assert.deepEqual(reads.at(-1), { skip: false, pollingInterval: 0 });
  online = false;
  const radio = render(true).find(n => n.props?.accessibilityRole === 'radio'); assert.equal(radio.props.disabled, true);
  radio.props.onPress(); assert.equal(choices.length, 1); assert.equal(reads.at(-1).skip, true);
  online = true; render(false); assert.equal(reads.at(-1).skip, true);
  state = { isError: true };
  const failed = render(true); assert.ok(failed.includes('Sélection conservée : '));
  assert.ok(failed.includes('Moto'));
  assert.ok(failed.find(n => n.props?.accessibilityLabel === 'Choisir mes documents'));
  failed.find(n => n.props?.title === 'Réessayer les packs').props.onPress(); assert.equal(retries.length, 1);
  controller.additionsOnly = true; assert.equal(render(true).length, 0); assert.equal(reads.at(-1).skip, true);
});
