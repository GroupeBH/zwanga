const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createBookingClients } = require('../helpers/bookingTestClient.cjs');
const { loader } = require('../helpers/loadTypeScript.cjs');
const { startBookingBackend } = require('../helpers/bookingBackendFixture.cjs');
const load = loader();
const policy = load('features/trip-detail/bookingPriceProposal.ts');
const navigation = load('features/navigation/pendingBookingEntry.ts');
const card = load('features/notifications/driverNotificationCard.ts');
let backend, clients;
const mobile = actor => clients.mobile(actor);
before(async () => {
  const start = performance.now();
  backend = await startBookingBackend();
  clients = createBookingClients(backend.baseUrl);
  console.log(`Préparation PostgreSQL, API et client mobile en ${Math.round(performance.now() - start)} ms`);
}, { timeout: 180000 });
afterEach(() => {
  clients?.reset();
  assert.equal(backend?.blockedConnections(), 0, 'No external connection attempted');
});
after(async () => {
  const start = performance.now();
  await backend?.close();
  console.log(`Arrêt de la base et de l’API en ${Math.round(performance.now() - start)} ms`);
});

async function raw(actor, path, method = 'GET', body) {
  const response = await fetch(backend.baseUrl + path, { method, redirect: 'error',
    signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/json',
      ...(actor ? { Authorization: 'Bearer ' + actor.token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function create(f, proposedPricePerSeat = 2500, seats = 2) {
  const passenger = mobile(f.passenger), driver = mobile(f.driver);
  const booking = await passenger.call('createBooking', { tripId: f.trip.id,
    numberOfSeats: seats, paymentMode: 'cash',
    ...(proposedPricePerSeat == null ? {} : { proposedPricePerSeat }) });
  return { passenger, driver, booking };
}

test('mobile → HTTP → PostgreSQL → outbox → mobile routing → explicit consent → passenger fare', async () => {
  const f = await backend.fixture(), { passenger, driver, booking } = await create(f);
  assert.equal(booking.proposedPricePerSeat, 2500);
  assert.equal(booking.status, 'pending');
  assert.equal(policy.bookingPassengerTotal(booking, 3000), 5000);
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 4);
  const [invitation] = await backend.notices(booking.id);
  assert.equal(invitation.userId, f.driver.id);
  assert.equal(invitation.data.type, 'new_booking');
  assert.equal(invitation.data.ridePricePerSeat, '2500');
  assert.equal(invitation.data.ridePriceKind, 'budget');
  assert.equal(card.driverNotificationActions('booking', invitation.data).at(-1).pressAction.id, 'default');
  const pending = await driver.call('getBookingById', booking.id);
  const destination = await navigation.verifyPendingBookingEntry({ id: booking.id, key: `booking:${booking.id}` },
    f.driver.id, async () => pending, () => { throw Error('Trip already included'); });
  assert.deepEqual(destination, { pathname: '/trip/[id]',
    params: { id: f.trip.id, bookingId: booking.id, section: 'passengers' } });
  const accepted = await driver.call('acceptBooking', policy.bookingAcceptanceArgument(pending));
  assert.equal(accepted.status, 'accepted');
  assert.equal(Number(accepted.grossPaymentAmount), 5000);
  // Real first-trip policy is applied to the negotiated fare, not the public fare.
  assert.equal(policy.bookingPassengerTotal(accepted, 3000), 2000);
  const mine = await passenger.call('getMyBookingsForTrip', f.trip.id);
  assert.equal(policy.bookingPassengerTotal(mine[0], 3000), 2000);
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 2);
  assert.equal(Number((await backend.trip(f.trip.id)).pricePerSeat), 3000);
  const saved = await backend.booking(booking.id);
  assert.equal(saved.paidAt, null); assert.equal(saved.paymentTransactionId, null);
  assert.equal((await backend.notices(booking.id)).filter(n => n.data.type === 'booking_response').length, 1);
});

test('a published trip can be booked for a guest without an account, with contact disclosed to the driver only after acceptance', async () => {
  const f = await backend.fixture();
  const organizer = mobile(f.passenger), driver = mobile(f.driver);
  const users = backend.db.getRepository('User');
  const accounts = await users.count();
  const guest = { name: 'Invité Test', phone: '081 000 0000', consent: true };
  const { contact } = load('features/trip-request/guestPassenger.ts').guestDetails(guest);
  const body = { tripId: f.trip.id, numberOfSeats: 1, paymentMode: 'cash', guestPassenger: contact };
  const refused = await raw(f.passenger, '/bookings', 'POST', { ...body, guestPassenger: { ...contact, consent: false } });
  assert.equal(refused.status, 400);
  const booking = await organizer.call('createBooking', body);
  assert.equal(booking.passengerId, f.passenger.id);
  assert.equal(booking.isGuestRide, true);
  assert.equal(booking.status, 'pending');
  assert.deepEqual(booking.guestPassenger, { name: guest.name, phone: '+243810000000' });
  const pending = await driver.call('getBookingById', booking.id);
  assert.equal(pending.isGuestRide, true);
  assert.equal(pending.guestPassenger, undefined);
  assert.equal(JSON.stringify(await backend.notices(booking.id)).includes(contact.phone), false);
  await driver.call('acceptBooking', booking.id);
  const accepted = await driver.call('getBookingById', booking.id);
  assert.equal(accepted.status, 'accepted');
  assert.deepEqual(accepted.guestPassenger, booking.guestPassenger);
  const [mine] = await organizer.call('getMyBookingsForTrip', f.trip.id);
  assert.equal(mine.isGuestRide, true);
  assert.equal(mine.passengerId, f.passenger.id);
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 3);
  assert.equal(await users.count(), accounts);
});

test('confirmed dropoff on a full ongoing trip allows the released seat to be booked again before payment', async () => {
  const f = await backend.fixture();
  const trips = backend.db.getRepository('Trip');
  await trips.update(f.trip.id, { totalSeats: 2, availableSeats: 2 });
  const { driver, passenger, booking } = await create(f, null, 1);
  const guestOwner = mobile(await backend.actor('passenger'));
  const guest = await guestOwner.call('createBooking', { tripId: f.trip.id, numberOfSeats: 1, paymentMode: 'cash',
    guestPassenger: { name: 'Invité Test', phone: '0810000000', consent: true } });
  await driver.call('acceptBooking', booking.id);
  await driver.call('acceptBooking', guest.id);
  await trips.update(f.trip.id, { status: 'ongoing', startedAt: new Date() });
  const seats = async () => (await backend.trip(f.trip.id)).availableSeats;
  const stage = (actor, stage, bookingId = booking.id) => ({
    actorUserId: actor.id, bookingId, stage, decision: 'confirm', eventId: randomUUID(), occurredAt: new Date().toISOString(),
  });
  await driver.call('declareRideStage', stage(f.driver, 'pickup'));
  await passenger.call('declareRideStage', stage(f.passenger, 'pickup'));
  await driver.call('declareRideStage', stage(f.driver, 'pickup', guest.id));
  assert.equal(await seats(), 0);
  const first = await driver.call('declareRideStage', stage(f.driver, 'dropoff'));
  assert.equal(first.dropoff.status, 'awaiting_other');
  assert.equal(await seats(), 0);
  await backend.cacheDiscovery();
  assert.deepEqual(await backend.discovery(), []);
  const exit = stage(f.passenger, 'dropoff');
  await Promise.all([passenger.call('declareRideStage', exit), passenger.call('declareRideStage', exit)]);
  assert.equal(await seats(), 1);
  assert.ok((await backend.discovery()) == null, 'the full-trip discovery snapshot must no longer be served');
  assert.equal((await backend.booking(booking.id)).paidAt, null);
  assert.equal((await backend.booking(guest.id)).status, 'accepted');
  const requestSeat = async () => mobile(await backend.actor('passenger')).call('createBooking',
    { tripId: f.trip.id, numberOfSeats: 1, paymentMode: 'cash' });
  const candidates = [await requestSeat(), await requestSeat()];
  const results = await Promise.allSettled(candidates.map(b => driver.call('acceptBooking', b.id)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const pendingIndex = results.findIndex(result => result.status === 'rejected');
  assert.equal(results[pendingIndex].reason.status, 400);
  const waiting = candidates[pendingIndex];
  const accepted = candidates[results.findIndex(result => result.status === 'fulfilled')];
  assert.equal((await backend.booking(waiting.id)).status, 'pending');
  assert.equal((await backend.booking(accepted.id)).status, 'accepted');
  assert.equal((await backend.notices(waiting.id)).filter(n => n.data.type === 'booking_response').length, 0);
  assert.equal(await seats(), 0);
  await passenger.call('declareRideStage', exit);
  assert.equal(await seats(), 0, 'old replay cannot release a newly assigned seat');
  await driver.call('declareRideStage', stage(f.driver, 'dropoff', guest.id));
  assert.equal(await seats(), 1);
  assert.equal((await backend.trip(f.trip.id)).status, 'ongoing');
  assert.equal((await driver.call('acceptBooking', waiting.id)).status, 'accepted');
  assert.equal(await seats(), 0);
});

test('grouped driver read is scoped to the current driver, trip and live actions', async () => {
  const f = await backend.fixture();
  const { driver, booking } = await create(f, null, 1);
  const guest = await backend.actor('passenger');
  const other = await mobile(guest).call('createBooking',
    { tripId: f.trip.id, numberOfSeats: 1, paymentMode: 'cash' });
  await driver.call('acceptBooking', booking.id);
  await driver.call('acceptBooking', other.id);
  const tripId = f.trip.id, driverId = f.driver.id;
  const path = '/bookings/trip/' + tripId + '/driver-actions';
  assert.equal((await raw(null, path)).status, 401);
  assert.equal((await raw(f.driver, path)).status, 404);
  await backend.db.getRepository('Trip').update(tripId, { status: 'ongoing', startedAt: new Date() });
  assert.equal((await raw(f.passenger, path)).status, 404);
  assert.equal((await raw(await backend.actor('driver'), path)).status, 404);
  const bookings = backend.db.getRepository('Booking');
  await bookings.update(booking.id, { pickedUp: true });
  await bookings.update(other.id, { driverPickupArrivedAt: new Date() });
  const scope = { tripId, bookingIds: [booking.id, other.id] };
  const read = () => driver.call('getDriverRideActions', scope);
  assert.equal((await read())[other.id].waiting.pickup.status, 'waiting');
  await bookings.update(other.id, { pickedUp: true });
  const expiresAt = new Date(Date.now() + 60000);
  const stops = backend.db.getRepository('BookingWait');
  const stop = await stops.save({ bookingId: booking.id, tripId, driverId, passengerId: f.passenger.id,
    kind: 'stop', status: 'requested', expiresAt, freeMinutes: 5, maxBillableMinutes: 55, ratePerMinute: 100 });
  const changes = backend.db.getRepository('BookingDestinationChange');
  const change = await changes.save({
    bookingId: other.id, tripId, driverId, passengerId: guest.id,
    status: 'pending_driver', previousDestinationPoint: f.trip.arrivalPoint, proposedDestination: 'Destination B',
    proposedDestinationPoint: { type: 'Point', coordinates: [15.4, -4.4] },
    quoteLocation: f.trip.arrivalPoint, quoteLocationUpdatedAt: new Date(), previousGrossAmount: 10000,
    previousPassengerAmount: 10000, proposedGrossAmount: 12000, proposedPassengerAmount: 12000,
    proposedSubsidyAmount: 0, pricePerKilometer: 1000, originalRouteMeters: 10000,
    travelledRouteMeters: 2000, oldRemainingRouteMeters: 8000, newRemainingRouteMeters: 10000,
    proposedRouteMeters: 12000, expiresAt,
  });
  const result = await read();
  assert.equal(result[booking.id].waiting.stop.id, stop.id);
  assert.equal(result[booking.id].destinationChange, null);
  assert.equal(result[other.id].destinationChange.id, change.id);
  assert.equal(result[other.id].destinationChange.proposedPassengerAmount, 12000);
  assert.equal(result[other.id].waiting.stop, null);
  const wire = await raw(f.driver, path);
  assert.doesNotMatch(JSON.stringify(wire.body), /passengerId|driverId|quoteLocation|grossAmount|separations/i);
  await changes.update(change.id, { expiresAt: new Date(0) });
  await stops.update(stop.id, { expiresAt: new Date(0) });
  const expired = await read();
  assert.equal(expired[booking.id].waiting.stop, null);
  assert.equal(expired[other.id].destinationChange, null);
  assert.equal((await stops.findOneByOrFail({ id: stop.id })).status, 'requested');
  await stops.update(stop.id, { status: 'active', startedAt: new Date() });
  await bookings.update(other.id, { droppedOff: true });
  const active = await read();
  assert.equal(active[booking.id].waiting.stop.status, 'active');
  assert.equal(active[other.id], undefined);
});

test('paired GPS movement and intermediate stop advance both clients without declarations', async t => {
  const f = await backend.fixture();
  const { driver, passenger, booking } = await create(f, null, 2);
  const other = await mobile(await backend.actor('passenger')).call('createBooking',
    { tripId: f.trip.id, numberOfSeats: 2, paymentMode: 'cash' });
  await driver.call('acceptBooking', booking.id);
  await driver.call('acceptBooking', other.id);
  const trips = backend.db.getRepository('Trip'), bookings = backend.db.getRepository('Booking');
  const point = m => ({ type: 'Point', coordinates: [15.3 + m / 111000, -4.32] });
  const base = Date.now() - 50_000;
  await trips.update(f.trip.id, { status: 'ongoing', startedAt: new Date(base - 1000) });
  await bookings.update(booking.id, { passengerDestinationPoint: point(320) });
  const samples = [];
  let candidate;
  const history = {
    getDriverLocationHistory: async () => ({ samples, current: samples.at(-1), previous: samples.at(-2) }),
    getPassengerLocationHistory: async () => ({ samples }),
    getBoardingCandidate: async () => candidate,
    saveBoardingCandidate: async (_trip, _driver, _passenger, value) => { candidate = value; },
  };
  const { boarding, dropoff, refresh } = backend.gpsServices(history);
  const snapshot = async () => (await backend.autoProgress.findBookings(f.trip.id)).find(b => b.id === booking.id);
  const events = [];
  t.mock.timers.enable({ apis: ['Date'], now: base });
  try {
    for (let i = 0; i <= 10; i++) {
      if (i) t.mock.timers.tick(5000);
      const current = point(Math.min(320, i * 40)), at = new Date();
      samples.push({ longitude: current.coordinates[0], latitude: current.coordinates[1],
        accuracyMeters: 5, headingDegrees: 90, speedMetersPerSecond: i === 0 || i > 8 ? 0 : 8, recordedAt: at.toISOString() });
      await trips.update(f.trip.id, { currentLocation: current, lastLocationUpdateAt: at });
      await bookings.update(booking.id, { passengerCurrentLocation: current, passengerLastLocationUpdateAt: at });
      const live = await snapshot();
      if (!live) break;
      const event = await boarding.tryConfirmAutomaticPickup(live, refresh) ??
        await dropoff.tryConfirmAutomaticDropoff(live, refresh);
      if (event) events.push(event.type);
      if (i === 8) {
        assert.deepEqual(events, ['pickup_confirmed']);
        assert.equal((await backend.trip(f.trip.id)).availableSeats, 0);
        for (const client of [driver, passenger]) {
          const currentBooking = await client.call('getBookingById', booking.id);
          assert.equal(currentBooking.pickedUp, true);
          assert.equal(currentBooking.droppedOff, false);
        }
      }
    }
  } finally { t.mock.timers.reset(); }
  assert.deepEqual(events, ['pickup_confirmed', 'dropoff_confirmed']);
  for (const client of [driver, passenger]) {
    assert.equal((await client.call('getBookingById', booking.id)).droppedOff, true);
  }
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 2);
  assert.equal((await backend.booking(other.id)).pickedUp, false);
  assert.equal((await backend.booking(booking.id)).paidAt, null);
});

test('a GPS-confirmed group exit releases its seats atomically, once, only with fresh evidence', async () => {
  const f = await backend.fixture();
  const { driver, booking } = await create(f, null, 2);
  await driver.call('acceptBooking', booking.id);
  await backend.db.getRepository('Trip').update(f.trip.id, { status: 'ongoing', startedAt: new Date() });
  const bookings = backend.db.getRepository('Booking');
  const now = new Date();
  await bookings.update(booking.id, { pickedUp: true, pickedUpAt: now,
    passengerCurrentLocation: f.trip.arrivalPoint, passengerLastLocationUpdateAt: new Date(now.getTime() - 180000) });
  const current = await backend.booking(booking.id);
  const confirm = () => backend.autoProgress.confirmDropoff(current, {
    status: 'completed', pickedUp: true, pickedUpAt: now, passengerDestinationApproachNotifiedAt: now,
    droppedOff: true, droppedOffAt: now, dropoffDetectionMethod: 'automatic_driver_destination',
  }, current.passengerDestinationPoint);
  assert.equal(await confirm(), false);
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 2);
  await bookings.update(booking.id, { passengerLastLocationUpdateAt: new Date() });
  const results = await Promise.all([confirm(), confirm()]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 4);
  assert.equal((await backend.booking(booking.id)).status, 'completed');
});

// Reuse the suite's isolated cluster, schema and API. Each test owns a distinct trip.
async function rejectedDestination(t) {
  const f = await backend.fixture();
  const other = await backend.actor('passenger');
  const trips = backend.db.getRepository('Trip');
  const currentLocation = { type: 'Point', coordinates: [15.32, -4.32] };
  await trips.update(f.trip.id, { totalSeats: 2, availableSeats: 0, status: 'ongoing', startedAt: new Date(),
    currentLocation, lastLocationUpdateAt: new Date(), pricePerSeat: 10000 });
  const [booking, staying] = await backend.db.getRepository('Booking').save([f.passenger, other].map(user => ({
    tripId: f.trip.id, passengerId: user.id, numberOfSeats: 1, status: 'accepted', pickedUp: true,
    paymentAmount: 10000, grossPaymentAmount: 10000, paymentMode: 'cash', paymentStatus: 'pending',
  })));
  const change = await backend.db.getRepository('BookingDestinationChange').save({
    bookingId: booking.id, tripId: f.trip.id, driverId: f.driver.id, passengerId: f.passenger.id,
    status: 'rejected', previousDestinationPoint: f.trip.arrivalPoint, proposedDestination: 'Arrivée test 2',
    proposedDestinationPoint: { type: 'Point', coordinates: [15.4, -4.4] },
    quoteLocation: currentLocation, quoteLocationUpdatedAt: new Date(), previousGrossAmount: 10000,
    previousPassengerAmount: 10000, proposedGrossAmount: 12000, proposedPassengerAmount: 12000,
    proposedSubsidyAmount: 0, pricePerKilometer: 1000, originalRouteMeters: 10000,
    travelledRouteMeters: 2000, oldRemainingRouteMeters: 8000, newRemainingRouteMeters: 10000,
    proposedRouteMeters: 12000, expiresAt: new Date(),
  });
  // Only external routing, settlement and delivery are simulated. Node restores them after this test.
  t.mock.method(backend.service, 'calculateRouteDistanceMeters', async (_from, to) => {
    if (to.coordinates[0] === currentLocation.coordinates[0]) return 2000;
    assert.equal(to.coordinates[0], f.trip.arrivalPoint.coordinates[0]);
    return 10000;
  });
  const settle = t.mock.method(backend.service, 'settleDriverInterruptionFare', async () => {});
  t.mock.method(backend.service, 'notifyPassengerAboutPassengerInterruptionDecision', async () => {});
  const passenger = mobile(f.passenger), driver = mobile(f.driver);
  const input = { bookingId: booking.id, changeId: change.id, coordinates: { longitude: 15.32, latitude: -4.32 },
    observedAt: new Date().toISOString() };
  const seats = async () => (await trips.findOneByOrFail({ id: f.trip.id })).availableSeats;
  const verifyExit = async () => {
    assert.equal(await seats(), 1);
    assert.equal((await backend.booking(staying.id)).status, 'accepted');
    const saved = await backend.booking(booking.id);
    assert.equal(saved.status, 'completed');
    assert.equal(Number(saved.paymentAmount), 2000);
    assert.equal(saved.paidAt, null);
    assert.ok((await backend.discovery()) == null);
  };
  await backend.cacheDiscovery();
  return { passenger, driver, input, seats, verifyExit, settle };
}

test('early stop holds the seat until driver confirmation and releases it before collection', async t => {
  const { passenger, driver, input, seats, verifyExit, settle } = await rejectedDestination(t);
  const pending = await passenger.call('chooseDestinationRecovery', { ...input, mode: 'driver_stop' });
  assert.equal(pending.exited, false);
  assert.equal(await seats(), 0);
  assert.deepEqual(await backend.discovery(), []);
  await driver.call('confirmPassengerTripInterruption', input.bookingId);
  await verifyExit();
  assert.equal(settle.mock.callCount(), 1);
  const state = await passenger.call('getDestinationRecovery', input.bookingId);
  assert.equal(state.exited, true);
  assert.equal(state.canSearch, false);
});

test('concurrent safe exits after refusal release one seat, retain the fare and share a recovery', async t => {
  const { passenger, input, seats, verifyExit, settle } = await rejectedDestination(t);
  const preview = await passenger.call('getPassengerInterruptionFarePreview', input);
  const exit = { ...input, mode: 'passenger_exit', confirmedPassengerAmount: preview.passengerAmount };
  await assert.rejects(passenger.call('chooseDestinationRecovery', exit), error => error.status === 400);
  assert.equal(await seats(), 0);
  const confirm = () => passenger.call('chooseDestinationRecovery', { ...exit, safelyExited: true });
  const [a, b] = await Promise.all([confirm(), confirm()]);
  assert.ok(a.recoveryId);
  assert.equal(a.recoveryId, b.recoveryId);
  assert.equal(a.canSearch, true);
  assert.equal(a.amountDue, 2000);
  assert.equal(settle.mock.callCount(), 0);
  await verifyExit();
});

test('legacy/native acceptance cannot accept an unseen lower fare; exact acknowledgement succeeds', async () => {
  const f = await backend.fixture(), { driver, booking } = await create(f);
  for (const [route, body] of [['accept', {}], ['accept', { acceptedPricePerSeat: 2499 }],
    ['respond-invitation', { accept: true }], ['status', { status: 'accepted' }]]) {
    const r = await raw(f.driver, `/bookings/${booking.id}/${route}`, 'PUT', body);
    assert.equal(r.status, 409); assert.equal(r.body.code, 'BOOKING_PRICE_CONFIRMATION_REQUIRED');
  }
  assert.equal((await backend.booking(booking.id)).status, 'pending');
  assert.equal((await backend.notices(booking.id)).length, 1);
  await driver.call('acceptBooking', policy.bookingAcceptanceArgument(booking));
});

test('three concurrent acceptances and retry after lost response consume seats only once', async () => {
  const f = await backend.fixture(), { driver, booking } = await create(f);
  const arg = policy.bookingAcceptanceArgument(booking);
  const results = await Promise.all([1, 2, 3].map(() => driver.call('acceptBooking', arg)));
  assert.ok(results.every(b => b.status === 'accepted'));
  await driver.call('acceptBooking', arg); // simulate retry after committed response was lost
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 2);
  assert.equal((await backend.notices(booking.id)).filter(n => n.data.type === 'booking_response').length, 1);
});

test('rejecting the proposed price releases the pending booking and permits a normal new reservation', async () => {
  const f = await backend.fixture(), { passenger, driver, booking } = await create(f);
  await driver.call('rejectBooking', { id: booking.id, reason: 'Prix refusé pendant essai local' });
  assert.equal((await backend.booking(booking.id)).status, 'rejected');
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 4);
  const next = await passenger.call('createBooking', { tripId: f.trip.id, numberOfSeats: 1, paymentMode: 'cash' });
  assert.notEqual(next.id, booking.id); assert.equal(next.proposedPricePerSeat, null);
  const accepted = await driver.call('acceptBooking', next.id);
  assert.equal(Number(accepted.grossPaymentAmount), 3000);
  assert.equal(policy.bookingPassengerTotal(accepted), 1200);
});

