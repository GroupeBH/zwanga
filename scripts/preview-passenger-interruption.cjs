/* global __dirname */
// Real dialog/content, synthetic quote, no API/GPS/payments. Web is not native validation.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Buffer } = require('node:buffer');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const web = require('react-native-web');
const { loader } = require('../tests/helpers/loadTypeScript.cjs');
const { hookHarness } = require('../tests/helpers/hookHarness.cjs');
const { chromium } = require('./preview-arrival-payment.cjs');
const h = React.createElement, noop = () => {};
const directory = path.resolve(__dirname, '../.expo/passenger-interruption-preview');
const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
const font = fs.readFileSync(path.resolve(__dirname, '../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf')).toString('base64');
const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];

function renderFixture(sample) {
  const native = { ...web, useWindowDimensions: () => ({ ...sample, fontScale: sample.scale }),
    Text: ({ style, ...props }) => {
      const flat = web.StyleSheet.flatten(style) || {};
      return h(web.Text, { ...props, style: [style, {
        ...(flat.fontSize ? { fontSize: flat.fontSize * sample.scale } : {}),
        ...(flat.lineHeight ? { lineHeight: flat.lineHeight * sample.scale } : {}),
      }] });
    },
  };
  const icons = { Ionicons: ({ name, size, color }) => h('span', { 'aria-hidden': true,
    style: { fontFamily: 'Ionicons', fontSize: size, color, flexShrink: 0 } }, String.fromCodePoint(glyphs[name])) };
  const hooks = hookHarness();
  const { PassengerInterruptionFarePreview } = loader({ 'react-native': native,
    react: { ...React, ...hooks.react }, '@expo/vector-icons': icons,
    '@/store/api/bookingApi': { useGetPassengerInterruptionFarePreviewQuery: () => ({ currentData: {
      bookingId: 'preview', currency: 'CDF', isEstimate: true, passengerAmount: 2000, originalPassengerAmount: 10000,
      minimumAmount: 1500, prepaidAmount: 0, plannedDistanceMeters: 25000, travelledDistanceMeters: 5000, travelledPercentage: 20,
    }, refetch: noop }) },
  })('features/passenger-navigation/PassengerInterruptionFarePreview.tsx');
  const content = () => hooks.render(() => PassengerInterruptionFarePreview({
    booking: { id: 'preview', numberOfSeats: 1, paymentAmount: 10000 }, coordinates: null, onReasonChange: noop,
  }));
  if (sample.urgent) all(content()).find(node => node.props?.accessibilityRole === 'switch').props.onPress();
  const dialogHooks = hookHarness();
  const { DialogProvider } = loader({ 'react-native': native, '@expo/vector-icons': icons,
    react: { ...React, ...dialogHooks.react },
    '@/features/navigation/RideModal': { RideModal: ({ visible, children }) => visible ? children : null },
    '@/features/navigation/RideOverlayProvider': { RideOverlayProvider: ({ children }) => children },
    '@/features/navigation/RideInformationAutoDismiss': { RideInformationAutoDismiss: () => null },
  })('components/ui/DialogProvider.tsx');
  const dialog = () => dialogHooks.render(() => DialogProvider({ children: null }));
  dialog().props.value.showDialog({ title: 'Descendre plus tôt ?', variant: 'warning', content: content(), autoDismiss: false,
    actions: [{ label: 'Demander l’arrêt', variant: 'danger' }, { label: 'Rester à bord', variant: 'ghost' }] });
  const markup = renderToStaticMarkup(dialog());
  hooks.unmount(); dialogHooks.unmount();
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>${web.StyleSheet.getSheet().textContent}
    @font-face{font-family:Ionicons;src:url(data:font/ttf;base64,${font})}
    html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}body{font-family:Arial,sans-serif}
    </style><body><main id="root">${markup}</main><output id="report" hidden></output>
    <script>addEventListener('load',async()=>{
      await document.fonts.ready;
      const option=document.querySelector('[role="switch"][aria-label="Arrêt d’urgence"]');
      const box=option.getBoundingClientRect();
      const scroll=[...document.querySelectorAll('div')].find(el=>['auto','scroll'].includes(getComputedStyle(el).overflowY));
      const frame=scroll.getBoundingClientRect();
      const actions=[...document.querySelectorAll('[role="button"]')].filter(el=>['Demander l’arrêt','Rester à bord'].includes(el.textContent));
      const inside=el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth};
      const report={width:innerWidth,height:innerHeight,optionHeight:box.height,
        optionVisible:box.top>=frame.top&&box.bottom<=frame.bottom&&inside(option),
        horizontalOverflow:Math.max(document.body.scrollWidth-innerWidth,scroll.scrollWidth-scroll.clientWidth),
        actionCount:actions.length,actionsVisible:actions.every(inside),
        contentScroll:scroll.scrollHeight-scroll.clientHeight,checked:option.getAttribute('aria-checked')};
      document.getElementById('report').textContent=JSON.stringify(report);
    });</script></body></html>`;
}

async function main() {
  fs.mkdirSync(directory, { recursive: true });
  const samples = [
    { name: 'standard', width: 390, height: 844, scale: 1 },
    { name: 'selected', width: 390, height: 844, scale: 1, urgent: true },
    { name: 'small', width: 320, height: 568, scale: 1 },
    { name: 'large-text', width: 390, height: 844, scale: 2, urgent: true },
  ];
  const browser = await chromium(process.argv[2], fs.mkdtempSync(path.join(directory, 'capture-')));
  const reports = [];
  try { for (const sample of samples) {
    const file = path.join(directory, `${sample.name}.html`);
    fs.writeFileSync(file, renderFixture(sample));
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => browser.send(method, params, sessionId);
    await send('Emulation.setDeviceMetricsOverride', { width: sample.width, height: sample.height, deviceScaleFactor: 1, mobile: true });
    await send('Page.navigate', { url: pathToFileURL(file).href });
    let report;
    const deadline = Date.now() + 10000;
    while (!report && Date.now() < deadline) {
      report = (await send('Runtime.evaluate', { expression: "document.getElementById('report')?.textContent", returnByValue: true })).result?.value;
      if (!report) await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!report) throw Error(`No report: ${sample.name}`);
    const geometry = JSON.parse(report);
    reports.push({ name: sample.name, ...geometry });
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(directory, `${sample.name}.png`), Buffer.from(screenshot.data, 'base64'));
    await browser.send('Target.closeTarget', { targetId });
    if (!geometry.optionVisible || !geometry.actionsVisible || geometry.actionCount !== 2 || geometry.horizontalOverflow > 0 || geometry.optionHeight < 48 || geometry.checked !== String(Boolean(sample.urgent))) throw Error(`Invalid controls: ${sample.name}`);
  } } finally {
    fs.writeFileSync(path.join(directory, 'measurements.json'), JSON.stringify(reports, null, 2));
    await browser.close();
  }
  console.log(JSON.stringify(reports, null, 2));
}
if (require.main === module) void main().catch(error => { console.error(error); process.exitCode = 1; });
