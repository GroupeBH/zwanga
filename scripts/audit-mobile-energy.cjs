// Local CPU and scheduling probes only. No account, GPS hardware, network or backend.
const { Buffer } = require('node:buffer');
const { performance } = require('node:perf_hooks');
const assert = require('node:assert/strict');
const { loader } = require('../tests/helpers/loadTypeScript.cjs');
const load = loader();
const { shouldSendNearbyDriverPosition } = load('services/nearbyDriverLocationPolicy.ts');
const { driverWaitingPollMs } = load('features/ride-waiting/rideWaitingModel.ts');
const { driverDestinationChangePollMs } = load('features/destination-change/destinationChangeModel.ts');
const { driverRideActionsPollMs } = load('features/driver-navigation/driverRideActions.ts');
const { buildDriverStopRoute, nearestDriverStop } = load('features/driver-navigation/driverStopPlan.ts');
const { searchVehicles } = load('features/request-detail/requestSearchModel.ts');
const { clusterSearchVehicles } = load('features/request-detail/requestVehicleClusters.ts');

const position = metres => ({ latitude: -4.3, longitude: 15.3 + metres / 111000 });
const initial = Date.now();
function simulate(speed) {
  let previous = null, sentAt = 0, uploads = 0;
  for (let second = 0; second < 1800; second++) {
    const now = initial + second * 1000;
    const point = { coords: { ...position(second * speed), speed, accuracy: 10 }, timestamp: now };
    if (!shouldSendNearbyDriverPosition(previous, point, sentAt, now)) continue;
    uploads++;
    previous = point;
    sentAt = now;
  }
  return uploads;
}

function benchmark(label, count, fn) {
  for (let i = 0; i < 30; i++) fn(i);
  const samples = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    fn(i);
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  console.log(label, { n: count, medianMs: +samples[Math.floor(count / 2)].toFixed(4),
    p95Ms: +samples[Math.ceil(count * 0.95) - 1].toFixed(4) });
}

console.log(process.version, process.platform, 'Synthetic 30 min, 1 fix/s, instant ACK',
  { stationary: simulate(0), moving: simulate(8) });
for (const n of [1, 4, 8, 16]) {
  const rate = open => +(n * 60000 * (1 / driverWaitingPollMs(n, open) + 1 / driverDestinationChangePollMs(n))).toFixed(2);
  const rateWithBatch = open => driverRideActionsPollMs(n, open) ? 60000 / driverRideActionsPollMs(n, open) : rate(open);
  console.log('Expected reads/min (waiting + destination only)', { onboard: n, legacy: [rate(false), rate(true)],
    updated: [rateWithBatch(false), rateWithBatch(true)] });
}

const road = Array.from({ length: 5001 }, (_, i) => position(i * 5));
const points = Array.from({ length: 16 }, (_, i) => ({
  id: 'dropoff-' + i, booking: { id: String(i) }, type: 'dropoff',
  location: { lat: road[0].latitude, lng: road[2000 + i * 150].longitude },
}));
const plan = { points, candidates: points.map((_, i) => i) };
const build = () => buildDriverStopRoute(road, points, road.at(-1));
benchmark('Index 5000 segments + 16 stops', 100, build);
const route = build();
benchmark('One projection + ranking on retained index', 1000, i => {
  const fix = { coords: { ...road[i], speed: 5, heading: 90, accuracy: 8 }, timestamp: Date.now() };
  assert.equal(nearestDriverStop(plan, fix, undefined, route.at(fix)).index, 0);
});
const time = new Date(initial).toISOString();
const region = { ...position(0), latitudeDelta: 0.04, longitudeDelta: 0.04 };
const snapshot = { requestId: 'test', searching: true, generatedAt: time,
  vehicles: Array.from({ length: 500 }, (_, i) => ({ id: i.toString(16).padStart(64, '0'),
    vehicleType: 'car', positionUpdatedAt: time, latitude: -4.32 + (i % 20) / 500, longitude: 15.28 + i / 12500 })) };
const json = JSON.stringify(snapshot);
console.log('Map JSON bytes before transport compression', Buffer.byteLength(json));
benchmark('Parse + validate + group 500 vehicles', 500, () => {
  const vehicles = searchVehicles(JSON.parse(json), 'test', initial, initial);
  assert.equal(vehicles.length, 500);
  assert.ok(clusterSearchVehicles(vehicles, region).length <= 64);
});

async function probeWakeups() {
  const realNow = Date.now;
  let now = initial;
  Date.now = () => now;
  try {
    let writes = 0, reads = 0;
    const tracking = { bookingId: 'test', tripId: 'trip', waitForActiveTrip: false };
    const loadTask = loader({
      'react-native': { AppState: { currentState: 'background' } },
      'expo-location': {}, './driverGpsProfile': {}, './rideRequests': {}, '@/services/tokenRefresh': {},
      '@react-native-async-storage/async-storage': {
        getItem: async () => JSON.stringify({ tripId: 'trip', arrivalCoordinate: position(10000) }),
        setItem: async () => { writes++; },
      },
      '../tokenSession': { getTokenSessionVersion: () => 1 },
      '../tokenStorage': { getAccessToken: async () => 'synthetic' },
      '@/utils/jwt': { getUserIdFromToken: () => 'passenger' },
      '../rideAudioDiagnostics': { boundedRideAudio: promise => promise },
      './passengerTaskLifecycle': {}, '../foregroundRideAnnouncement': {},
      './passengerTrackingReads': {
        getBookingSnapshot: async () => {
          reads++;
          return { data: { id: tracking.bookingId, tripId: tracking.tripId, passengerId: 'passenger', status: 'accepted', pickedUp: true } };
        },
      },
    });
    const { evaluateBackgroundTripEnd } = loadTask('services/background/driverTripCompletion.ts');
    const { checkBackgroundPassengerApproach } = loadTask('services/background/passengerApproachWakeup.ts');
    for (let i = 0; i < 60; i++) {
      now += 1000;
      await evaluateBackgroundTripEnd('trip', [{ timestamp: now, coords: { ...position(i * 5), accuracy: 5 } }]);
      await checkBackgroundPassengerApproach(tracking);
    }
    console.log('60 simulated callbacks at 1 Hz, two independent roles', { driverCheckpointWrites: writes, onboardApproachReads: reads });
  } finally { Date.now = realNow; }
}
probeWakeups().catch(error => { console.error(error); process.exitCode = 1; });
