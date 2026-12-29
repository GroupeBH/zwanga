/* Real mobile components in RN Web, synthetic fixtures only. No API, account or payment. */
/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Buffer } = require('node:buffer');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const web = require('react-native-web');
const { loader } = require('../tests/helpers/loadTypeScript.cjs');
const { chromium } = require('./preview-arrival-payment.cjs');
const h = React.createElement;
const codes = ['nouveau-permis', 'renouvellement-permis', 'plaque-immatriculation', 'carte-rose', 'mutation',
  'attestation-perte', 'vignette-annuelle', 'autocollant-hvk', 'controle-technique', 'autorisation-transport', 'assurance-auto', 'fiche-enregistrement', 'taxe-stationnement'];
// Test fixture only; production prices always come from the server.
const packs = [['moto', 'Moto', 55381, 4615, 4616], ['private-car', 'Voiture privée', 70759, 5897, 5892],
  ['taxi', 'Taxi', 78717, 6560, 6557], ['minibus', 'Minibus', 108283, 9024, 9019]].map(([code, name, totalMinor, first, last]) => ({
    code, name, totalMinor, version: 1, indicative: true, months: 12, currency: 'USD', installments: [...Array(11).fill(first), last],
    capitalMinor: 39389, dossierFeeMinor: 3939, creditFeeMinor: 9847, taxMinor: 2206, roundingMinor: 0,
    dossierRateBps: 1000, creditRateBps: 2500, taxRateBps: 1600, exchangeRateMinor: 230000,
    documents: [{ code: 'nouveau-permis', label: 'Permis de conduire', note: 'Tarif à confirmer.' }],
  }));