test('unrelated driver cannot accept; passenger identity and total cannot be forged', async () => {
  const f = await backend.fixture(), { booking } = await create(f);
  assert.equal((await raw(f.stranger, `/bookings/${booking.id}/accept`, 'PUT', { acceptedPricePerSeat: 2000 })).status, 400);
  assert.equal((await raw(null, `/bookings/${booking.id}/accept`, 'PUT', {})).status, 401);
  const outsider = await backend.actor('passenger');
  for (const extra of [{ passengerId: f.passenger.id }, { paymentAmount: 1 }, { grossPaymentAmount: 1 }]) {
    assert.equal((await raw(outsider, '/bookings', 'POST', { tripId: f.trip.id,
      numberOfSeats: 1, proposedPricePerSeat: 2000, ...extra })).status, 400);
  }
  assert.equal((await backend.booking(booking.id)).status, 'pending');
});

test('invalid proposals fail through real DTO and business validation without an alert', async () => {
  const f = await backend.fixture(), start = await backend.notificationCount();
  for (const proposedPricePerSeat of [0, -1, 1.5, 2000, 3000, 4000, 100000000]) {
    const r = await raw(f.passenger, '/bookings', 'POST', { tripId: f.trip.id, numberOfSeats: 1, proposedPricePerSeat });
    assert.equal(r.status, 400, `Invalid proposal ${proposedPricePerSeat}`);
  }
  assert.equal(await backend.notificationCount(), start);
});

