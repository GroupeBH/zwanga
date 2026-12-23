/* Actual admin components, local synthetic tariff fixtures; no backend or account. */
/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const { Buffer } = require('node:buffer');
const { loader } = require('../tests/helpers/loadTypeScript.cjs');
const { chromium } = require('./preview-arrival-payment.cjs');

async function main() {
  const executable = process.argv[2];
  if (!executable || !fs.existsSync(executable)) throw Error('Provide a local Chromium executable.');
  const admin = path.resolve(__dirname, '../../zwanga-admin');
  const backend = path.resolve(__dirname, '../../zwanga-backend/src/pro-services');
  const requireAdmin = createRequire(path.join(admin, 'package.json')), React = requireAdmin('react');
  const loadBackend = loader(), config = loadBackend(path.join(backend, 'document-pack.defaults.ts')).defaultDocumentPacks();
  const { calculateDocumentPack } = loadBackend(path.join(backend, 'document-pack.calculation.ts'));
  const { documentPackAnalysis } = loadBackend(path.join(backend, 'document-pack.analysis.ts'));
  const documents = loadBackend(path.join(backend, 'pro-service.types.ts')).DOCUMENT_OPTIONS.map(([code, label]) => ({ code, label }));
  const data = { version: config.version, config, items: config.packs.map(p => calculateDocumentPack(config, p.code)), analysis: documentPackAnalysis(config) };
  const css = fs.readFileSync(path.join(admin, 'app/(admin)/pro-services/services.module.css'), 'utf8');
  const directory = path.resolve(__dirname, '../.expo/document-catalogue-admin-preview'); fs.mkdirSync(directory, { recursive: true });
  const reports = [];
  const browser = await chromium(executable, fs.mkdtempSync(path.join(directory, 'session-')));
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => browser.send(method, params, sessionId);
    for (const screen of ['catalogue', 'readonly', 'editor']) {
      const load = loader({ react: React, 'react/jsx-runtime': requireAdmin('react/jsx-runtime'),
        'next/link': { __esModule: true, default: ({ children, ...props }) => React.createElement('a', props, children) },
        '@/lib/features/proServices/documentTariffs': loader()(path.join(admin, 'lib/features/proServices/documentTariffs.ts')),
        '@/lib/features/proServices/documentPacks': loader()(path.join(admin, 'lib/features/proServices/documentPacks.ts')),
        '@/lib/features/proServices/types': loader()(path.join(admin, 'lib/features/proServices/types.ts')),
        '@/lib/utils/apiErrors': { getApiErrorMessage: () => 'Erreur de démonstration' },
        '../services.module.css': { __esModule: true, default: new Proxy({}, { get: (_, name) => name }) },
        './services.module.css': { __esModule: true, default: new Proxy({}, { get: (_, name) => name }) },
        '@/lib/features/profile/profileApi': { useGetCurrentUserProfileQuery: () => ({ data: { user: { role: screen === 'readonly' ? 'admin' : 'super_admin' } } }) },
        '@/lib/features/proServices/proServicesApi': {
          useDocumentPacksQuery: () => ({ currentData: data, refetch() {} }),
          useProCatalogueQuery: () => ({ currentData: [{ code: 'documents', documentOptions: documents }], refetch() {} }),
          useConfigureDocumentPacksMutation: () => [() => { throw Error('No writes in preview'); }, {}],
          usePreviewDocumentPacksMutation: () => [() => { throw Error('No API in preview'); }, {}],
        },
      });
      const root = path.join(admin, 'app/(admin)/pro-services/tariffs');
      const Component = screen === 'editor' ? load(path.join(root, 'DocumentPriceEditor.tsx')).DocumentPriceEditor : load(path.join(root, 'page.tsx')).default;
      const props = screen === 'editor' ? { data, vehicle: 'moto', document: documents.find(d => d.code === 'controle-technique'), editable: true,
        unavailable: false, onClose() {}, onSaved() {} } : {};
      const markup = requireAdmin('react-dom/server').renderToStaticMarkup(React.createElement(Component, props));
      const file = path.join(directory, `${screen}.html`);
      fs.writeFileSync(file, `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}*{box-sizing:border-box}body{font-family:Arial,sans-serif;margin:0;color:#193142}button,input,select{font:inherit}</style><main>${markup}</main></html>`);
      for (const width of [1280, 390]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 390 });
        await send('Page.navigate', { url: pathToFileURL(file).href });
        let report;
        for (let attempt = 0; attempt < 80; attempt++) {
          const result = await send('Runtime.evaluate', { returnByValue: true, expression: `(()=>{
            if(!document.querySelector('${screen === 'editor' ? 'form' : 'tbody'}'))return null;
            return {horizontalOverflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
              rows:document.querySelectorAll('tbody tr').length, disabledSave:document.querySelector('button[value="save"]')?.disabled,
              actions:document.querySelectorAll('tbody button').length};
          })()` });
          report = result.result?.value; if (report) break;
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        if (!report || report.horizontalOverflow > 1 || (screen === 'editor' ? !report.disabledSave : report.rows !== documents.length)) throw Error(JSON.stringify({ screen, width, report }));
        if (screen === 'readonly' && report.actions) throw Error('Unexpected readonly mutation control');
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(directory, `${screen}-${width}.png`), Buffer.from(shot.data, 'base64'));
        reports.push({ screen, width, ...report });
      }
    }
    fs.writeFileSync(path.join(directory, 'measurements.json'), JSON.stringify(reports, null, 2));
    console.log(reports);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
