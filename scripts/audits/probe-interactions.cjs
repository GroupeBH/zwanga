/* global __dirname */
// Diagnostic local. Nest/RTK et règles métier réels, identités et stockage simulés.
require('../../tests/helpers/localOnlyNetwork.cjs');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const backend = path.resolve(__dirname, '../../../zwanga-backend');
const server = createRequire(path.join(backend, 'package.json'));
server('ts-node').register({ transpileOnly: true, project: path.join(backend, 'tsconfig.json') });
server('reflect-metadata');
const load = (file) => server('./src/' + file + '.ts');

function definitions(filename, base) {
  let endpoints;
  const identity = (config) => config;
  const baseApi = {
    injectEndpoints(config) {
      endpoints = config.endpoints({ query: identity, mutation: identity });
      return {};
    },
  };
  loader({ [base]: { baseApi } })(filename);
  return endpoints;
}

async function appointment() {
  const mobile = definitions('store/api/proServicesApi.ts', './baseApi');
  const admin = definitions('../zwanga-admin/lib/features/proServices/proServicesApi.ts', '../api/baseApi');
  const { Test } = server('@nestjs/testing');
  const { ValidationPipe } = server('@nestjs/common');
  const { Reflector } = server('@nestjs/core');
  const { RolesGuard } = load('common/guards/roles.guard');
  const { JwtAuthGuard } = load('common/guards/jwt-auth.guard');
  const { UserRole } = load('users/entities/user.entity');
  const { DocumentIntakeController } = load('pro-services/document-intake.controller');
  const { DocumentIntakeService } = load('pro-services/document-intake.service');
  const id = randomUUID(),
    slotId = randomUUID();
  const users = { driver: randomUUID(), admin: randomUUID() };
  const calls = [];
  const service = {
    appointment(...args) {
      calls.push(args);
      return { id };
    },
  };
  const context = await Test.createTestingModule({
    controllers: [DocumentIntakeController],
    providers: [{ provide: DocumentIntakeService, useValue: service }],
  })
    .overrideGuard(JwtAuthGuard)
    .useValue({ canActivate: () => true })
    .compile();
  const app = context.createNestApplication({ logger: false });
  try {
    app.use((req, _res, next) => {
      const role = req.headers['test-role'];
      req.user = { userId: users[role], role };
      next();
    });
    app.useGlobalGuards(new RolesGuard(app.get(Reflector)));
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
    await app.listen(0, '127.0.0.1');
    const http = server('supertest')(app.getHttpServer());
    const send = (q, role) => http[q.method.toLowerCase()](q.url).set('test-role', role).send(q.body);
    const startsAt = new Date(Date.now() + 3600000).toISOString();
    const proposal = admin.proCaseAction.query({
      id,
      action: 'appointment',
      body: { digest: 'a'.repeat(64), previousId: '', startsAt, address: 'Site de test' },
    });
    await send(proposal, UserRole.DRIVER).expect(403);
    await send(proposal, UserRole.ADMIN).expect(201, { id });
    const revise = (previousState) => ({
      ...proposal,
      body: { ...proposal.body, previousId: slotId, previousState },
    });
    await send(revise('wrong'), UserRole.ADMIN).expect(400);
    await send(revise('reschedule'), UserRole.ADMIN).expect(201, { id });
    assert.equal(calls[1][2].previousState, 'reschedule');
    const reply = (answer) => mobile.respondAppointment.query({ id, slotId, answer });
    const forged = reply('confirmed');
    await send({ ...forged, body: { ...forged.body, startsAt } }, UserRole.DRIVER).expect(400);
    for (const answer of ['confirmed', 'reschedule']) {
      await send(reply(answer), UserRole.DRIVER).expect(201, { id });
    }
    assert.deepEqual(
      calls.map(([caseId, userId, body, byAdmin]) => [
        caseId,
        userId,
        body.startsAt || body.answer,
        Boolean(byAdmin),
      ]),
      [
        [id, users.admin, startsAt, true],
        [id, users.admin, startsAt, true],
        [id, users.driver, 'confirmed', false],
        [id, users.driver, 'reschedule', false],
      ],
    );
    assert.equal(calls[2][2].slotId, slotId);
  } finally {
    await app.close();
  }
}

async function documentFilters() {
  const admin = definitions('../zwanga-admin/lib/features/proServices/proServicesApi.ts', '../api/baseApi');
  const { ListServiceCasesDto } = load('pro-services/pro-service.dto');
  const { ValidationPipe } = server('@nestjs/common');
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  const filters = {
    search: 'Test',
    documentCode: 'permis',
    from: '2030-02-05T23:00:00.000Z',
    toExclusive: '2030-02-06T23:00:00.000Z',
  };
  const validate = (args) => pipe.transform(args, { type: 'query', metatype: ListServiceCasesDto });
  for (const endpoint of [admin.proCases, admin.exportCasesPage]) {
    const { url, params } = endpoint.query(filters);
    assert.equal(url, '/pro-services/admin/cases');
    const dto = await validate({ ...params });
    for (const key of Object.keys(filters)) assert.equal(dto[key], filters[key]);
  }
  await assert.rejects(validate({ from: 'invalid' }));
  await assert.rejects(validate({ search: 'x'.repeat(181) }));
}