test('capacity race rolls back price and response; refresh shows unchanged pending booking', async () => {
  const f = await backend.fixture(), { driver, booking } = await create(f);
  const other = await backend.actor('passenger'), otherClient = mobile(other);
  const b2 = await otherClient.call('createBooking', { tripId: f.trip.id, numberOfSeats: 2, paymentMode: 'cash' });
  await driver.call('acceptBooking', b2.id);
  const third = await backend.actor('passenger'), thirdClient = mobile(third);
  const b3 = await thirdClient.call('createBooking', { tripId: f.trip.id, numberOfSeats: 1, paymentMode: 'cash' });
  await driver.call('acceptBooking', b3.id);
  await assert.rejects(driver.call('acceptBooking', policy.bookingAcceptanceArgument(booking)), e => e.status === 400);
  const refreshed = await driver.call('getBookingById', booking.id);
  assert.equal(refreshed.status, 'pending'); assert.equal(Number(refreshed.grossPaymentAmount), 6000);
  assert.equal((await backend.notices(booking.id)).length, 1);
  assert.equal((await backend.trip(f.trip.id)).availableSeats, 1);
});

test('closed or foreign booking never redirects the mobile to another driver trip', async () => {
  const f = await backend.fixture(), { driver, booking } = await create(f);
  const read = id => driver.call('getBookingById', id);
  const candidate = { id: booking.id, key: `booking:${booking.id}` };
  assert.equal(await navigation.verifyPendingBookingEntry(candidate, f.stranger.id, read, async () => null), null);
  await driver.call('rejectBooking', { id: booking.id, reason: 'Essai' });
  assert.equal(await navigation.verifyPendingBookingEntry(candidate, f.driver.id, read, async () => null), null);
});

