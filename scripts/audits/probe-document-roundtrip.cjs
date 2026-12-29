/* global __dirname, Blob, FormData */
'use strict';
// Opt-in. Run from the mobile repository with the PostgreSQL binary directory.
// Only synthetic fixtures, an ephemeral database and in-memory attachments.
require('../../tests/helpers/localOnlyNetwork.cjs');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { mock } = require('node:test');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const { configureStore } = require('@reduxjs/toolkit');
const { createApi, fetchBaseQuery } = require('@reduxjs/toolkit/query');

const backend = path.resolve(__dirname, '../../../zwanga-backend');
const server = createRequire(path.join(backend, 'package.json'));
const { minimalEnvironment, restrictConnections } = server('./test/load/isolation.cjs');
const bin = process.argv[2];
if (!bin || !path.isAbsolute(bin)) throw Error('Specify the absolute path to the PostgreSQL bin directory.');
process.env = minimalEnvironment({ NODE_ENV: 'test', TZ: 'UTC', AWS_EC2_METADATA_DISABLED: 'true' });
server('ts-node').register({ transpileOnly: true, project: path.join(backend, 'tsconfig.json') });
server('reflect-metadata');
const load = (file) => server('./src/' + file + '.ts');
const { IsolatedPostgres } = server('./test/isolated-postgres.ts');
const { UserRole, User } = load('users/entities/user.entity');
const { KycDocument } = load('users/entities/kyc-document.entity');
const { EntitySchema } = server('typeorm');
const { AddProServices1780000041000 } = load('database/migrations/1780000041000-AddProServices');
const { DocumentPackEstimates1780000165000 } = load(
  'database/migrations/1780000165000-DocumentPackEstimates',
);
const { PRO_SERVICE_ENTITIES } = load('pro-services/pro-service.entities');
const { ProServiceStore } = load('pro-services/pro-service.store');
const { ProServiceWorkflow } = load('pro-services/pro-service.workflow');
const { ProServiceFinance } = load('pro-services/pro-service.finance');
const { ProServiceConfiguration } = load('pro-services/pro-service.configuration');
const { ProServicesController } = load('pro-services/pro-services.controller');
const { DocumentIntakeService } = load('pro-services/document-intake.service');
const { DocumentIntakeController } = load('pro-services/document-intake.controller');
const { DocumentCallbackController } = load('pro-services/document-callback.controller');
const { FileUploadService } = load('common/services/file-upload.service');
const { KycEvidenceService } = load('users/kyc-evidence/kyc-evidence.service');
const { contractDay } = load('pro-services/document-contract');
const { Test } = server('@nestjs/testing');
const { ValidationPipe } = server('@nestjs/common');
const { Reflector } = server('@nestjs/core');
const { RolesGuard } = load('common/guards/roles.guard');
const { JwtAuthGuard } = load('common/guards/jwt-auth.guard');
const { PassportModule, PassportStrategy } = server('@nestjs/passport');
const { ExtractJwt, Strategy } = server('passport-jwt');
const { JwtService } = server('@nestjs/jwt');
const sharp = server('sharp');
const secret = randomBytes(32).toString('hex');
const tokens = new JwtService({ secret });
class TestStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: secret,
      algorithms: ['HS256'],
    });
  }
  validate({ sub, role }) {
    return { userId: sub, role };
  }
}
async function fixture(cluster) {
  const db = await cluster.start();
  await db.destroy();
  db.setOptions({
    entities: [
      ...PRO_SERVICE_ENTITIES,
      new EntitySchema({
        name: 'User',
        target: User,
        tableName: 'users',
        columns: {
          id: { type: 'uuid', primary: true },
          isActive: { type: 'boolean' },
          status: { type: 'text' },
          isPhoneVerified: { type: 'boolean' },
        },
      }),
      new EntitySchema({
        name: 'KycDocument',
        target: KycDocument,
        tableName: 'kyc_documents',
        columns: {
          id: { type: 'uuid', primary: true },
          userId: { type: 'uuid' },
          status: { type: 'text' },
          createdAt: { type: 'timestamptz' },
        },
      }),
    ],
  });
  await db.initialize();
  await db.query(
    'CREATE TABLE kyc_documents (id uuid PRIMARY KEY, "userId" uuid, status text, "createdAt" timestamptz DEFAULT now())',
  );
  await db.query(
    'CREATE TABLE users (id uuid PRIMARY KEY, "isActive" boolean NOT NULL DEFAULT true, status text NOT NULL DEFAULT \'active\', "isPhoneVerified" boolean NOT NULL DEFAULT true)',
  );
  const runner = db.createQueryRunner();
  try {
    await new AddProServices1780000041000().up(runner);
    await new DocumentPackEstimates1780000165000().up(runner);
  } finally {
    await runner.release();
  }
  return db;
}
async function createServer(db) {
  const store = new ProServiceStore(db);
  const workflow = new ProServiceWorkflow(store);
  const storage = {
    saveFile: async file => {
      assert.equal(file.mimetype, 'image/jpeg');
      assert.ok(file.buffer.length > 0);
      return 'kyc/' + randomUUID() + '.jpg';
    },
    uploadFile: async () => 'pro/' + randomUUID(),
    deleteFile: async () => undefined,
    getPresignedUrl: async () => 'https://example.invalid/test',
  };
  const context = await Test.createTestingModule({
    imports: [PassportModule],
    controllers: [DocumentCallbackController, DocumentIntakeController, ProServicesController],
    providers: [
      { provide: FileUploadService, useValue: storage },
      { provide: KycEvidenceService, useValue: {} },
      TestStrategy,
      { provide: ProServiceStore, useValue: store },
      { provide: ProServiceWorkflow, useValue: workflow },
      { provide: ProServiceFinance, useValue: new ProServiceFinance(store, workflow) },
      { provide: ProServiceConfiguration, useValue: new ProServiceConfiguration(store) },
      { provide: DocumentIntakeService, useValue: new DocumentIntakeService(store, storage) },
    ],
  }).compile();
  const app = context.createNestApplication({ logger: false });
  const reflector = app.get(Reflector);
  app.useGlobalGuards(new JwtAuthGuard(reflector), new RolesGuard(reflector));
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  return app;
}

