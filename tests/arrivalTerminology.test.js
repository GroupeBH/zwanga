const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { passengerPanelMocks } = require('./helpers/passengerPanelMocks.cjs');
const words = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join(' ')
  : node?.props ? words(node.props.children) : '';

test('passenger copy distinguishes travel, pending confirmation and confirmed arrival', () => {
  const hooks = hookHarness();
  const { PassengerNavigationInfoCard } = loader({ ...passengerPanelMocks(),
    react: { ...require('react'), ...hooks.react },
    'react-native': { ScrollView: 'ScrollView', useWindowDimensions: () => ({ height: 780 }), View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: { create: x => x } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/utils/reanimated': { __esModule: true, default: { View: 'AnimatedView' }, FadeInUp: { duration: () => ({ delay: () => null }) } },
    '../screen-styles/app/booking/navigate/detail/index': { styles: {} },
    '@/features/ride-recovery/RideRecoveryControl': { RideRecoveryControl: 'Recovery' },
    '@/components/trip/PausedPassengerRideNotice': { PausedPassengerRideNotice: 'PausedNotice' },
    '../request-detail/ChangeRequestDriverButton': { PickupDriverChange: 'PickupDriverChange' },
    '@/features/destination-change/PassengerDestinationChange': { PassengerDestinationChange: 'DestinationChange' }, '@/features/ride-waiting/PassengerRideWaiting': { PassengerRideWaitingStatus: 'RideWaitingStatus', PassengerRideWaitingActions: 'RideWaitingActions' },
    '@/hooks/ride-waiting/usePassengerRideWaiting': { usePassengerRideWaiting: params => ({ params }) },
  })('features/passenger-navigation/PassengerNavigationInfoCard.tsx');
  const booking = { id: 'booking', passengerOrigin: 'Départ', passengerDestination: 'Destination',
    pickedUp: true, pickedUpConfirmedByPassenger: true, droppedOff: false, droppedOffConfirmedByPassenger: false };
  const render = patch => words(hooks.render(() => PassengerNavigationInfoCard({ data: {
    booking: { ...booking, ...patch }, trip: { status: 'ongoing' }, insets: { bottom: 0 },
  }, state: {}, presentation: {}, interruption: {}, tripActions: {} })));
  // In transit the header title and the steps say « En route »; the panel no longer repeats it in a sentence.
  assert.doesNotMatch(render({}), /En route vers votre destination|Arrivée à destination confirmée|Trajet terminé/);
  assert.match(render({}), /Destination/);
  const pending = render({ droppedOffConfirmedByPassenger: true });
  assert.match(pending, /Votre arrivée est enregistrée/);
  assert.doesNotMatch(pending, /Arrivée à destination confirmée|Trajet terminé/);
  const confirmed = render({ droppedOff: true, droppedOffConfirmedByPassenger: true });
  assert.match(confirmed, /Vous êtes arrivé/);
  assert.doesNotMatch(confirmed, /en cours|Trajet terminé|dépose/i);
  hooks.unmount();
});

test('passenger-facing arrival labels avoid driver jargon; the driver waypoint uses plain language', () => {
  const scopes = ['passenger-navigation', 'ride-recovery'];
  for (const scope of scopes) {
    const folder = path.join(process.cwd(), 'features', scope);
    for (const file of fs.readdirSync(folder).filter(file => /\.tsx?$/.test(file))) {
      assert.doesNotMatch(fs.readFileSync(path.join(folder, file), 'utf8'), /\bd[ée]pos[ée]/iu, `${scope}/${file}`);
    }
  }
  assert.match(fs.readFileSync(path.join(process.cwd(), 'features/driver-navigation/NavigationWaypointModal.tsx'), 'utf8'), /Où déposer le passager/);
});