// Two independent clients. A synthetic server changes state while the admin
// drawer is closed. Observe the result before and after an explicit refetch.
async function adminReopen() {
  const admin = createRequire(path.resolve(__dirname, '../../../zwanga-admin/package.json'));
  const { configureStore } = admin('@reduxjs/toolkit');
  const { createApi } = admin('@reduxjs/toolkit/query');
  const id = randomUUID();
  let reads = 0,
    state = 'proposed';
  const read = async (url) => {
    assert.equal(url, '/pro-services/admin/cases/' + id);
    reads++;
    return { data: { id, quote: { intake: { appointment: { state } } } } };
  };
  const api = loader({
    '@reduxjs/toolkit/query/react': { createApi, fetchBaseQuery: () => read },
    '../auth/authSlice': {},
    './sessionQuery': { withSessionRefresh: (query) => query },
    '@/lib/utils/cookies': { getRefreshToken: () => 'test' },
  })('../zwanga-admin/lib/features/proServices/proServicesApi.ts').proServicesApi;
  const store = configureStore({
    reducer: { [api.reducerPath]: api.reducer },
    middleware: (defaults) => defaults().concat(api.middleware),
  });
  const open = () => store.dispatch(api.endpoints.proCase.initiate(id));
  const status = (data) => data.quote.intake.appointment.state;
  try {
    const first = open();
    assert.equal(status(await first.unwrap()), state);
    first.unsubscribe();
    state = 'confirmed';
    const second = open();
    const observed = status(await second.unwrap());
    const onOpening = reads;
    const refreshed = status(await second.refetch().unwrap());
    second.unsubscribe();
    assert.equal(refreshed, state);
    console.log(observed === state ? 'FRESH' : 'STALE', { onOpening, observed, refreshed, reads });
    assert.equal(observed, state);
    assert.equal(onOpening, 2);
  } finally {
    store.dispatch(api.util.resetApiState());
  }
}

async function destination() {
  const { AutomaticDropoffService } = load('bookings/progression/automatic-dropoff.service');
  const point = (longitude) => ({ type: 'Point', coordinates: [longitude, -4.35] });
  const now = new Date(),
    oldPoint = point(15.32),
    newPoint = point(15.34);
  const booking = {
    id: randomUUID(),
    tripId: randomUUID(),
    status: 'accepted',
    pickedUp: true,
    passengerDestinationPoint: newPoint,
    trip: { status: 'ongoing', lastLocationUpdateAt: now, currentLocation: oldPoint, arrivalPoint: newPoint },
  };
  const updates = [];
  const service = new AutomaticDropoffService(
    {
      async confirmDropoff(...args) {
        updates.push(args);
        return true;
      },
    },
    { getDriverLocationHistory: async () => null },
  );
  const test = () => service.tryConfirmAutomaticDropoff(booking, async (b) => b);
  assert.equal(await test(), null);
  booking.trip.currentLocation = newPoint;
  assert.equal(await test(), null);
  booking.passengerCurrentLocation = newPoint;
  booking.passengerLastLocationUpdateAt = new Date(0);
  assert.equal(await test(), null);
  booking.passengerLastLocationUpdateAt = now;
  booking.passengerCurrentLocation = oldPoint;
  assert.equal(await test(), null);
  assert.equal(updates.length, 0);
  booking.passengerCurrentLocation = newPoint;
  assert.equal((await test())?.type, 'dropoff_confirmed');
  assert.equal(await test(), null);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0][2], newPoint);
}

async function receipt() {
  const { NotificationService } = load('notifications/notifications.service');
  const { NotificationStatus } = load('notifications/entities/notification.entity');
  const updates = [],
    revoked = [];
  const ticket = 'synthetic-ticket';
  const notification = {
    id: randomUUID(),
    userId: null,
    messageId: 'expo-ticket:' + ticket,
    status: NotificationStatus.SENT,
    fcmToken: 'synthetic-old-token',
    data: { type: 'app_update', installationId: randomUUID() },
  };
  let affected = 0;
  const repo = {
    manager: { query: async (...args) => revoked.push(args) },
    update: async (...args) => {
      updates.push(args);
      return { affected };
    },
  };
  const service = new NotificationService({ get: () => undefined }, repo, {}, {});
  service.claimExpoPushReceipts = async () => [notification];
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({
        data: { [ticket]: { status: 'error', details: { error: 'DeviceNotRegistered' } } },
      }),
    });
    await service.reconcileExpoPushReceipts();
    assert.equal(updates.length, 0);
    notification.errorMessage = 'EXPO_RECEIPT_CHECKING:' + randomUUID();
    await service.reconcileExpoPushReceipts();
    assert.equal(updates.length, 1);
    assert.equal(revoked.length, 0);
    affected = 1;
    await service.reconcileExpoPushReceipts();
    assert.equal(updates.length, 2);
    assert.equal(updates[1][0].errorMessage, notification.errorMessage);
    assert.equal(updates[1][1].status, NotificationStatus.FAILED);
    assert.equal(revoked.length, 1);
    assert.match(revoked[0][0], /AND "pushToken"=\$2/);
    assert.deepEqual(revoked[0][1], [notification.data.installationId, notification.fcmToken]);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function run() {
  for (const check of [appointment, documentFilters, adminReopen, destination, receipt]) {
    try {
      const result = await check();
      console.log(result === false ? 'FINDING' : 'PASS', check.name);
    } catch (error) {
      console.error('FAIL', check.name, error);
      process.exitCode = 1;
    }
  }
}
void run();