const cleanups = [];
function client(baseUrl, role, sub, admin = false) {
  const token = tokens.sign({ sub, role }, { expiresIn: '30m' });
  const baseApi = createApi({
    reducerPath: 'doc',
    keepUnusedDataFor: 0,
    baseQuery: fetchBaseQuery({
      baseUrl,
      prepareHeaders: (headers) => {
        headers.set('authorization', 'Bearer ' + token);
        return headers;
      },
    }),
    tagTypes: ['ProServices'],
    endpoints: () => ({}),
  });
  loader({ [admin ? '../api/baseApi' : './baseApi']: { baseApi } })(
    admin ? '../zwanga-admin/lib/features/proServices/proServicesApi.ts' : 'store/api/proServicesApi.ts',
  );
  const store = configureStore({
    reducer: { doc: baseApi.reducer },
    middleware: (get) => get({ serializableCheck: false }).concat(baseApi.middleware),
  });
  cleanups.push(() => store.dispatch(baseApi.util.resetApiState()));
  return async (name, arg) => {
    try {
      return await store
        .dispatch(baseApi.endpoints[name].initiate(arg, { forceRefetch: true, subscribe: false }))
        .unwrap();
    } catch (error) {
      throw Object.assign(new Error(name + ' HTTP ' + (error.status ?? error.name)), {
        status: error.status,
        cause: error,
      });
    }
  };
}
const denied = async (promise, ...codes) => assert.rejects(promise, (e) => codes.includes(e.status));
async function scenario(db, url) {
  const owner = randomUUID(),
    other = randomUUID(),
    operator = randomUUID(),
    supervisor = randomUUID();
  await db.query('INSERT INTO users(id) VALUES($1),($2),($3),($4)', [owner, other, operator, supervisor]);
  const user = client(url, UserRole.DRIVER, owner);
  const second = client(url, UserRole.DRIVER, other);
  const admin = client(url, UserRole.ADMIN, operator, true);
  const publisher = client(url, UserRole.SUPER_ADMIN, supervisor, true);
  const application = {
    fullName: 'Test applicant',
    phone: '+0000000000',
    vehicleDescription: '',
    plate: '',
    documents: ['carte-rose'],
    description: '',
  };
  const config = {
    office: 'Demo office',
    rccm: 'T-01',
    nationalId: 'T-02',
    taxId: 'T-03',
    representative: 'Demo signatory',
    capacity: 'Demo',
    dossierRateBps: 1000,
    creditRateBps: 2000,
    taxRateBps: 1600,
  };
  const publication = {
    enabled: true,
    previousVersion: '',
    version: 'v1',
    legalValidated: true,
    validationReference: 'test-only',
    text: 'Synthetic clauses for testing only. No legal significance.',
    catalogueVersion: 1,
    validityDays: 14,
    city: 'Test city',
    repaymentInstructions: 'Synthetic example',
    config,
    documents: [
      { vehicle: 'moto', code: 'carte-rose', pieces: ['Test ID'], priceMinor: 10000 },
      { vehicle: 'moto', code: 'assurance-auto', pieces: ['Test ID', 'Photo'] },
    ],
  };
  await denied(admin('publishDocumentIntake', publication), 403);
  await publisher('publishDocumentIntake', publication);
  const draft = {
    submissionKey: randomUUID(),
    version: 'v1',
    application: { ...application, documentVehicleType: 'moto', documents: ['carte-rose', 'assurance-auto'] },
    contactConsent: true,
    profile: {
      birthDate: '1990-01-01',
      birthPlace: 'Test',
      address: 'Demo only',
      identityType: 'Test',
      mobileMoney: '0000000000',
      vehicle: 'Model',
      chassis: 'TEST',
      plate: 'TEST',
      usage: 'privé',
      language: 'français',
    },
  };
  await denied(user('previewIntake', draft), 400, 403, 409);
  await db.query('INSERT INTO kyc_documents(id, "userId", status) VALUES ($1,$2,$3)', [
    randomUUID(),
    owner,
    'approved',
  ]);
  const preview = await user('previewIntake', draft);
  assert.deepEqual(preview.requiredPieces, ['Test ID', 'Photo']);
  console.log('OK publication, roles, KYC and preview');
  const body = {
    ...draft,
    digest: preview.digest,
    labels: preview.requiredPieces,
    signedName: application.fullName,
    mention: 'Lu et approuvé',
    mandateReviewed: true,
    informationConfirmed: true,
  };
  const files = await Promise.all(
    ['red', 'green'].map(
      async (background) =>
        new Blob(
          [
            await sharp({ create: { width: 20, height: 20, channels: 3, background } })
              .png()
              .toBuffer(),
          ],
          { type: 'image/png' },
        ),
    ),
  );
  function submit(count = 2) {
    const form = new FormData();
    form.append('data', JSON.stringify(body));
    files.slice(0, count).forEach((file, i) => form.append('files', file, i + '.png'));
    return user('signIntake', form);
  }
  await denied(submit(1), 400);
  const { id } = await submit();
  assert.ok(id);
  assert.equal((await submit()).id, id);
  const mobile = () => user('getProCase', id);
  const current = () => user('getCurrentDocumentCase');
  const detail = () => admin('proCase', id);
  const change = (action, body) => admin('proCaseAction', { id, action, body });
  const respond = (slotId, answer) => user('respondAppointment', { id, slotId, answer });
  await denied(second('getProCase', id), 404, 403);
  assert.equal((await current()).request.id, id);
  assert.deepEqual(
    (await admin('proCases', { search: application.fullName })).items.map((c) => c.id),
    [id],
  );
  const { quote } = await detail();
  assert.ok(quote.totalMinor > 0);
  assert.equal(quote.installments.length, 12);
  assert.equal(
    quote.installments.reduce((sum, i) => sum + i.amountMinor, 0),
    quote.totalMinor,
  );
  assert.equal((await mobile()).quote.totalMinor, quote.totalMinor);
  const { digest } = body;
  assert.equal(
    (await admin('documentAttachment', { id, index: 0, digest })).url,
    'https://example.invalid/test',
  );
  console.log('OK multipart signature, retry, ownership, list, attachments and schedule');
  const slot = {
    previousId: '',
    digest,
    startsAt: new Date(Date.now() + 600000).toISOString(),
    address: 'Test city',
  };
  await change('appointment', slot);
  const first = (await mobile()).quote.intake.appointment.id;
  await respond(first, 'reschedule');
  assert.equal((await detail()).quote.intake.appointment.state, 'reschedule');
  await denied(change('appointment', { ...slot, previousId: first, previousState: 'proposed' }), 409);
  await change('appointment', { ...slot, previousId: first, previousState: 'reschedule' });
  const slotId = (await mobile()).quote.intake.appointment.id;
  assert.notEqual(slotId, first);
  await denied(respond(first, 'confirmed'), 409);
  await respond(slotId, 'confirmed');
  assert.equal((await detail()).quote.intake.appointment.state, 'confirmed');
  console.log('OK appointment, rescheduling, stale actions and confirmation');
  const proof = {
    slotId,
    quoteVersion: 1,
    digest,
    identityChecked: true,
    signaturesChecked: true,
    piecesChecked: true,
    archiveReference: 'test-file',
    signedOn: contractDay(new Date(slot.startsAt)),
  };
  await denied(change('verify-signatures', proof), 400, 409);
  // Only the test process clock changes, including if the appointment is tomorrow.
  mock.timers.enable({ apis: ['Date'], now: Date.parse(slot.startsAt) + 1000 });
  try {
    await change('verify-signatures', proof);
  } finally {
    mock.timers.reset();
  }
  assert.equal((await mobile()).status, 'accepted');
  await denied(change('status', { status: 'processing', message: 'Test' }), 400, 409);
  const funding = {
    kind: 'funding',
    reference: 'demo-fund',
    evidence: 'Test evidence only',
    amountMinor: quote.totalMinor,
  };
  await change('ledger', funding);
  for (const status of ['processing', 'ready', 'completed']) {
    await change('status', { status, message: 'Test' });
    assert.equal((await mobile()).status, status);
  }
  assert.equal((await current()).request.id, id);
  assert.equal((await mobile()).finances.settled, false);
  await change('ledger', { ...funding, kind: 'repayment', reference: 'demo-repay' });
  assert.equal((await mobile()).finances.settled, true);
  assert.equal((await current()).request, null);
  console.log('OK ratification, simulated ledger, processing, completion and settlement');
}
async function run() {
  const cluster = new IsolatedPostgres(bin);
  let app, protection;
  try {
    const db = await fixture(cluster);
    app = await createServer(db);
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address();
    protection = restrictConnections([port, db.options.port]);
    await require('../../tests/integration/documentCallbackLocal.cjs')({
      db, sharp, denied, mobile: id => client('http://127.0.0.1:' + port, UserRole.DRIVER, id),
    });
    await scenario(db, 'http://127.0.0.1:' + port);
    assert.equal(protection.count(), 0);
  } finally {
    for (const cleanup of cleanups) cleanup();
    try {
      await app?.close();
    } finally {
      protection?.restore();
      await cluster.stop();
    }
  }
}
run().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