test('HTTP booking details must not disclose another passenger reservation to an unrelated account', async () => {
  const f = await backend.fixture(), { booking, passenger, driver } = await create(f);
  const outsider = await backend.actor('passenger');
  // Prove both cold and shared warm-cache reads enforce the same ownership rules.
  for (const warm of [false, true]) {
    if (warm) {
      assert.equal((await passenger.call('getBookingById', booking.id)).id, booking.id);
      assert.equal((await driver.call('getBookingById', booking.id)).id, booking.id);
      assert.equal((await backend.cachedBooking(booking.id)).id, booking.id);
    }
    for (const actor of [f.stranger, outsider]) {
      const r = await raw(actor, `/bookings/${booking.id}`);
      const missing = await raw(actor, `/bookings/${randomUUID()}`);
      assert.equal(r.status, 404);
      assert.deepEqual(r.body, missing.body, 'Does not reveal whether the reservation exists');
      await assert.rejects(mobile(actor).call('getBookingById', booking.id), e => e.status === 404);
    }
  }
  assert.equal((await raw(null, `/bookings/${booking.id}`)).status, 401);
  assert.equal((await raw(f.passenger, '/bookings/not-a-uuid')).status, 400);
});

test('revoked trip ownership cannot be recovered from an old cached booking', async () => {
  const f = await backend.fixture(), { booking, driver } = await create(f);
  await driver.call('getBookingById', booking.id);
  assert.equal((await backend.cachedBooking(booking.id)).trip.driverId, f.driver.id);
  // Only this synthetic database row changes; deliberately leave its old cache intact.
  await backend.db.getRepository('Trip').update(f.trip.id, { driverId: f.stranger.id });
  await assert.rejects(driver.call('getBookingById', booking.id), e => e.status === 404);
  assert.equal((await backend.cachedBooking(booking.id)).trip.driverId, f.driver.id);
});
