/* global __dirname */
// The actual welcome screen, native/navigation mocked and no auth/network initialized.
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const native = require('react-native-web');
const { loader } = require('../tests/helpers/loadTypeScript.cjs');
const h = React.createElement;
const logo = `data:image/png;base64,${fs.readFileSync(path.resolve(__dirname, '../assets/images/zwanga-transparent.png')).toString('base64')}`;
const photograph = `data:image/jpeg;base64,${fs.readFileSync(path.resolve(__dirname, '../assets/images/auth-welcome-kinshasa-night.jpg')).toString('base64')}`;
const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
const iconFont = fs.readFileSync(path.resolve(__dirname, '../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf')).toString('base64');
const samples = [
  { name: 'reference', width: 390, height: 844, label: '390 × 844 · maquette sans zones système', top: 0, bottom: 0 },
  { name: 'phone', width: 390, height: 844, label: '390 × 844 · zones sûres 47 / 34', top: 47, bottom: 34 },
  { name: 'small', width: 320, height: 568, label: '320 × 568 · zones sûres 24 / 24', top: 24, bottom: 24 },
  { name: 'large-text', width: 390, height: 844, label: '390 × 844 · texte 160 % (simulation Web)', top: 47, bottom: 34, fontScale: 1.6 },
  { name: 'landscape', width: 844, height: 390, label: '844 × 390 · paysage', top: 0, bottom: 20, left: 44, right: 44 },
  { name: 'tablet', width: 768, height: 1024, label: '768 × 1024 · tablette', top: 24, bottom: 20 },
];
const directory = path.resolve(__dirname, '../.expo/auth-welcome-preview');
fs.mkdirSync(directory, { recursive: true });
const previews = samples.map(sample => {
  const fontScale = sample.fontScale ?? 1;
  const { AuthWelcome } = loader({ 'react-native': { ...native,
    // Reproduce native Image's intrinsic asset sizing before applying caller styles.
    Image: ({ source, style, ...props }) => h(native.Image, { ...props, source,
      style: [{ width: source?.width, height: source?.height }, style],
    }),
    Text: ({ style, allowFontScaling, ...props }) => {
      const flat = native.StyleSheet.flatten(style) || {};
      return h(native.Text, { ...props, style: [style, allowFontScaling === false ? {} : {
        ...(flat.fontSize ? { fontSize: flat.fontSize * fontScale } : {}),
        ...(flat.lineHeight ? { lineHeight: flat.lineHeight * fontScale } : {}),
      }] });
    },
    useWindowDimensions: () => ({ ...sample, fontScale }) },
    'react-native-safe-area-context': {
      SafeAreaView: ({ edges: _edges, style, ...props }) => h(native.View, { ...props, style: [style, { paddingBottom: sample.bottom, paddingLeft: sample.left ?? 0, paddingRight: sample.right ?? 0 }] }),
      useSafeAreaInsets: () => ({ top: sample.top, bottom: sample.bottom, left: sample.left ?? 0, right: sample.right ?? 0 }),
    },
    '@react-navigation/native': { useIsFocused: () => true }, 'expo-router': { useRouter: () => ({ push() {} }) },
    'expo-status-bar': { StatusBar: () => null },
    'expo-linear-gradient': { LinearGradient: ({ colors, locations, style, end, children }) => h(native.View, {
      style: [style, { backgroundImage: `linear-gradient(to ${end?.x === 1 ? 'right' : 'bottom'}, ${colors.map((color, i) => `${color} ${locations[i] * 100}%`).join(',')})` }],
    }, children) },
    '@/components/UpdateAnnouncementsChoice': { UpdateAnnouncementsChoice: () => null },
    '@/components/GuestUpdateNotice': { GuestUpdateNotice: () => null },
    '@/assets/images/zwanga-transparent.png': { uri: logo },
    '@/assets/images/auth-welcome-kinshasa-night.jpg': { uri: photograph, width: 1254, height: 1254 },
    '@expo/vector-icons': { Ionicons: ({ name, size, color }) => h('span', { 'aria-hidden': true, style: { fontFamily: 'Ionicons', fontSize: size, color, flexShrink: 0 } }, String.fromCodePoint(glyphs[name])) },
    'react-native-svg': { __esModule: true, default: ({ style, ...props }) => h('svg', { ...props, style: native.StyleSheet.flatten(style) }), Path: props => h('path', props) },
  })('features/auth/AuthWelcome.tsx');
  const screen = h(native.View, { style: { width: sample.width, height: sample.height } }, h(AuthWelcome));
  const markup = renderToStaticMarkup(h('section', { 'data-case': sample.name }, screen));
  fs.writeFileSync(path.join(directory, `${sample.name}.html`), html(markup));
  return h('section', { key: sample.label, 'data-case': sample.label, style: { width: sample.width, margin: 12 } },
    h('p', null, sample.label), screen);
});
const markup = renderToStaticMarkup(h('main', { style: { display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap' } }, previews));
async function measure() {
  await document.fonts.ready;
  await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
  const results = [...document.querySelectorAll('[data-case]')].map(section => {
    const screen = section.lastElementChild;
    const scroll = [...section.querySelectorAll('div')].find(node => getComputedStyle(node).overflowY === 'auto' || getComputedStyle(node).overflowY === 'scroll');
    const actions = [...section.querySelectorAll('[data-testid="auth-welcome-signup"], [data-testid="auth-welcome-login"], [role="link"], [data-testid="auth-welcome-announcements"]')];
    const visible = () => actions.every(button => button.getBoundingClientRect().top >= scroll.getBoundingClientRect().top && button.getBoundingClientRect().bottom <= scroll.getBoundingClientRect().bottom + 1);
    const initiallyVisible = visible();
    const heroRect = section.querySelector('[data-testid="auth-welcome-hero"]').getBoundingClientRect();
    const photoRect = section.querySelector('[data-testid="auth-welcome-photograph"]').getBoundingClientRect();
    const photographFitsHero = ['top', 'left', 'width', 'height'].every(key => Math.abs(heroRect[key] - photoRect[key]) < 1);
    scroll.scrollTop = scroll.scrollHeight;
    const result = { case: section.dataset.case, verticalOverflow: scroll.scrollHeight - scroll.clientHeight, horizontalOverflow: Math.max(screen.scrollWidth - screen.clientWidth, scroll.scrollWidth - scroll.clientWidth),
      photographFitsHero, actionsInitiallyVisible: initiallyVisible, actionsReachableAtEnd: visible(),
      minActionHeight: Math.min(...actions.map(node => node.getBoundingClientRect().height)) };
    if (!window.location.search.includes('bottom')) scroll.scrollTop = 0;
    return result;
  });
  document.getElementById('measurements').textContent = JSON.stringify(results, null, 2);
  document.body.dataset.measurements = JSON.stringify(results);
}
function html(content) {
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Zwanga — aperçu bienvenue</title><style>${native.StyleSheet.getSheet().textContent}
@font-face{font-family:Ionicons;src:url(data:font/ttf;base64,${iconFont})}body{margin:0;background:#eef0f4;font-family:Arial,sans-serif}p{margin:12px;font-size:13px}</style>${content}<pre id="measurements"></pre><script>(${measure.toString()})();</script></html>`;
}
fs.writeFileSync(path.join(directory, 'index.html'), html(markup));
console.log(path.join(directory, 'index.html'));

async function capture(browser) {
  const { chromium } = require('./preview-arrival-payment.cjs');
  const { pathToFileURL } = require('node:url');
  const { Buffer } = require('node:buffer');
  const session = await chromium(browser, fs.mkdtempSync(path.join(directory, 'capture-')));
  const measurements = [];
  try { for (const sample of samples) {
    const { targetId } = await session.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await session.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => session.send(method, params, sessionId);
    await send('Emulation.setDeviceMetricsOverride', { width: sample.width, height: sample.height, deviceScaleFactor: 1, mobile: true });
    await send('Page.navigate', { url: pathToFileURL(path.join(directory, `${sample.name}.html`)).href });
    const deadline = Date.now() + 10000;
    let report;
    while (!report && Date.now() < deadline) {
      report = (await send('Runtime.evaluate', { expression: 'document.body.dataset.measurements', returnByValue: true })).result?.value;
      if (!report) await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!report) throw Error(`No layout report: ${sample.name}`);
    const result = JSON.parse(report)[0];
    measurements.push(result); console.log(result);
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(directory, `${sample.name}.png`), Buffer.from(screenshot.data, 'base64'));
    await session.send('Target.closeTarget', { targetId });
    if (!result.photographFitsHero || result.horizontalOverflow > 0 || !result.actionsReachableAtEnd || result.minActionHeight < 44) throw Error(`Clipped photo/actions: ${sample.name}`);
  } } finally {
    fs.writeFileSync(path.join(directory, 'measurements.json'), JSON.stringify(measurements, null, 2));
    await session.close();
  }
}
if (process.argv[2]) void capture(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
