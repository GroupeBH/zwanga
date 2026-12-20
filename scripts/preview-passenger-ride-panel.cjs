/* global __dirname */
// Passenger ride panel at rest, before (HEAD) and after this change, with React Native Web and synthetic data:
// no API, GPS, socket or payment. The confirmation and co-passenger controls are geometric stand-ins. Web is not native validation.
// Usage: node scripts/preview-passenger-ride-panel.cjs "<path to chrome.exe>"
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { Buffer } = require('node:buffer');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const web = require('react-native-web');
const { loader } = require('../tests/helpers/loadTypeScript.cjs');
const { hookHarness } = require('../tests/helpers/hookHarness.cjs');
const { chromium } = require('./preview-arrival-payment.cjs');
const root = path.resolve(__dirname, '..');
const directory = path.join(root, '.expo/passenger-ride-panel-preview');
const h = React.createElement, noop = () => {};
const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
const font = fs.readFileSync(path.join(root, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf')).toString('base64');
const icons = { Ionicons: ({ name, size, color }) => h('span', { 'aria-hidden': true,
  style: { fontFamily: 'Ionicons', fontSize: size, color, flexShrink: 0 } }, String.fromCodePoint(glyphs[name] ?? 63)) };

// The previous panel and every component of it this change touched, read from git into an ignored folder.
function headSources() {
  const folder = path.join(directory, 'head');
  fs.mkdirSync(folder, { recursive: true });
  const files = { panel: 'features/passenger-navigation/PassengerNavigationInfoCard.tsx',
    overview: 'features/passenger-navigation/PassengerRideOverview.tsx', share: 'components/trip/TripShareAction.tsx',
    banner: 'features/passenger-navigation/PassengerPickupEstimateBanner.tsx', payment: 'features/ride-payment/RidePaymentNoticeView.tsx' };
  return Object.fromEntries(Object.entries(files).map(([key, file]) => {
    const target = path.join(folder, path.basename(file));
    fs.writeFileSync(target, execFileSync('git', ['show', `HEAD:${file}`], { cwd: root }));
    return [key, target];
  }));
}

function nativeFor(sample) {
  return { ...web, useWindowDimensions: () => ({ width: sample.width, height: sample.height, fontScale: sample.scale, scale: 1 }),
    Text: ({ style, ...props }) => {
      const flat = web.StyleSheet.flatten(style) || {};
      return h(web.Text, { ...props, style: [style, {
        ...(flat.fontSize ? { fontSize: flat.fontSize * sample.scale } : {}),
        ...(flat.lineHeight ? { lineHeight: flat.lineHeight * sample.scale } : {}),
      }] });
    } };
}

function renderPanel(sample, version, head) {
  const after = version === 'after';
  const native = nativeFor(sample);
  const { Text, View, TouchableOpacity } = native;
  const real = loader({ 'react-native': native, '@expo/vector-icons': icons });
  const { ridePaymentNotice } = real('features/ride-payment/ridePaymentNoticeModel.ts');
  // Before: the payment view of HEAD, which has no compact or warnings-only mode and ignores those props.
  const { RidePaymentNoticeView } = real(after ? 'features/ride-payment/RidePaymentNoticeView.tsx' : head.payment);
  // Same values as RideRecoveryControl: quiet row far from the stop, main button with its hint near it.
  const Recovery = ({ subdued }) => {
    const question = sample.onboard ? 'Vous êtes arrivé ?' : 'Vous êtes dans le véhicule ?';
    return subdued ? h(View, { style: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
      h(Text, { style: { flexShrink: 1, fontSize: 14, lineHeight: 20, color: '#495057' } }, question),
      h(TouchableOpacity, { accessibilityRole: 'button', style: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: '#D1430F' } },
        h(Text, { style: { color: '#D1430F', fontSize: 14, fontWeight: '700' } }, 'Oui, confirmer')))
      : h(View, null, h(Text, { style: { fontSize: 15, lineHeight: 21, fontWeight: '600', marginBottom: 6 } }, question),
        h(TouchableOpacity, { accessibilityRole: 'button', style: { minHeight: 48, borderRadius: 14, backgroundColor: '#D1430F', alignItems: 'center', justifyContent: 'center' } },
          h(Text, { style: { color: '#fff', fontSize: 15, fontWeight: '700' } }, 'Oui, confirmer')),
        h(Text, { style: { fontSize: 12, lineHeight: 18, marginTop: 5, color: '#6C757D' } }, 'Appuyez une fois dans le véhicule.'));
  };
  // Before: the passenger list was a tile of the panel; after: the panel shows its own action and the list only opens on demand.
  const CoPassengers = ({ tile }) => tile ? h(TouchableOpacity, { accessibilityRole: 'button', style: { width: '48%', minHeight: 48, flexDirection: 'row',
    alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: '#E9ECEF', backgroundColor: '#F8F9FA' } },
  h(icons.Ionicons, { name: 'people-outline', size: 20, color: '#E8642C' }), h(Text, { style: { flex: 1, fontSize: 13, lineHeight: 17, fontWeight: '700' } }, 'Autres passagers')) : null;
  const hooks = hookHarness();
  const load = loader({ 'react-native': native, react: { ...React, ...hooks.react }, '@expo/vector-icons': icons,
    '@/utils/reanimated': { __esModule: true, default: { View: ({ entering: _entering, ...props }) => h(View, props) }, FadeInUp: { duration: () => ({ delay: () => undefined }) } },
    '../screen-styles/app/booking/navigate/detail/index': real('features/screen-styles/app/booking/navigate/detail/index.ts'),
    './pickupArrivalEstimate': real('features/passenger-navigation/pickupArrivalEstimate.ts'),
    './PassengerPickupEstimateBanner': real(after ? 'features/passenger-navigation/PassengerPickupEstimateBanner.tsx' : head.banner),
    './PassengerRideOverview': real(after ? 'features/passenger-navigation/PassengerRideOverview.tsx' : head.overview),
    // Before: the share tile was its own component. After: its guard is a hook of the panel, so it runs on this harness.
    ...(after ? {} : { '@/components/trip/TripShareAction': real(head.share) }),
    './PassengerCoPassengersAccess': { PassengerCoPassengersAccess: CoPassengers },
    './PassengerRideOptionsSheet': { PassengerRideOptionsSheet: () => null },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: Recovery },
    '@/components/trip/PausedPassengerRideNotice': { PausedPassengerRideNotice: () => null },
    '../request-detail/ChangeRequestDriverButton': { PickupDriverChange: () => null },
    '@/features/destination-change/PassengerDestinationChange': { PassengerDestinationChange: () => null },
    '@/features/ride-waiting/PassengerRideWaiting': { PassengerRideWaitingStatus: () => null, PassengerRideWaitingActions: () => null },
    '@/hooks/ride-waiting/usePassengerRideWaiting': { usePassengerRideWaiting: () => ({ canRequest: sample.onboard, openRequest: noop }) },
    '@/hooks/destination-change/usePassengerDestinationChange': { usePassengerDestinationChange: () => ({ canRequest: sample.onboard, openPicker: noop }) },
    '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: ({ booking, compact, warningsOnly }) =>
      h(RidePaymentNoticeView, { compact, warningsOnly, notice: ridePaymentNotice(booking, undefined, false) }) },
  });
  const { PassengerNavigationInfoCard } = load(after ? 'features/passenger-navigation/PassengerNavigationInfoCard.tsx' : head.panel);
  const trip = { id: 'trip', status: 'ongoing', driverId: 'driver', departure: { address: 'Rond-point Victoire, Kalamu' },
    arrival: { address: 'Boulevard du 30 Juin, Gombe' }, driver: { id: 'driver', firstName: 'Conducteur', lastName: 'Exemple' },
    vehicle: { brand: 'Toyota', model: 'Ist', color: 'Gris', licensePlate: 'AB 1234 CD' } };
  const booking = { id: 'booking', tripId: 'trip', passengerId: 'passenger', status: 'accepted', numberOfSeats: 1, pickedUp: sample.onboard,
    passengerOrigin: 'Rond-point Victoire, Kalamu', passengerDestination: 'Boulevard du 30 Juin, Gombe', paymentMode: 'cash', paymentAmount: 5000 };
  const tree = hooks.render(() => PassengerNavigationInfoCard({
    data: { trip, booking, tripId: 'trip', bookingId: 'booking', passengerId: 'passenger', isScreenActive: true, isOnline: true,
      isTripOngoing: true, insets: { bottom: 16 }, refetchBooking: noop, refetchTrip: noop },
    state: { recoveryFix: null }, onContact: noop,
    presentation: { displayedRouteDuration: '18 min', displayedRouteDistance: '6,4 km', remainingDistanceMeters: 6400,
      isRoadRouteAvailable: true, canCancelPassengerTrip: true },
    interruption: { canRequestPassengerInterruption: sample.onboard, openPassengerInterruptionDialog: noop },
    tripActions: { handleShareTrip: async () => {}, confirmCancelPassengerTrip: noop },
    pickupEstimate: sample.onboard ? null : { status: 'estimated', value: '6 min', detail: '2,1 km par la route' },
  }));
  // A map placeholder above, as on the screen: the panel keeps its own height, capped by its share of the screen.
  const markup = renderToStaticMarkup(h(View, { style: { flex: 1 } }, h(View, { style: { flex: 1, backgroundColor: '#DDE7DD' } }),
    h(View, { id: 'panel' }, tree)));
  hooks.unmount();
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>${web.StyleSheet.getSheet().textContent}
    @font-face{font-family:Ionicons;src:url(data:font/ttf;base64,${font})}
    html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}body{font-family:Arial,sans-serif}
    </style><body><main id="root">${markup}</main><output id="report" hidden></output>
    <script>addEventListener('load',async()=>{
      await document.fonts.ready;
      const panel=document.getElementById('panel');
      const scroll=[...panel.querySelectorAll('div')].find(el=>['auto','scroll'].includes(getComputedStyle(el).overflowY));
      const frame=scroll.getBoundingClientRect();
      const buttons=[...panel.querySelectorAll('[role="button"]')];
      const seen=el=>{const r=el.getBoundingClientRect();return r.height>0&&r.top>=frame.top-0.5&&r.bottom<=frame.bottom+0.5&&r.left>=0&&r.right<=innerWidth+0.5};
      const report={width:innerWidth,height:innerHeight,panelHeight:Math.round(panel.getBoundingClientRect().height),
        hiddenBelowFold:scroll.scrollHeight-scroll.clientHeight,buttons:buttons.length,buttonsFullyVisible:buttons.filter(seen).length,
        horizontalOverflow:Math.max(0,document.body.scrollWidth-innerWidth)};
      document.getElementById('report').textContent=JSON.stringify(report);
    });</script></body></html>`;
}

async function main() {
  fs.mkdirSync(directory, { recursive: true });
  const head = headSources();
  const samples = [
    { name: 'onboard-360x640', width: 360, height: 640, scale: 1, onboard: true },
    { name: 'onboard-390x844', width: 390, height: 844, scale: 1, onboard: true },
    { name: 'onboard-390x844-text130', width: 390, height: 844, scale: 1.3, onboard: true },
    { name: 'pickup-360x640', width: 360, height: 640, scale: 1, onboard: false },
    { name: 'pickup-390x844', width: 390, height: 844, scale: 1, onboard: false },
    { name: 'pickup-360x800', width: 360, height: 800, scale: 1, onboard: false },
    { name: 'pickup-390x844-text130', width: 390, height: 844, scale: 1.3, onboard: false },
  ];
  const browser = await chromium(process.argv[2], fs.mkdtempSync(path.join(directory, 'capture-')));
  const reports = [];
  try {
    for (const sample of samples) for (const version of ['before', 'after']) {
      const name = `${sample.name}-${version}`;
      const file = path.join(directory, `${name}.html`);
      fs.writeFileSync(file, renderPanel(sample, version, head));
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
      if (!report) throw Error(`No report: ${name}`);
      reports.push({ name, ...JSON.parse(report) });
      const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(directory, `${name}.png`), Buffer.from(screenshot.data, 'base64'));
      await browser.send('Target.closeTarget', { targetId });
    }
  } finally {
    fs.writeFileSync(path.join(directory, 'measurements.json'), JSON.stringify(reports, null, 2));
    await browser.close();
  }
  console.table(reports);
}
if (require.main === module) void main().catch(error => { console.error(error); process.exitCode = 1; });
