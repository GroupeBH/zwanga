const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { documentFinanceState, scheduleLabel, estimatedMonthly } = loader()('features/pro-services/documentFinance.ts');
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes) : [n, ...nodes(n.props?.children)];
const text = tree => nodes(tree).filter(n => typeof n === 'string' || typeof n === 'number').join(' ');
const costList = tree => nodes(tree).find(n => n.type === 'CostList').props;
const quote = () => ({ version: 2, currency: 'USD', totalMinor: 10000, depositMinor: 1000, validUntil: '2040-01-01',
  costBreakdown: { documents: [{ code: 'carte-rose', amountMinor: 8500 }], feesMinor: 1500 },
  repaymentInstructions: 'Canal de test. Transmettre la preuve au support.',
  installments: [{ dueDate: '2040-02-01', amountMinor: 4500 }, { dueDate: '2040-03-01', amountMinor: 4500 }] });
const dossier = () => ({ status: 'processing', acceptedAt: '2039-01-01', quote: quote(), application: { documents: ['carte-rose'] },
  finances: { depositPaidMinor: 1000, fundedMinor: 9000, repaidMinor: 2000, balanceMinor: 7000,
    installments: [{ dueDate: '2040-02-01', amountMinor: 4500, remainingMinor: 2500 }, { dueDate: '2040-03-01', amountMinor: 4500, remainingMinor: 4500 }] },
  ledger: [{ id: 'a', kind: 'repayment', currency: 'USD', amountMinor: 2000, createdAt: '2039-12-01' }] });

test('financial priority distinguishes estimates, old/expired proposals, deposits, pending funding and repayments', () => {
  const item = dossier(); const at = Date.parse('2039-01-01');
  assert.equal(documentFinanceState({ ...item, quote: null }, at).kind, 'estimate');
  assert.equal(documentFinanceState({ ...item, acceptedAt: null }, at).kind, 'obsolete');
  assert.equal(documentFinanceState({ ...item, acceptedAt: null, status: 'quoted' }, at).kind, 'proposed');
  assert.equal(documentFinanceState({ ...item, acceptedAt: null, status: 'quoted' }, Date.parse('2041-01-01')).kind, 'expired');
  item.finances.depositPaidMinor = 300;
  assert.deepEqual(documentFinanceState(item, at), { kind: 'deposit', amount: 700 });
  item.finances.depositPaidMinor = 1000; item.finances.fundedMinor = 0; item.finances.balanceMinor = 0;
  assert.equal(documentFinanceState(item, at).kind, 'awaiting_funding');
});
test('partial payments, completed documents with debt, due-day boundaries and settled cash purchases are distinguished', () => {
  const item = dossier(); item.status = 'completed';
  let state = documentFinanceState(item, Date.parse('2040-02-01T23:59:00Z'));
  assert.equal(state.kind, 'repaying'); assert.equal(state.next.remainingMinor, 2500); assert.equal(state.overdue, false);
  assert.equal(documentFinanceState(item, Date.parse('2040-02-02')).overdue, true);
  item.finances.installments[0].remainingMinor = 0;
  assert.equal(documentFinanceState(item).next.dueDate, '2040-03-01');
  item.finances.balanceMinor = 0; assert.equal(documentFinanceState(item).kind, 'settled');
  item.quote.depositMinor = 10000; item.finances.depositPaidMinor = 10000; item.finances.fundedMinor = 0;
  assert.equal(documentFinanceState(item).kind, 'settled');
});
test('frequency labels respect real dates, including month ends, instead of labelling all schedules monthly', () => {
  const lines = values => values.map(dueDate => ({ dueDate, amountMinor: 100 }));
  assert.equal(scheduleLabel([]), 'Paiement en une fois');
  assert.equal(scheduleLabel(lines(['2040-01-01'])), '1 échéance');
  assert.equal(scheduleLabel(lines(['2040-01-31', '2040-02-29', '2040-03-31'])), '3 mensualités');
  assert.equal(scheduleLabel(lines(['2040-01-01', '2040-01-08'])), '2 échéances hebdomadaires');
  assert.match(scheduleLabel(lines(['2040-01-01', '2040-01-10'])), /personnalisées/);
  assert.equal(scheduleLabel(lines(['bad', '2040-01-10'])), 'Échéancier personnalisé');
});
test('monthly estimates are indicative, rounded in minor units and never calculated for incomplete prices', () => {
  const estimate = { months: 12, complete: true, financedTotal: { minMinor: 10000, maxMinor: 10000 } };
  assert.deepEqual(estimatedMonthly(estimate), { minMinor: 833, maxMinor: 834 });
  assert.equal(estimatedMonthly({ ...estimate, complete: false }), null);
  assert.equal(estimatedMonthly({ ...estimate, months: 0 }), null);
  assert.equal(estimatedMonthly({ ...estimate, financedTotal: { minMinor: -1, maxMinor: 10000 } }), null);
});

