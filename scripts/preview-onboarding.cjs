/* global __dirname */
// Actual React Native presentation via React Native Web. No API, account or permissions.
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const native = require('react-native-web');
const { loader } = require('../tests/helpers/loadTypeScript.cjs');
const h = React.createElement;
const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
const font = fs.readFileSync(path.resolve(__dirname, '../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf')).toString('base64');
const image = (name, mime) => ({ uri: `data:${mime};base64,${fs.readFileSync(path.resolve(__dirname, `../assets/images/${name}`)).toString('base64')}`, width: 1024, height: 1024 });
const artwork = Object.fromEntries(['find', 'driver', 'payment'].map(name => [`@/assets/images/onboarding-${name}-kinshasa.jpg`, image(`onboarding-${name}-kinshasa.jpg`, 'image/jpeg')]));
const samples = [
  ...[0, 1, 2].map(page => ({ name: `step-${page + 1}`, page, width: 390, height: 844, top: 47, bottom: 34 })),
  { name: 'small', page: 0, width: 320, height: 568, top: 24, bottom: 24 },
  { name: 'large-text', page: 1, width: 390, height: 844, fontScale: 2, top: 47, bottom: 34 },
  { name: 'landscape', page: 2, width: 844, height: 390, top: 0, bottom: 20, left: 44, right: 44 },
  { name: 'tablet', page: 2, width: 768, height: 1024, top: 24, bottom: 20 },
];
const directory = path.resolve(__dirname, '../.expo/onboarding-preview');
fs.mkdirSync(directory, { recursive: true });
const markup = samples.map(sample => {
  const fontScale = sample.fontScale ?? 1;
  const { AuthOnboarding } = loader({ ...artwork,
    react: { ...React, useState: initial => React.useState(initial === 0 ? sample.page : initial) },
    'react-native': { ...native, Animated: { View: native.View },
      Image: ({ source, style, ...props }) => h(native.Image, { ...props, source, style: [{ width: source.width, height: source.height }, style] }),
      Text: ({ style, ...props }) => {
        const flat = native.StyleSheet.flatten(style) || {};
        return h(native.Text, { ...props, style: [style, {
          ...(flat.fontSize ? { fontSize: flat.fontSize * fontScale } : {}),
          ...(flat.lineHeight ? { lineHeight: flat.lineHeight * fontScale } : {}),
        }] });
      }, useWindowDimensions: () => ({ ...sample, fontScale }),
    },
    './useOnboardingMotion': { useOnboardingMotion: () => 1 },
    '@react-navigation/native': { useIsFocused: () => true },
    'expo-status-bar': { StatusBar: () => null },
    'react-native-safe-area-context': {
      SafeAreaView: ({ edges: _edges, style, ...props }) => h(native.View, { ...props, style: [style, {
        paddingBottom: sample.bottom, paddingLeft: sample.left ?? 0, paddingRight: sample.right ?? 0,
      }] }),
      useSafeAreaInsets: () => ({ top: sample.top, bottom: sample.bottom, left: sample.left ?? 0, right: sample.right ?? 0 }),
    },
    'expo-linear-gradient': { LinearGradient: ({ colors, locations, style, end, children }) => h(native.View, {
      style: [style, { backgroundImage: `linear-gradient(to ${end?.x === 1 ? 'right' : 'bottom'}, ${colors.map((color, i) => `${color} ${locations[i] * 100}%`).join(',')})` }],
    }, children) },
    '@/assets/images/zwanga-transparent.png': image('zwanga-transparent.png', 'image/png'),
    '@expo/vector-icons': { Ionicons: ({ name, size, color }) => h('span', { 'aria-hidden': true,
      style: { fontFamily: 'Ionicons', fontSize: size, color, flexShrink: 0 } }, String.fromCodePoint(glyphs[name])) },
  })('features/auth/AuthOnboarding.tsx');
  const screen = h('section', { key: sample.name, 'data-case': sample.name, style: { width: sample.width, height: sample.height, display: 'flex' } }, h(AuthOnboarding, { onComplete() {} }));
  fs.writeFileSync(path.join(directory, `${sample.name}.html`), html(renderToStaticMarkup(screen)));
  return screen;
});
fs.writeFileSync(path.join(directory, 'index.html'), html(renderToStaticMarkup(h('main', { style: { display: 'flex', flexWrap: 'wrap', gap: 20 } }, markup))));

async function measure() {
  await document.fonts.ready;
  await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
  const reports = [...document.querySelectorAll('[data-case]')].map(section => {
    const scroll = section.querySelector('[data-testid="onboarding-content"]');
    const hero = section.querySelector('[data-testid="onboarding-hero"]').getBoundingClientRect();
    const image = section.querySelector('[data-testid="onboarding-image"]').getBoundingClientRect();
    const actions = [...section.querySelectorAll('[data-testid="onboarding-next"], [data-testid="onboarding-skip"], [data-testid="onboarding-back"]')];
    const rect = section.getBoundingClientRect();
    const visible = actions.every(button => {
      const b = button.getBoundingClientRect();
      return b.top >= rect.top && b.bottom <= rect.bottom && b.left >= rect.left && b.right <= rect.right;
    });
    const copy = [...section.querySelectorAll('[data-testid="onboarding-title"], [data-testid="onboarding-description"]')];
    const textReachable = copy.every(node => {
      node.scrollIntoView({ block: 'nearest' });
      const box = node.getBoundingClientRect(), area = scroll.getBoundingClientRect();
      return box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
    });
    scroll.scrollTop = 0;
    return { case: section.dataset.case, textReachable, verticalOverflow: scroll.scrollHeight - scroll.clientHeight,
      horizontalOverflow: Math.max(section.scrollWidth - section.clientWidth, scroll.scrollWidth - scroll.clientWidth),
      actionsVisible: visible, minActionHeight: Math.min(...actions.map(b => b.getBoundingClientRect().height)),
      imageFitsHero: ['top', 'left', 'width', 'height'].every(key => Math.abs(hero[key] - image[key]) < 1),
      imagesLoaded: [...section.querySelectorAll('img')].every(img => img.naturalWidth > 0),
    };
  });
  document.body.dataset.measurements = JSON.stringify(reports);
}
function html(content) {
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Zwanga — onboarding</title><style>${native.StyleSheet.getSheet().textContent}
@font-face{font-family:Ionicons;src:url(data:font/ttf;base64,${font})}body{margin:0;background:#242424}</style>${content}<script>(${measure.toString()})();</script></html>`;
}
async function capture(browser) {
  const { chromium } = require('./preview-arrival-payment.cjs');
  const { pathToFileURL } = require('node:url');
  const { Buffer } = require('node:buffer');
  const session = await chromium(browser, fs.mkdtempSync(path.join(directory, 'capture-')));
  const reports = [];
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
    const result = JSON.parse(report)[0]; reports.push(result); console.log(result);
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.writeFileSync(path.join(directory, `${sample.name}.png`), Buffer.from(screenshot.data, 'base64'));
    await session.send('Target.closeTarget', { targetId });
    if (!result.textReachable || !result.actionsVisible || !result.imageFitsHero || !result.imagesLoaded || result.horizontalOverflow > 0 || result.minActionHeight < 44) throw Error(`Clipped actions or artwork: ${sample.name}`);
  } } finally {
    fs.writeFileSync(path.join(directory, 'measurements.json'), JSON.stringify(reports, null, 2));
    await session.close();
  }
}
console.log(path.join(directory, 'index.html'));
if (process.argv[2]) void capture(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