const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
const font = fs.readFileSync(path.resolve(__dirname, '../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf')).toString('base64');
function fixture(screen, scale) {
  const { documentPresentation } = loader()('features/pro-services/documentPresentation.ts');
  const offering = { code: 'documents', name: 'Documents et autorisations', availability: 'open',
    documentOptions: codes.map(code => ({ code, label: documentPresentation(code).label })) };
  const application = { fullName: 'Compte de démonstration', phone: '0000000000', documents: codes.slice(0, 7), description: '', vehicleDescription: '',
    documentVehicleType: screen === 'vehicle' ? undefined : 'moto',
    documentPack: { code: 'moto', version: 1 }, documentPackEstimate: packs[0] };
  if (screen === 'dossier' || screen === 'documents-published') {
    application.documents = codes.slice(0, 2);
    offering.intake = { version: 'preview', city: 'Ville test', dossierRateBps: 1000, creditRateBps: 2000, taxRateBps: 1600,
      prices: codes.map(code => ({ code, vehicle: 'moto', amountMinor: 3500, pieces: ['Pièce d’identité', 'Photo'] })) };
  }
  const tracking = screen.startsWith('tracking');
  const custom = screen !== 'tracking';
  if (custom) { delete application.documentPack; delete application.documentPackEstimate; }
  if (screen.startsWith('review')) {
    application.description = 'Précision de démonstration'; application.vehicleDescription = 'Véhicule de démonstration';
  }
  const additionsOnly = screen.startsWith('additions');
  const verified = screen === 'review-kyc' || screen === 'dossier';
  const { serviceFormSteps } = loader()('features/pro-services/proServiceFormModel.ts');
  const steps = serviceFormSteps(true, additionsOnly);
  const stage = screen === 'vehicle' ? 'vehicle' : screen === 'dossier' || screen.endsWith('review') || screen.startsWith('review') ? 'review' : 'documents';
  const step = steps.findIndex(item => item.id === stage);
  const dossier = { callback: screen === 'tracking-submitted', id: '00000000-0000-4000-8000-000000000001', serviceCode: 'documents', status: screen === 'tracking-submitted' ? 'submitted' : 'needs_info', canEdit: true,
    createdAt: '2026-12-09T10:00:00Z', updatedAt: '2026-12-10T09:00:00Z', application, quote: null, documents: [],
    customerMessage: 'Précisez le véhicule concerné dans votre demande.',
    events: [{ id: 'update', action: 'status_changed', createdAt: '2026-12-10T09:00:00Z' }, { id: 'submit', action: 'submitted', createdAt: '2026-12-09T10:00:00Z' }] };
  if (screen.startsWith('tracking-finance')) {
    dossier.application.documents = ['nouveau-permis', 'carte-rose'];
    dossier.status = screen.endsWith('settled') ? 'completed' : 'processing'; dossier.acceptedAt = '2026-12-12';
    dossier.quote = { version: 1, currency: 'USD', totalMinor: 16000, depositMinor: 4000,
      description: 'Devis de démonstration', providerName: 'Prestataire de démonstration', validUntil: '2026-12-15',
      installments: [{ dueDate: '2027-01-01', amountMinor: 6000 }, { dueDate: '2027-02-01', amountMinor: 6000 }], retainedDocuments: [],
      costBreakdown: { documents: [{ code: 'nouveau-permis', amountMinor: 9000 }, { code: 'carte-rose', amountMinor: 4000 }], feesMinor: 3000 },
      repaymentInstructions: 'Versez au guichet Zwanga indiqué dans votre contrat. Conservez votre reçu pour la validation du versement.' };
    dossier.finances = { depositPaidMinor: 4000, fundedMinor: 12000, repaidMinor: screen.endsWith('settled') ? 12000 : 2500,
      balanceMinor: screen.endsWith('settled') ? 0 : 9500,
      installments: dossier.quote.installments.map((line, index) => ({ ...line, remainingMinor: screen.endsWith('settled') ? 0 : index ? 6000 : 3500 })) };
    dossier.customerMessage = ''; dossier.canEdit = false;
  }
  const noop = () => {};
  const load = loader({
    'react-native': { ...web, useWindowDimensions: () => ({ width: scale === 1 ? 390 : 320, height: scale === 1 ? 844 : 568, fontScale: scale }), Text: ({ style, ...props }) => {
      const flat = web.StyleSheet.flatten(style) || {};
      return h(web.Text, { ...props, style: [style, { ...(flat.fontSize ? { fontSize: flat.fontSize * scale } : {}), ...(flat.lineHeight ? { lineHeight: flat.lineHeight * scale } : {}) }] });
    } },
    'react-native-svg': { __esModule: true, default: ({ accessible: _a, ...props }) => h('svg', props), Rect: 'rect', Path: 'path', Circle: 'circle', G: 'g' },
    'react-native-safe-area-context': { SafeAreaView: ({ edges: _e, style, ...props }) => h(web.View, { ...props, style: [style, { paddingTop: 24, paddingBottom: 24 }] }) },
    'expo-router': { router: {}, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: dossier.id }) },
    '@expo/vector-icons': { Ionicons: ({ name, size, color }) => h('span', { 'aria-hidden': true,
      style: { fontFamily: 'DocumentIcons', fontSize: size, color, flexShrink: 0 } }, String.fromCodePoint(glyphs[name])) },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: () => true, displayReadOptions: () => ({}), useDisplayRefetch: () => noop },
    '@/store/hooks': { useAppSelector: fn => fn({ zwangaApi: { config: { online: true } } }) },
    '@/services/tokenSession': { getTokenSessionVersion: () => 1 },
    '@/config/env': { API_BASE_URL: 'http://localhost' },
    '@/store/api/vehicleApi': { useGetVehiclesQuery: () => ({ currentData: [] }) },
    './useDocumentReview': { useDocumentReview: () => ({ reviewed: stage === 'review' }) },
    './useProServiceForm': { useProServiceForm: () => ({ autosave: { files: { current: new Map() } }, steps, step, form: application, errors: {}, fixedDocuments: additionsOnly ? application.documents.slice(0, 5) : [],
      additionsOnly, documentChoice: custom ? 'custom' : 'pack', goTo: noop, change: noop, choosePack: noop, next: noop, toggleConsent: noop }) },
    '@/store/api/proServicesApi': { useGetDocumentIdentityQuery: () => ({ currentData: { source: verified ? 'kyc' : additionsOnly ? 'existing' : 'upload' } }), usePreviewIntakeMutation: () => [noop], useSignIntakeMutation: () => [noop],
      useGetDocumentPacksQuery: () => ({ currentData: { items: packs } }), useGetProCaseQuery: () => ({ currentData: dossier }), useGetProOfferingsQuery: () => ({ data: [offering] }),
      useGetDocumentPricesQuery: vehicleType => ({ currentData: { vehicleType, items: codes.map((code, index) => ({ code, price: index % 2 ? null : { minMinor: 3850, maxMinor: 3850 } })) } }),
      useGetDocumentEstimateQuery: ({ documents, vehicleType }) => screen === 'review-unavailable' ? { isError: true } : ({ currentData: {
        documents, vehicleType, months: 12, items: documents.map(code => ({ code, label: documentPresentation(code).label, price: { minMinor: 5500, maxMinor: 5500 } })), complete: screen !== 'review-partial', missingCodes: screen === 'review-partial' ? documents.slice(0, 2) : [],
        knownDocuments: { minMinor: 38500, maxMinor: 38500 }, financedTotal: { minMinor: 54130, maxMinor: 54130 },
      } }),
      useAcceptProQuoteMutation: () => [noop, {}], useCancelProCaseMutation: () => [noop, {}] },
  }, { dev: true });
  const Screen = tracking ? load('app/services/[id].tsx').default : load('features/pro-services/ServiceRequestForm.tsx').ServiceRequestForm;
  const markup = renderToStaticMarkup(h(Screen, { offering, initial: {}, active: true, ...(additionsOnly ? { existing: dossier } : {}) }));
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    ${web.StyleSheet.getSheet().textContent}@font-face{font-family:DocumentIcons;src:url(data:font/ttf;base64,${font})}
    html,body{height:100%;margin:0;font-family:Arial,sans-serif}#root{height:100%;display:flex;flex-direction:column}
    </style><main id="root">${markup}</main></html>`;
}
async function main() {
  const executable = process.argv[2];
  if (!executable || !fs.existsSync(executable)) throw Error('Provide a local Chromium executable.');
  const directory = path.resolve(__dirname, '../.expo/document-tracking-preview');
  fs.mkdirSync(directory, { recursive: true });
  const browser = await chromium(executable, fs.mkdtempSync(path.join(directory, 'session-'))), reports = [];
  try {
    const screens = ['vehicle', 'documents', 'documents-published', 'dossier', 'review-kyc', 'review', 'review-partial', 'review-unavailable', 'additions', 'additions-review', 'tracking', 'tracking-submitted', 'tracking-needs-info', 'tracking-finance', 'tracking-finance-settled'];
    for (const screen of screens.filter(name => !process.argv[3] || name.startsWith(process.argv[3]))) for (const scale of [1, 2]) {
      const width = scale === 1 ? 390 : 320, height = scale === 1 ? 844 : 568, name = `${screen}-${scale}`;
      const file = path.join(directory, `${name}.html`); fs.writeFileSync(file, fixture(screen, scale));
      const content = fs.readFileSync(file, 'utf8');
      if (/Tester le contrat|Permis actuel|Justificatifs à prévoir|Pièces à joindre/.test(content))
        throw Error(`Unnecessary proof: ${name}`);
      if (screen === 'review-kyc' && (!content.includes('Identité vérifiée') || content.includes('Galerie')))
        throw Error(`Unexpected KYC form: ${name}`);
      if (screen === 'review' && (!content.includes('Caméra') || !content.includes('Galerie')))
        throw Error(`Missing identity upload: ${name}`);
      const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
      const send = (method, params) => browser.send(method, params, sessionId);
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      await send('Page.navigate', { url: pathToFileURL(file).href });
      let report;
      for (let attempt = 0; attempt < 100; attempt++) {
        const result = await send('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: `(async()=>{
          const scrolls=[...document.querySelectorAll('div')].filter(e=>['auto','scroll'].includes(getComputedStyle(e).overflowY));if(!scrolls.length)return null;
          await document.fonts.ready;
          const actions=[...document.querySelectorAll('[role="button"],[role="checkbox"],[role="radio"],[role="tab"]')];
          const inaccessible=actions.filter(e=>{e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return r.top<0||r.bottom>innerHeight+1||r.left<0||r.right>innerWidth+1||r.height<44}).map(e=>e.textContent||e.getAttribute('aria-label'));
          scrolls.forEach(e=>e.scrollTop=0);
          const progress=document.querySelector('[data-testid="document-case-progress"]');
          const request=[...document.querySelectorAll('div')].find(e=>e.textContent==='Votre demande');
          const docs=document.querySelectorAll('[role="checkbox"]');
          const next=actions.find(e=>e.textContent.includes('Continuer avec ma sélection'));
          const fixed=next&&next.getBoundingClientRect().top>=0&&next.getBoundingClientRect().bottom<=innerHeight&&!scrolls.some(s=>s.contains(next));
          const viewport=scrolls[0].clientHeight;
          return{viewport,documents:docs.length,fixed:!!fixed,inline:!!next&&scrolls.some(s=>s.contains(next)),trackingIntroHeight:progress&&request?Math.round(request.getBoundingClientRect().top-progress.getBoundingClientRect().top):null,verticalOverflow:Math.max(...scrolls.map(e=>e.scrollHeight-e.clientHeight)),horizontalOverflow:Math.max(document.documentElement.scrollWidth-innerWidth,...scrolls.map(e=>e.scrollWidth-e.clientWidth)),actions:actions.length,inaccessible,illustrations:document.querySelectorAll('svg').length};
        })()` });
        report = result.result?.value; if (report) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!report) throw Error(`Missing layout: ${name}`);
      console.log(name, report); reports.push({ name, width, height, scale, ...report });
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(directory, `${name}.png`), Buffer.from(shot.data, 'base64'));
      if (report.horizontalOverflow > 1 || report.inaccessible.length) throw Error(`Clipped content: ${name}`);
      // Keep the CTA pinned unless enlarged type on a short screen needs the space.
      const catalogue = ['documents', 'documents-published', 'additions'].includes(screen);
      if (report.viewport < 180) throw Error(`Insufficient space to scroll: ${name}`);
      if (catalogue && (report.documents !== codes.length || !(scale === 1 ? report.fixed : report.inline))) throw Error(`Incomplete catalogue: ${name}`);
      if (scale === 1 && !catalogue && !screen.startsWith('tracking') && report.verticalOverflow > 1) throw Error(`Unexpected form scrolling: ${name}`);
      await browser.send('Target.closeTarget', { targetId });
    }
  } finally { await browser.close(); }
  fs.writeFileSync(path.join(directory, 'measurements.json'), JSON.stringify(reports, null, 2));
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture };
