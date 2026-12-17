/* global __dirname */
// Actual conversation UI with synthetic data. No API, socket or native runtime.
const fs = require('node:fs');
const path = require('node:path');
const { Buffer } = require('node:buffer');
const { pathToFileURL } = require('node:url');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const web = require('react-native-web');
const { loader } = require('../tests/helpers/loadTypeScript.cjs');
const { chromium } = require('./preview-arrival-payment.cjs');
const h = React.createElement;
const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
const iconFont = fs.readFileSync(path.resolve(__dirname, '../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf')).toString('base64');
const directory = path.resolve(__dirname, '../.expo/chat-preview');
const scenarios = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'small', width: 320, height: 568 },
  { name: 'large-text', width: 390, height: 844, fontScale: 2 },
  { name: 'narrow-large-text', width: 320, height: 568, fontScale: 2 },
  { name: 'short-viewport', width: 390, height: 480 },
  { name: 'tablet', width: 768, height: 1024 },
];
const messages = [
  'Bonjour, je suis devant la pharmacie, près du portail bleu. Vous pouvez vous arrêter à droite, je vous attends ici. Merci !',
  'Bonjour ! Je suis en route.\nJe vous préviens dès mon arrivée. 🙂',
  'Voici un message long pour vérifier la lecture dans la conversation. Les phrases doivent rester lisibles et revenir naturellement à la ligne, sans mots cachés ni bulle comprimée.\n\nMerci de patienter devant l’entrée principale ; je vous retrouve dans quelques minutes. '.repeat(2).slice(0, 500),
  'https://exemple.invalid/' + 'abcdefghij'.repeat(25),
  'Merci, à tout de suite !',
].map((content, index) => ({ id: `sample-${index}`, conversationId: 'sample',
  createdAt: `2026-12-15T12:0${index}:00Z`, senderId: index % 2 ? 'me' : 'other', content, isRead: true }));

