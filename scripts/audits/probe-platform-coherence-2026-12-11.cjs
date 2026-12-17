/* global __dirname */
// Diagnostic only. Real policy/service methods, synthetic objects, no database or network.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..');
const backendRoot = path.resolve(root, '../zwanga-backend');
const backend = createRequire(path.join(backendRoot, 'package.json'));
const network = backend('./test/load/isolation.cjs').restrictConnections([]);
backend('ts-node').register({ transpileOnly: true, project: path.join(backendRoot, 'tsconfig.json') });
backend('reflect-metadata');
const load = name => backend(path.join(backendRoot, 'src', name));
const { ProServiceStore } = load('pro-services/pro-service.store.ts');
const { ProServiceWorkflow } = load('pro-services/pro-service.workflow.ts');
const { BookingStatus } = load('bookings/entities/booking.entity.ts');
const ts = require('typescript');

const application = { fullName: 'Synthetic Applicant', phone: '+0000000000', vehicleDescription: '', plate: '',
  documents: ['assurance-auto'], description: '', documentVehicleType: 'moto' };
function fixture(status) {
  const committed = ['accepted', 'completed'].includes(status);
  const item = { id: 'synthetic-case', ownerId: 'synthetic-owner', serviceCode: 'documents', status,
    application: structuredClone(application), updatedAt: new Date('2026-01-01T00:00:00Z'),
    acceptedAt: committed ? new Date('2026-01-01T00:00:00Z') : null, acceptedQuoteVersion: committed ? 1 : null,
    quote: committed ? { version: 1, totalMinor: 10000, depositMinor: 1000 } : null,
    customerMessage: status === 'cancelled' ? 'Annulée par le demandeur.' : '' };
  const query = {};
  for (const key of ['where', 'andWhere']) query[key] = () => query;
  query.getOne = async () => null;
  const manager = { getRepository: () => ({ createQueryBuilder: () => query }), save: async value => value };
  const store = new ProServiceStore({ transaction: action => action(manager) });
  store.activeUser = async () => ({});
  store.requireCase = async () => item;
  store.audit = async () => ({});
  store.findDocumentCase = async () => item;
  const update = documents => store.updateDocumentCase(item.id, item.ownerId, { mutationId: 'synthetic-edit',
    contactConsent: true, expectedUpdatedAt: item.updatedAt.toISOString(), application: { ...application, documents } });
  return { item, store, manager, update };
}
const quote = () => ({ currency: 'USD', totalMinor: 15000, depositMinor: 15000,
  providerName: 'Synthetic Provider', description: 'Synthetic additional document',
  validUntil: new Date(Date.now() + 86400000).toISOString(), installments: [], retainedDocuments: [] });

async function documentWorkflows() {
  const reopened = fixture('cancelled');
  await reopened.update(['assurance-auto', 'controle-technique']);
  assert.equal(reopened.item.status, 'submitted');
  const retainedCancellationMessage = reopened.item.customerMessage === 'Annulée par le demandeur.';
  const additions = [];
  for (const status of ['accepted', 'completed']) {
    const f = fixture(status);
    const previousQuote = structuredClone(f.item.quote);
    await f.update(['assurance-auto', 'controle-technique']);
    let quotationError;
    try { await new ProServiceWorkflow(f.store).quote(f.item.id, 'synthetic-admin', quote()); }
    catch (error) { quotationError = error.message; }
    assert.deepEqual(f.item.quote, previousQuote);
    additions.push({ initialStatus: status, statusAfterAddition: f.item.status,
      addedDocumentSaved: f.item.application.documents.includes('controle-technique'), quotationError });
  }
  const renewal = fixture('completed');
  let newCaseError, renewalError;
  try { await renewal.store.assertNoDocumentCase(renewal.manager, renewal.item.ownerId); }
  catch (error) { newCaseError = error.getResponse().code; }
  try { await renewal.update(['assurance-auto']); }
  catch (error) { renewalError = error.message; }
  return { reopened: { status: reopened.item.status, retainedCancellationMessage }, additions,
    renewal: { newCaseError, renewalError } };
}

