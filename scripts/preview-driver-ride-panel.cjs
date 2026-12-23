/* global __dirname */
// Driver navigation during an ongoing trip, before (HEAD) and after this change, with React Native Web and synthetic data:
// no map SDK, API, GPS, socket, voice or payment. Conditional cards that need the store are left out (listed in `standIns`).
// Web layout is not native validation. Usage: node scripts/preview-driver-ride-panel.cjs "<path to chrome.exe>" [--shared]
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
const directory = path.join(root, '.expo/driver-ride-panel-preview');
const h = React.createElement, noop = () => {};
const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
const font = fs.readFileSync(path.join(root, 'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf')).toString('base64');
const icons = { Ionicons: ({ name, size, color }) => h('span', { 'aria-hidden': true,
  style: { fontFamily: 'Ionicons', fontSize: size, color, flexShrink: 0, lineHeight: 1 } }, String.fromCodePoint(glyphs[name] ?? 63)) };
const standIns = ['DriverDestinationChangeRequests', 'DriverRideWaiting', 'DriverNearArrivalPaymentNotice', 'LocationAccessBanner',
  'TripDriverWithdrawal', 'DriverDropoffReceipts', 'ConfirmCashReceipt'];

// Driver files this change may touch, read from git into an ignored folder for the « before » render.
const files = {
  guidance: 'features/driver-navigation/DriverNavigationGuidance.tsx',
  panel: 'features/driver-navigation/DriverNavigationTopPanel.tsx',
  controls: 'features/driver-navigation/DriverNavigationControls.tsx',
  passengers: 'features/driver-navigation/DriverNavigationPassengersBar.tsx',
  layout: 'features/driver-navigation/driverNavigationLayout.ts',
};
function headSources() {
  const folder = path.join(directory, 'head');
  fs.mkdirSync(folder, { recursive: true });
  return Object.fromEntries(Object.entries(files).map(([key, file]) => {
    const target = path.join(folder, path.basename(file));
    fs.writeFileSync(target, execFileSync('git', ['show', `HEAD:${file}`], { cwd: root }));
    return [key, target];
  }));
}

function nativeFor(sample) {
  return { ...web, useWindowDimensions: () => ({ width: sample.width, height: sample.height, fontScale: sample.scale, scale: 1 }),
    // Same rule as React Native: the system text size, capped by maxFontSizeMultiplier when a label sets it.
    Text: ({ style, maxFontSizeMultiplier, ...props }) => {
      const flat = web.StyleSheet.flatten(style) || {};
      const scale = maxFontSizeMultiplier ? Math.min(sample.scale, maxFontSizeMultiplier) : sample.scale;
      return h(web.Text, { ...props, style: [style, {
        fontSize: (flat.fontSize || 14) * scale, ...(flat.lineHeight ? { lineHeight: flat.lineHeight * scale } : {}),
      }] });
    } };
}