function render(sample) {
  const fontScale = sample.fontScale ?? 1;
  const scaleStyle = style => {
    const flat = web.StyleSheet.flatten(style) || {};
    return { ...(flat.fontSize ? { fontSize: flat.fontSize * fontScale } : {}),
      ...(flat.lineHeight ? { lineHeight: flat.lineHeight * fontScale } : {}) };
  };
  const mutation = () => ({ unwrap: async () => ({}) });
  const { default: ChatScreen } = loader({
    'react-native': { ...web,
      useWindowDimensions: () => ({ ...sample, fontScale }),
      Text: ({ style, allowFontScaling, maxFontSizeMultiplier, ...props }) => {
        const scaled = scaleStyle(style);
        const capped = maxFontSizeMultiplier && maxFontSizeMultiplier < fontScale;
        if (capped && scaled.fontSize) scaled.fontSize *= maxFontSizeMultiplier / fontScale;
        if (capped && scaled.lineHeight) scaled.lineHeight *= maxFontSizeMultiplier / fontScale;
        return h(web.Text, { ...props, style: [style, allowFontScaling === false ? {} : scaled] });
      },
      TextInput: ({ style, ...props }) => h(web.TextInput, { ...props, style: [style, scaleStyle(style)] }),
      KeyboardAvoidingView: ({ children, style }) => h(web.View, { style }, children),
      // No virtualization or native inverted transforms in this layout preview.
      FlatList: ({ style, contentContainerStyle, data, renderItem, keyExtractor, inverted }) =>
        h(web.View, { style: [style, { minHeight: 0, overflowY: 'auto' }], testID: 'preview-chat-list' },
          h(web.View, { style: contentContainerStyle }, (inverted ? [...data].reverse() : data)
            .map(item => h(React.Fragment, { key: keyExtractor(item) }, renderItem({ item }))))),
    },
    'react-native-safe-area-context': {
      SafeAreaView: ({ edges: _edges, style, ...props }) => h(web.View, { ...props, style: [style, { paddingTop: 24 }] }),
      useSafeAreaInsets: () => ({ bottom: 24, top: 24, left: 0, right: 0 }),
    },
    '@expo/vector-icons': { Ionicons: ({ name, size, color }) => h('span', { 'aria-hidden': true, style: { fontFamily: 'Ionicons', fontSize: size, color, flexShrink: 0 } }, String.fromCodePoint(glyphs[name])) },
    'expo-router': { useRouter: () => ({}), useLocalSearchParams: () => ({ id: 'sample' }) },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/hooks/chat/useChatExit': { useChatExit: () => ({ leaving: false, goBack() {}, isCurrent: () => true }) },
    '@/hooks/chat/useChatRealtime': { useChatRealtime() {} },
    '@/components/ui/DialogProvider': { useDialog: () => ({ showDialog() {} }) },
    '@/store/hooks': { useAppDispatch: () => () => {}, useAppSelector: () => ({ id: 'me' }) },
    '@/store/selectors': { selectUser() {} },
    '@/store/slices/messagesSlice': { addMessage() {}, markConversationMessagesRead() {}, upsertConversation() {} },
    '@/store/api/messages/updateMessageCache': { updateMessageCache() {} },
    '@/services/analytics': { trackEvent() {} }, '@/utils/phoneHelpers': { openWhatsApp() {} },
    '@/store/api/messageApi': {
      useGetConversationQuery: () => ({ data: { id: 'sample', title: 'Votre conducteur', participants: [] } }),
      useGetConversationMessagePagesInfiniteQuery: () => ({ data: { pages: [{ data: [...messages].reverse() }] } }),
      useSendConversationMessageMutation: () => [mutation, { isLoading: false }],
      useEditConversationMessageMutation: () => [mutation, { isLoading: false }],
      useDeleteConversationMessageMutation: () => [mutation], useMarkConversationAsReadMutation: () => [mutation],
    },
  })('app/chat/[id].tsx');
  const markup = renderToStaticMarkup(h(web.View, { testID: 'preview-screen', style: { width: sample.width, height: sample.height } }, h(ChatScreen)));
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${web.StyleSheet.getSheet().textContent}
  @font-face{font-family:Ionicons;src:url(data:font/ttf;base64,${iconFont})}html,body{margin:0;background:#F5F4F1}</style>${markup}<script>(${measure.toString()})();</script></html>`;
}

async function measure() {
  await document.fonts.ready;
  const screen = document.querySelector('[data-testid="preview-screen"]');
  const list = document.querySelector('[data-testid="preview-chat-list"]');
  const texts = [...document.querySelectorAll('[data-testid="chat-message-content"]')];
  const bubbles = texts.map(text => text.parentElement);
  const send = document.querySelector('[aria-label="Envoyer le message"]');
  const composer = document.querySelector('textarea');
  const inside = node => {
    const r = node.getBoundingClientRect(), frame = screen.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.left >= frame.left && r.right <= frame.right + 1 && r.top >= frame.top && r.bottom <= frame.bottom + 1;
  };
  const result = {
    horizontalOverflow: Math.max(0, screen.scrollWidth - screen.clientWidth, list.scrollWidth - list.clientWidth,
      ...texts.map(text => text.scrollWidth - text.clientWidth)),
    content: texts.map(text => text.textContent),
    bubbleWidths: bubbles.map(bubble => Math.round(bubble.getBoundingClientRect().width)),
    textFits: texts.every(text => text.getBoundingClientRect().right <= text.parentElement.getBoundingClientRect().right + 1),
    composerVisible: inside(composer) && inside(send),
    sendTargetSize: [send.getBoundingClientRect().width, send.getBoundingClientRect().height],
  };
  list.scrollTop = list.scrollHeight;
  document.body.dataset.report = JSON.stringify(result);
}

async function run() {
  fs.mkdirSync(directory, { recursive: true });
  for (const sample of scenarios) fs.writeFileSync(path.join(directory, `${sample.name}.html`), render(sample));
  if (!process.argv[2]) return console.log(directory);
  const browser = await chromium(process.argv[2], fs.mkdtempSync(path.join(directory, 'capture-')));
  const results = [];
  try {
    for (const sample of scenarios) {
      const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
      const send = (method, params) => browser.send(method, params, sessionId);
      await send('Emulation.setDeviceMetricsOverride', { width: sample.width, height: sample.height, deviceScaleFactor: 1, mobile: true });
      await send('Page.navigate', { url: pathToFileURL(path.join(directory, `${sample.name}.html`)).href });
      let report;
      const deadline = Date.now() + 10000;
      while (!report && Date.now() < deadline) {
        report = (await send('Runtime.evaluate', { expression: 'document.body.dataset.report', returnByValue: true })).result?.value;
        if (!report) await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (!report) throw Error(`No layout report: ${sample.name}`);
      const geometry = JSON.parse(report);
      const contentPreserved = geometry.content.every((content, index) => content === messages[index].content) && geometry.content.length === messages.length;
      delete geometry.content;
      const result = { case: sample.name, ...geometry, contentPreserved };
      results.push(result); console.log(result);
      const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(directory, `${sample.name}.png`), Buffer.from(screenshot.data, 'base64'));
      await browser.send('Target.closeTarget', { targetId });
      if (geometry.horizontalOverflow > 1 || !geometry.textFits || !geometry.composerVisible || !contentPreserved || geometry.sendTargetSize.some(size => size < 44)) {
        throw Error(`Chat layout overflow: ${sample.name}`);
      }
    }
  } finally {
    fs.writeFileSync(path.join(directory, 'measurements.json'), JSON.stringify(results, null, 2));
    await browser.close();
  }
}
void run().catch(error => { console.error(error); process.exitCode = 1; });