function bookingAdminCoverage() {
  const filename = path.resolve(root, '../zwanga-admin/app/(admin)/bookings/page.tsx');
  const source = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let labels;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'statusLabel') {
      labels = node.initializer.properties.map(property => property.name.getText(source).replace(/['"]/g, ''));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(labels);
  return { backendStatuses: Object.values(BookingStatus), adminLabels: labels,
    missingAdminLabelsAndFilters: Object.values(BookingStatus).filter(status => !labels.includes(status)) };
}

async function adminHeaders() {
  const filename = path.resolve(root, '../zwanga-admin/next.config.mjs');
  const { default: config } = await import(pathToFileURL(filename).href);
  const entries = await config.headers();
  const secured = entry => !!entry?.headers.some(header => header.key === 'Content-Security-Policy' && header.value.includes("frame-ancestors 'none'"));
  return { firstEntrySourceUsedByTest: entries[0].source, firstEntrySecured: secured(entries[0]),
    globalEntrySecured: secured(entries.find(entry => entry.source === '/:path*')),
    imageHostsAreRestricted: config.images.remotePatterns.every(pattern => !pattern.hostname.includes('*') &&
      (pattern.hostname.includes('medias-zwanga') || pattern.pathname.startsWith('/medias-zwanga/'))) };
}

async function stalledSessionRead() {
  const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
  let releaseRead, httpCalls = 0;
  const nativeRead = new Promise(resolve => { releaseRead = resolve; });
  const moduleLoader = loader({
    'expo-constants': { expoConfig: {} },
    'expo-secure-store': { getItemAsync: () => nativeRead },
    '@react-native-async-storage/async-storage': { getItem: async () => null },
    '../../config/env': { API_BASE_URL: 'https://audit.invalid' },
    '../../services/tokenRefresh': { refreshAccessToken: async () => null },
    '@reduxjs/toolkit/query/react': { createApi: () => ({}),
      fetchBaseQuery: () => async () => { httpCalls++; return { data: {} }; } },
  });
  const { baseQueryWithReauth } = moduleLoader('store/api/baseApi.ts');
  const abort = new AbortController();
  let settled = false;
  const pending = baseQueryWithReauth('/synthetic', { signal: abort.signal }, {}).then(result => { settled = true; return result; });
  await new Promise(resolve => setImmediate(resolve));
  abort.abort();
  await new Promise(resolve => setImmediate(resolve));
  const settledAfterAbort = settled;
  releaseRead(null);
  const result = await pending;
  return { settledAfterAbort, httpCalls, settledAfterNativeResponse: settled, finalStatus: result.error?.status,
    scope: 'Native promise deliberately suspended; not a measured physical-device hang' };
}

async function publicTrackingRevocation() {
  const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
  const { hookHarness } = require('../../tests/helpers/hookHarness.cjs');
  const hooks = hookHarness();
  const previousFetch = global.fetch, previousWindow = global.window;
  let nextPoll, responseStatus = 200, requests = 0;
  const data = { share: { expiresAt: '2027-01-01T00:00:00Z' }, booking: null,
    freshness: { isLive: true }, trip: { id: 'synthetic-trip', status: 'ongoing',
      departureDate: '2026-12-11T00:00:00Z', lastLocationUpdateAt: '2026-12-11T00:00:00Z',
      currentLocation: { latitude: 0, longitude: 0 }, driver: { name: 'Synthetic Driver' },
      route: { departure: { name: 'Synthetic departure' }, arrival: { name: 'Synthetic destination' } } } };
  global.window = { setTimeout: fn => { nextPoll = fn; return 1; }, clearTimeout: () => { nextPoll = null; } };
  global.fetch = async () => { requests++; return { ok: responseStatus === 200, status: responseStatus,
    json: async () => responseStatus === 200 ? data : { message: 'Ce lien de suivi a été révoqué' } }; };
  const jsx = (type, props) => ({ type, props });
  const loadComponent = loader({ react: hooks.react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'lucide-react': new Proxy({}, { get: (_, key) => key }),
    './tracking.module.css': new Proxy({}, { get: (_, key) => key === '__esModule' ? false : String(key) }),
  });
  const Component = loadComponent('../zwanga-web/app/track/[token]/TripTrackingClient.tsx').TripTrackingClient;
  const nodes = value => value == null || typeof value === 'boolean' ? [] : Array.isArray(value) ? value.flatMap(nodes)
    : [value, ...nodes(value.props?.children)];
  const flush = async () => { await new Promise(resolve => setImmediate(resolve)); };
  try {
    hooks.render(() => Component({ token: 'synthetic-token' }));
    await flush();
    const before = nodes(hooks.render(() => Component({ token: 'synthetic-token' })));
    assert.ok(before.includes('En direct'));
    responseStatus = 410;
    nextPoll();
    await flush();
    const after = nodes(hooks.render(() => Component({ token: 'synthetic-token' })));
    return { successfulInitialRead: true, subsequentStatus: responseStatus, requests,
      stillShowsLive: after.includes('En direct'), stillShowsMap: after.some(node => node?.type === 'iframe'),
      showsRevocation: after.includes('Ce lien de suivi a été révoqué'), pollingStillScheduled: typeof nextPoll === 'function',
      scope: 'Actual web component with hook harness and synthetic HTTP replies, no browser/network' };
  } finally {
    hooks.unmount(); global.fetch = previousFetch;
    if (previousWindow === undefined) delete global.window; else global.window = previousWindow;
  }
}

(async () => {
  try {
    console.log(JSON.stringify({ environment: 'Local methods and static AST; no persistence or network',
      documents: await documentWorkflows(), bookings: bookingAdminCoverage(), headers: await adminHeaders(),
      session: await stalledSessionRead(),
      publicTracking: await publicTrackingRevocation(),
      blockedConnections: network.count() }, null, 2));
  } finally { network.restore(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