function scenario(sample) {
  const now = Date.now();
  const trip = { id: 'trip', status: 'ongoing', driverId: 'driver', arrival: { address: 'Gare Centrale, Gombe' } };
  const pickupBooking = { id: 'a', tripId: 'trip', passengerId: 'pa', passengerName: 'Passager Exemple', status: 'accepted', numberOfSeats: 1,
    pickedUp: false, paymentMode: 'cash', paymentAmount: 3000, passengerOrigin: 'Rond-point Victoire, Kalamu', passengerDestination: 'Gare Centrale, Gombe' };
  const onboard = { ...pickupBooking, id: 'b', passengerId: 'pb', passengerName: 'Deuxième Passager', pickedUp: true, pickedUpAt: new Date(now - 6e5).toISOString() };
  const dropoffStop = { id: 'b:dropoff', type: 'dropoff', completed: false, booking: onboard, passenger: { name: onboard.passengerName },
    address: 'Boulevard du 30 Juin, Gombe', location: { lat: -4.3, lng: 15.3 } };
  const pickupStop = { id: 'a:pickup', type: 'pickup', completed: false, booking: pickupBooking, passenger: { name: pickupBooking.passengerName },
    address: pickupBooking.passengerOrigin, location: { lat: -4.33, lng: 15.31 } };
  const fix = latitude => ({ timestamp: now, coords: { latitude, longitude: 15.3, accuracy: 10 } });
  const state = { bookings: [pickupBooking, onboard], waypoints: [pickupStop, dropoffStop], currentWaypointIndex: 0, currentLocation: null, passengers: {} };
  if (sample.mode.startsWith('shared-')) {
    state.currentWaypointIndex = sample.mode === 'shared-pickup' ? 0 : 1;
    const stop = state.waypoints[state.currentWaypointIndex];
    stop.driverStep = { number: 2, total: 4, ranked: true };
    state.stopRoute = { positions: new Map([[stop.id, 620]]), project: () => ({ distanceFromStartMeters: 600 }) };
    state.currentLocation = { timestamp: now, coords: { latitude: stop.location.lat + 0.0002, longitude: stop.location.lng, accuracy: 10 } };
  }
  if (sample.mode === 'cruising' || sample.mode === 'dropoff') {
    Object.assign(state, { bookings: [onboard], waypoints: [dropoffStop], currentLocation: fix(sample.mode === 'cruising' ? -4.34 : -4.3015) });
  }
  if (sample.mode === 'pending') state.passengers = { activePendingBooking: { ...pickupBooking, id: 'new', passengerId: 'pn', passengerName: 'Nouveau Passager',
    status: 'pending', numberOfSeats: 2 }, pendingBookingQueueCount: 1,
  activePendingBookingPickupLabel: 'Avenue Kasa-Vubu, Kalamu', activePendingBookingDropoffLabel: 'Place de la Gare, Gombe' };
  if (sample.mode === 'done') {
    const paid = { ...onboard, status: 'completed', droppedOff: true, cashReceivedAt: new Date(now).toISOString() };
    Object.assign(state, { bookings: [paid], waypoints: [{ ...dropoffStop, completed: true, booking: paid }] });
  }
  return { trip, ...state };
}

