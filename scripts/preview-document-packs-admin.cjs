/* Local render: actual admin component and server-calculated synthetic packs. No API or accounts. */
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
  const requireAdmin = createRequire(path.join(admin, 'package.json'));
  const React = requireAdmin('react'), loadBackend = loader();
  const config = loadBackend(path.join(backend, 'document-pack.defaults.ts')).defaultDocumentPacks();
  const { calculateDocumentPack } = loadBackend(path.join(backend, 'document-pack.calculation.ts'));
  const { documentPackAnalysis } = loadBackend(path.join(backend, 'document-pack.analysis.ts'));
  const documentOptions = loadBackend(path.join(backend, 'pro-service.types.ts')).DOCUMENT_OPTIONS.map(([code, label]) => ({ code, label }));
  const data = { version: config.version, config, items: config.packs.map(p => calculateDocumentPack(config, p.code)), analysis: documentPackAnalysis(config) };
  const load = loader({ react: React, 'react/jsx-runtime': requireAdmin('react/jsx-runtime'),
    '@/lib/features/proServices/documentTariffs': loader()(path.join(admin, 'lib/features/proServices/documentTariffs.ts')),
    '@/lib/features/proServices/documentPacks': loader()(path.join(admin, 'lib/features/proServices/documentPacks.ts')),
    '@/lib/features/proServices/types': loader()(path.join(admin, 'lib/features/proServices/types.ts')),
    '@/lib/utils/apiErrors': { getApiErrorMessage: () => 'Erreur de démonstration' },
    './services.module.css': { __esModule: true, default: new Proxy({}, { get: (_, name) => name }) },
    '@/lib/features/proServices/proServicesApi': {
      useDocumentPacksQuery: () => ({ currentData: data, refetch() {} }),
      useConfigureDocumentPacksMutation: () => [() => { throw Error('No writes in preview'); }, {}],
      usePreviewDocumentPacksMutation: () => [() => { throw Error('No API in preview'); }, {}],
    },
  });
  const { DocumentPacks } = load(path.join(admin, 'app/(admin)/pro-services/DocumentPacks.tsx'));
  const html = requireAdmin('react-dom/server').renderToStaticMarkup(React.createElement(DocumentPacks, { editable: true, documentOptions }));
  const css = fs.readFileSync(path.join(admin, 'app/(admin)/pro-services/services.module.css'), 'utf8');
  const directory = path.resolve(__dirname, '../.expo/document-packs-admin-preview'); fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'admin.html');
  fs.writeFileSync(file, `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}*{box-sizing:border-box}body{font-family:Arial,sans-serif;margin:24px;color:#193142}fieldset{border:0;padding:0;min-width:0}main{max-width:1100px;margin:auto}</style><main>${html}</main></html>`);
  const browser = await chromium(executable, fs.mkdtempSync(path.join(directory, 'session-')));
  try {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => browser.send(method, params, sessionId);
    for (const width of [1280, 390]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width === 390 });
    await send('Page.navigate', { url: pathToFileURL(file).href });
    let report;
    for (let attempt = 0; attempt < 80; attempt++) {
      const result = await send('Runtime.evaluate', { returnByValue: true, expression: `(()=>{
        if(!document.querySelector('form'))return null;
        document.querySelectorAll('details').forEach(e=>e.open=false);
        [...document.querySelectorAll('details')].find(e=>e.firstElementChild.textContent.startsWith('Ajouter ou modifier')).open=true;
        [...document.querySelectorAll('details')].find(e=>e.firstElementChild.textContent.startsWith('Moto')).open=true;
        return {horizontalOverflow:document.documentElement.scrollWidth-innerWidth,inputs:document.querySelectorAll('input,select').length,
          disabledSave:document.querySelector('button[value="save"]')?.disabled,rows:document.querySelectorAll('tbody tr').length,
          additions:document.querySelectorAll('[aria-label^="Ajouter des tarifs"]').length};
      })()` });
      report = result.result?.value; if (report) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (!report || report.horizontalOverflow > 1 || !report.disabledSave || report.rows !== 4 || report.additions !== 4) throw Error(`Invalid admin preview: ${JSON.stringify(report)}`);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(directory, `admin-${width}.png`), Buffer.from(shot.data, 'base64'));
    await send('Runtime.evaluate', { expression: `document.querySelector('[aria-label^="Ajouter des tarifs"]').scrollIntoView({block:'center'})` });
    const addition = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(directory, `additions-${width}.png`), Buffer.from(addition.data, 'base64'));
    console.log({ width, ...report });
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