function ui() {
  const h = hookHarness(), routes = [];
  const load = loader({ react: h.react, 'react-native': { Text: 'Text', View: 'View', TouchableOpacity: 'Button', StyleSheet: { create: s => s } },
    'expo-router': { router: { push: route => routes.push(route) } }, '@expo/vector-icons': { Ionicons: 'Icon' },
    './ServiceLayout': { s: {} }, './DocumentCaseEstimate': { DocumentCaseEstimate: 'Estimate' }, './DocumentCostList': { DocumentCostList: 'CostList' } });
  const { DocumentFinanceSummary } = load('features/pro-services/DocumentFinanceSummary.tsx');
  return { render: item => h.render(() => DocumentFinanceSummary({ item, active: true })), close: h.unmount, load, routes };
}
test('financial UI shows costs, monthly amount and explicit repayment instructions before history; disclosures keep all values', () => {
  const f = ui(), item = dossier(); let tree = f.render(item);
  assert.deepEqual(costList(tree).codes, ['carte-rose']); assert.match(costList(tree).prices['carte-rose'], /85 USD/);
  assert.match(costList(tree).footer, /15 USD/);
  assert.match(text(tree), /45 USD par échéance/); assert.match(text(tree), /Canal de test/); assert.match(text(tree), /Aucun prélèvement automatique/);
  const disclosure = nodes(tree).find(n => n.props?.title === 'Voir toutes les échéances'); disclosure.props.onPress();
  tree = f.render(item); assert.match(text(tree), /reste 25 USD/); assert.match(text(tree), /reste 45 USD/);
  nodes(tree).find(n => n.props?.title === 'Voir les 1 versements').props.onPress();
  assert.match(text(f.render(item)), /Remboursement.*20 USD/); f.close();
});
test('old contracts never acquire invented line prices or a payment method and retain support access', () => {
  const f = ui(), item = dossier(); delete item.quote.costBreakdown; delete item.quote.repaymentInstructions;
  const tree = f.render(item), output = text(tree); assert.match(costList(tree).footer, /ne détaille pas les prix/); assert.match(output, /mode de versement n’est pas précisé/);
  assert.doesNotMatch(output, /85 USD/); assert.deepEqual(costList(tree).prices, {});
  const { DocumentSupportLink } = f.load('features/pro-services/DocumentSupportLink.tsx');
  for (const compact of [false, true]) {
    const link = DocumentSupportLink({ compact }); assert.equal(link.props.accessibilityLabel, 'Contacter le support Zwanga'); link.props.onPress();
  }
  assert.deepEqual(f.routes, ['/support', '/support']); f.close();
});
test('cancelled quotes and pending contracts retain historical prices without repayment prompts', () => {
  const f=ui(), item={...dossier(),status:'cancelled',acceptedAt:null,ledger:[]};
  for (const signed of [false,true]) {
    if (signed) item.quote={...item.quote,intake:{},contract:{}};
    const tree=f.render(item);
    assert.match(text(tree),signed ? /Contrat archivé/ : /Devis archivé/);
    assert.match(text(tree),/Aucun paiement attendu/);
    assert.doesNotMatch(text(tree),/Remboursement|échéances|devis à jour/);
    assert.equal(costList(tree).prices['carte-rose'],'85 USD');
  }
  f.close();
});
test('cancelled noncontractual requests do not fetch indicative prices; processing without quote still shows an estimate', () => {
  const f = ui(), item = dossier(); item.quote = null; item.acceptedAt = null; item.status = 'submitted';
  assert.ok(nodes(f.render(item)).some(n => n.type === 'Estimate'));
  item.status = 'cancelled'; assert.ok(!nodes(f.render(item)).some(n => n.type === 'Estimate'));
  assert.match(text(f.render(item)), /aucun devis accepté/); f.close();
});

test('before a quote, one price card and one priced document list replace the repeated estimates and lists', () => {
  const h = hookHarness(); let data, calls = 0;
  const load = loader({ react: h.react, 'react-native': { Text: 'Text', View: 'View', TouchableOpacity: 'Button', StyleSheet: { create: s => s } },
    './ServiceLayout': { s: {} }, './DocumentCostList': { DocumentCostList: 'CostList' },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: a => a, displayReadOptions: a => ({ skip: !a }),
      useDisplayRefetch: () => () => { calls++; } },
    '@/store/api/proServicesApi': { useGetDocumentEstimateQuery: () => ({ currentData: data, isFetching: false, isError: !data }) } });
  const { DocumentCaseEstimate } = load('features/pro-services/DocumentCaseEstimate.tsx');
  const item = { application: { documents: ['carte-rose'] } };
  const render = () => h.render(() => DocumentCaseEstimate({ item, active: true }));
  let tree = render(); assert.match(text(tree), /Estimation indisponible/);
  assert.equal(costList(tree).footer, undefined, 'no price is invented');
  nodes(tree).find(n => n.props?.accessibilityLabel === 'Réessayer l’estimation').props.onPress(); assert.equal(calls, 1);
  const price = { minMinor: 12000, maxMinor: 12000 };
  data = { documents: ['carte-rose'], missingCodes: [], complete: true, months: 12, knownDocuments: price, financedTotal: price,
    items: [{ code: 'carte-rose', label: 'Carte rose', price }] };
  tree = render(); assert.match(text(tree), /120,00 USD/); assert.match(text(tree), /10,00 USD.*par mois/);
  assert.match(costList(tree).prices['carte-rose'], /120,00 USD/);
  assert.equal(text(tree).split('devis à accepter').length - 1, 1); h.unmount();
});