function renderScreen(sample, version, head) {
  const after = version === 'after';
  const native = nativeFor(sample);
  const { View } = native;
  const s = scenario(sample);
  const reduxState = { auth: { user: { id: 'driver' } }, zwangaApi: { config: { online: true } }, rideRecovery: { userId: 'driver', entries: [] } };
  const shared = { 'react-native': native, '@expo/vector-icons': icons,
    'react-native-safe-area-context': { SafeAreaView: ({ edges: _edges, ...props }) => h(View, props) },
    '@/components/forms/FormLayout': { FormModal: () => null },
    '@/hooks/useAppIsActive': { useScreenIsActive: () => true },
    '@/hooks/navigation/useRideActionFeedback': { useRideActionFeedback: () => ({ saved: noop, failed: noop }) },
    '@/store/hooks': { useAppSelector: selector => selector(reduxState), useAppDispatch: () => noop },
    '@/store/api/rideRecoveryApi': { useGetRideDeclarationsQuery: () => ({ refetch: noop }) },
    '@/services/rideOutbox': { rideOutbox: { subscribe: () => noop } },
    '@/features/driver-payments/DriverBookingRevenue': { DriverBookingRevenue: () => null },
    '@/assets/images/map-markers/trip-detail-marker-departure.png': 1,
    '@/assets/images/map-markers/trip-detail-marker-passenger.png': 2,
    '@/assets/images/map-markers/trip-detail-marker-arrival.png': 3,
  };
  // Children are rendered by React; the two stateful panels run on the hook harness so the options menu can be opened.
  const child = loader(shared);
  // The HEAD copies live outside the source tree: their relative imports point back to the unchanged modules.
  const childMocks = { ...shared, './driverNavigationLayout': child(after ? files.layout : head.layout),
    './navigationBooking': child('features/driver-navigation/navigationBooking.ts'),
    '../screen-styles/app/trip/navigate/detail/index': child('features/screen-styles/app/trip/navigate/detail/index.ts'),
    './navigationPresentation': child('features/driver-navigation/navigationPresentation.ts'),
    './driverDropoffReceiptsModel': child('features/driver-navigation/driverDropoffReceiptsModel.ts'),
    './DriverInterruptionPrompt': child('features/driver-navigation/DriverInterruptionPrompt.tsx'),
    './DriverPendingBookingPrompt': child('features/driver-navigation/DriverPendingBookingPrompt.tsx') };
  const real = loader(childMocks);
  const { ridePaymentNotice } = real('features/ride-payment/ridePaymentNoticeModel.ts');
  const { RidePaymentNoticeView } = real('features/ride-payment/RidePaymentNoticeView.tsx');
  const panelMocks = { ...childMocks,
    './DriverNavigationPassengersBar': real(after ? files.passengers : head.passengers),
    './driverPendingBookingLayout': real('features/driver-navigation/driverPendingBookingLayout.ts'),
    './driverPaymentReminder': real('features/driver-navigation/driverPaymentReminder.ts'),
    '@/features/ride-recovery/RideRecoveryControl': real('features/ride-recovery/RideRecoveryControl.tsx'),
    '@/features/navigation/NavigationAssistanceButtons': real('features/navigation/NavigationAssistanceButtons.tsx'),
    '@/features/ride-payment/RidePaymentNotice': { RidePaymentNotice: ({ booking, compact, warningsOnly }) =>
      h(RidePaymentNoticeView, { compact, warningsOnly, notice: ridePaymentNotice(booking, undefined, false) }) },
    '@/components/location/LocationAccessBanner': { LocationAccessBanner: () => null },
    '@/features/destination-change/DriverDestinationChangeRequests': { DriverDestinationChangeRequests: () => null },
    '@/features/ride-waiting/DriverRideWaiting': { DriverRideWaiting: () => null },
    './DriverNearArrivalPaymentNotice': { DriverNearArrivalPaymentNotice: () => null },
    '@/features/request-detail/WithdrawRequestDriverButton': { TripDriverWithdrawal: () => null },
    './DriverDropoffReceipts': { DriverDropoffReceipts: () => null },
    './DriverDropoffReceiptsSheet': { DriverDropoffReceiptsSheet: () => null },
    '@/features/driver-payments/ConfirmCashReceipt': { ConfirmCashReceipt: () => null },
    '@/features/navigation/RideModal': { RideModal: () => null },
  };
  const panelHooks = hookHarness(), controlHooks = hookHarness();
  // The panel's own hook runs inside the panel, so it shares the panel's hook harness.
  const panelReact = { ...React, ...panelHooks.react };
  const visibility = loader({ ...childMocks, react: panelReact })('hooks/driver-navigation/usePassengerPanelVisibility.ts');
  const { DriverNavigationTopPanel } = loader({ ...panelMocks, react: panelReact,
    '@/hooks/driver-navigation/usePassengerPanelVisibility': visibility })(after ? files.panel : head.panel);
  const { DriverNavigationControls } = loader({ ...panelMocks, react: { ...React, ...controlHooks.react } })(after ? files.controls : head.controls);
  const { DriverNavigationGuidance } = real(after ? files.guidance : head.guidance);

  const insets = { top: 24, bottom: 16, left: 0, right: 0 };
  const completion = sample.mode === 'done' ? noop : undefined;
  const mapState = { waypoints: s.waypoints, currentWaypointIndex: s.currentWaypointIndex, currentLocation: s.currentLocation,
    isVoiceGuidanceEnabled: true, isSocketConnected: true, routeSectionFocus: 'next', isLoadingRoute: false,
    setPassengersPanelVisible: noop, setRouteSectionFocus: noop, setActiveWaypoint: noop, setWaypointModalVisible: noop };
  const foundation = {
    data: { trip: s.trip, tripId: 'trip', driverId: 'driver', bookings: s.bookings, insets, isScreenActive: true, isTripOngoing: true,
      tripArrivalCoordinate: { latitude: -4.3, longitude: 15.3 } },
    mapState, passengers: { passengerMapLocations: [{}], ...s.passengers },
    refs: { currentLocationRef: { current: s.currentLocation }, waypointModalVisibleRef: { current: false } },
    exitActions: { navigateHomeSafely: noop }, focusMapOnCoordinates: noop,
  };
  const passengerPresentation = { passengerStats: { totalPassengers: 2, inVehicle: 1, pendingPickups: 1, pendingDropoffs: 1, passengers: [] },
    fitVehicleAndPassengers: noop };
  const model = { session: { foundation, stopRoute: s.stopRoute, locationTracking: {} }, presentation: {}, passengerPresentation,
    bookingActions: { handleAcceptPendingBooking: noop, handleRejectPendingBooking: noop }, tripActions: {} };
  const assistance = { enabled: true, contactCount: sample.mode.startsWith('shared-') ? 2 : 1, openContact: noop, openContacts: noop, openSos: noop };
  const controlsProps = { foundation, passengerPresentation, forceRecalculateRoute: noop, canToggleRouteSections: true,
    voice: { toggleVoiceGuidance: noop }, onCompleteTrip: completion,
    tripActions: { handleShareTrip: async () => {}, handleEditTripFromNavigation: noop, handlePauseTripFromNavigation: noop } };
  const panel = panelHooks.render(() => DriverNavigationTopPanel({ model, assistance, onCompleteTrip: completion }));
  let controls = controlHooks.render(() => DriverNavigationControls(controlsProps));
  if (sample.menu) {
    const find = node => !node || typeof node !== 'object' ? null : Array.isArray(node) ? node.map(find).find(Boolean)
      : node.props?.accessibilityLabel === 'Options de navigation' ? node : find(node.props?.children);
    find(controls).props.onPress();
    controls = controlHooks.render(() => DriverNavigationControls(controlsProps));
  }
  const guidance = h(DriverNavigationGuidance, { insets, loading: false, rerouting: false, status: 'Trajet en cours', connection: 'Connecté',
    duration: '14 min', distance: '5,2 km', active: true, onExit: noop, onSos: noop, assistanceEnabled: true,
    step: { distance: { text: '200 m' }, html_instructions: 'Tournez à droite sur l’avenue de la Victoire', maneuver: 'turn-right' },
    nextStep: { html_instructions: 'Continuez sur le boulevard du 30 Juin' }, getManeuverIcon: () => 'arrow-redo' });
  const markup = renderToStaticMarkup(h(View, { style: { flex: 1, backgroundColor: '#DDE7DD' } },
    h('div', { id: 'guidance', style: { display: 'contents' } }, guidance),
    h('div', { id: 'panel', style: { display: 'contents' } }, panel),
    h('div', { id: 'dock', style: { display: 'contents' } }, controls)));
  panelHooks.unmount(); controlHooks.unmount();
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>${web.StyleSheet.getSheet().textContent}
    @font-face{font-family:Ionicons;src:url(data:font/ttf;base64,${font})}
    html,body,#root{height:100%;margin:0;overflow:hidden}#root{display:flex;flex-direction:column}body{font-family:Arial,sans-serif}
    </style><body><main id="root">${markup}</main><output id="report" hidden></output>
    <script>addEventListener('load',async()=>{
      await document.fonts.ready;
      const rect=el=>el.getBoundingClientRect();
      const inView=el=>{const r=rect(el);if(r.height<=0||r.top<0||r.bottom>innerHeight+0.5||r.left<0||r.right>innerWidth+0.5)return false;
        let p=el.parentElement;while(p){const o=getComputedStyle(p).overflowY;if(['auto','scroll','hidden'].includes(o)){const b=rect(p);if(r.top<b.top-0.5||r.bottom>b.bottom+0.5)return false;}p=p.parentElement;}return true;};
      const panel=document.querySelector('[data-testid="driver-navigation-top-panel"]');
      const guidance=document.querySelector('[data-testid="driver-navigation-guidance"]');
      const scrolls=[...panel.querySelectorAll('div')].filter(el=>['auto','scroll'].includes(getComputedStyle(el).overflowY));
      const buttons=[...document.querySelectorAll('[role="button"],[role="switch"]')];
      const label=el=>el.getAttribute('aria-label')||el.textContent.trim();
      const find=re=>buttons.find(el=>re.test(label(el)));
      const key={sos:/^SOS/,voice:/son|Guidage vocal/i,recenter:/Ma position|Centrer/,stops:/arrêts/i,more:/Options de navigation|Fermer les options/,
        contact:/^Contacter/,confirm:/^(Confirmer|Le passager)|Confirmer :|Confirmer l’arrivée/,finish:/^Terminer le trajet/,
        stop:/^(Arrêter le trajet|Voir la demande d’arrêt)/};
      const visible=Object.fromEntries(Object.entries(key).map(([k,re])=>{const el=find(re);return [k,el?inView(el):false];}));
      // Dock commands are tagged after this change; before it, they are the only commands outside the scrolling options popup.
      const dockRoot=document.querySelector('#dock');
      const scrolled=el=>{let p=el.parentElement;while(p&&p!==dockRoot){if(['auto','scroll'].includes(getComputedStyle(p).overflowY))return true;p=p.parentElement;}return false;};
      const tagged=[...document.querySelectorAll('#dock [data-testid^="driver-dock-"]')];
      const dock=tagged.length?tagged:[...document.querySelectorAll('#dock [role="button"],#dock [role="switch"]')].filter(el=>!scrolled(el));
      const menuItems=[...document.querySelectorAll('#dock [role="button"]')].filter(el=>!dock.includes(el));
      // The options popup: tagged after this change, the first clipping ancestor before it.
      const menuBox=el=>el.closest('[data-testid="driver-options-menu"]')||(()=>{let p=el.parentElement;
        while(p&&!(getComputedStyle(p).position==='absolute'&&getComputedStyle(p).overflow==='hidden'))p=p.parentElement;return p||el;})();
      const report={width:innerWidth,height:innerHeight,
        panelHidden:Math.max(0,...scrolls.map(el=>el.scrollHeight-el.clientHeight)),
        mapBand:Math.round(rect(panel).top-rect(guidance).bottom),
        dockButtons:dock.length,dockMinTarget:Math.round(Math.min(...dock.map(el=>Math.min(rect(el).width,rect(el).height)))),
        menuItems:menuItems.length,menuItemsVisible:menuItems.filter(inView).length,
        menuClipped:menuItems.length?Math.max(0,Math.round(Math.max(...menuItems.map(el=>rect(el).bottom))-rect(menuBox(menuItems[0])).bottom)):0,
        menuOverDirections:menuItems.length?Math.max(0,Math.round(rect(guidance).bottom-Math.min(...menuItems.map(el=>rect(el).top)))):0,
        sosSize:(()=>{const el=find(key.sos);return el?Math.round(rect(el).width)+'x'+Math.round(rect(el).height):null})(),
        visible,horizontalOverflow:Math.max(0,document.documentElement.scrollWidth-innerWidth)};
      document.getElementById('report').textContent=JSON.stringify(report);
    });</script></body></html>`;
}

async function main() {
  fs.mkdirSync(directory, { recursive: true });
  const sharedOnly = process.argv.includes('--shared');
  const head = sharedOnly ? null : headSources();
  const samples = [];
  for (const [width, height, scale] of [[320, 568, 1], [320, 568, 1.3], [360, 640, 1], [390, 844, 1], [390, 844, 1.3]]) {
    if (sharedOnly) {
      for (const mode of ['shared-pickup', 'shared-dropoff']) samples.push({ name: `${mode}-${width}x${height}${scale > 1 ? '-text130' : ''}`, width, height, scale, mode });
      continue;
    }
    for (const mode of ['pickup', 'cruising', 'dropoff', 'pending', 'done']) samples.push({ name: `${mode}-${width}x${height}${scale > 1 ? '-text130' : ''}`, width, height, scale, mode });
    samples.push({ name: `menu-${width}x${height}${scale > 1 ? '-text130' : ''}`, width, height, scale, mode: 'cruising', menu: true });
  }
  const browser = await chromium(process.argv[2], fs.mkdtempSync(path.join(directory, 'capture-')));
  const reports = [];
  try {
    for (const sample of samples) for (const version of sharedOnly ? ['after'] : ['before', 'after']) {
      const name = `${sample.name}-${version}`;
      const file = path.join(directory, `${name}.html`);
      fs.writeFileSync(file, renderScreen(sample, version, head));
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
      const parsed = JSON.parse(report);
      reports.push({ name, ...parsed });
      const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(directory, `${name}.png`), Buffer.from(screenshot.data, 'base64'));
      await browser.send('Target.closeTarget', { targetId });
    }
  } finally {
    fs.writeFileSync(path.join(directory, sharedOnly ? 'shared-measurements.json' : 'measurements.json'), JSON.stringify({ standIns, reports }, null, 2));
    await browser.close();
  }
  console.table(reports.map(({ visible, ...rest }) => ({ ...rest, atRest: Object.entries(visible).filter(([, v]) => v).map(([k]) => k).join(' ') })));
}
if (require.main === module) void main().catch(error => { console.error(error); process.exitCode = 1; });
