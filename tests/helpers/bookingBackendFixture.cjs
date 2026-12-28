// Real controller, JWT guard, DTOs, service, subscriber and disposable PostgreSQL.
// Cache storage and external providers are replaced; no AppModule, .env or cron workers.
const path = require('node:path');
const { createRequire } = require('node:module');
const { randomBytes } = require('node:crypto');
const root = path.resolve(__dirname, '../../../zwanga-backend');
const backend = createRequire(path.join(root, 'package.json'));
backend('ts-node').register({ transpileOnly: true, project: path.join(root, 'tsconfig.json') });
backend('reflect-metadata');
const load = name => backend(path.join(root, name));
const { IsolatedPostgres } = load('test/isolated-postgres.ts');
const { restrictConnections } = load('test/load/isolation.cjs');
const { Test } = backend('@nestjs/testing');
const { getRepositoryToken } = backend('@nestjs/typeorm');
const { Logger, ValidationPipe } = backend('@nestjs/common');
const { ConfigService } = backend('@nestjs/config');
const { PassportModule, PassportStrategy } = backend('@nestjs/passport');
const { ExtractJwt, Strategy } = backend('passport-jwt');
const { JwtService } = backend('@nestjs/jwt');
const { typeOrmEntities } = load('src/database/entities.ts');
const { Booking } = load('src/bookings/entities/booking.entity.ts');
const { Trip } = load('src/trips/entities/trip.entity.ts');
const { User } = load('src/users/entities/user.entity.ts');
const { Notification } = load('src/notifications/entities/notification.entity.ts');
const { PassengerTripInterruptionRequest, DriverTripInterruptionRequest } = load('src/trips/entities/trip-interruption.entity.ts');
const { BookingsService } = load('src/bookings/bookings.service.ts');
const { BookingsController } = load('src/bookings/bookings.controller.ts');
const { DriverRideActionsController } = load('src/bookings/waiting/booking-waiting.controller.ts');
const { BookingWaitingService } = load('src/bookings/waiting/booking-waiting.service.ts');
const { BookingDestinationChangesController } = load('src/bookings/destination-changes/booking-destination-changes.controller.ts');
const { BookingDestinationChangesService } = load('src/bookings/destination-changes/booking-destination-changes.service.ts');
const { DestinationRecoveryService } = load('src/bookings/destination-changes/destination-recovery.service.ts');
const { CacheService } = load('src/common/services/cache.service.ts');
const { RideDeclarationsService } = load('src/ride-declarations/ride-declarations.service.ts');
const { RideDeclarationsController } = load('src/ride-declarations/ride-declarations.controller.ts');
const { DeclareRideStageService } = load('src/ride-declarations/commands/declare-ride-stage.service.ts');
const { TypeOrmRideDeclarationRepository } = load('src/ride-declarations/repositories/typeorm-ride-declaration.repository.ts');
const { TypeOrmAutomaticRideProgressRepository } = load('src/bookings/repositories/typeorm-automatic-ride-progress.repository.ts');
const { TypeOrmAutomaticBoardingRepository } = load('src/bookings/repositories/typeorm-automatic-boarding.repository.ts');
const { AutomaticBoardingService } = load('src/bookings/progression/automatic-boarding.service.ts');
const { AutomaticDropoffService } = load('src/bookings/progression/automatic-dropoff.service.ts');
const { TransactionalNotificationsSubscriber } = load('src/notifications/transactional-notifications.subscriber.ts');
const { BookingPriceProposal1780000113000 } = load('src/database/migrations/1780000113000-BookingPriceProposal.ts');
const { bookingDomainProviders } = require('./bookingDomainProviders.cjs');

async function startBookingBackend() {
  if (!process.env.AUDIT_POSTGRES_BIN) throw Error('Explicit disposable PostgreSQL binaries required');
  Logger.overrideLogger(false);
  const cluster = new IsolatedPostgres(process.env.AUDIT_POSTGRES_BIN);
  let app, protection, subscriber;
  const close = async () => {
    try { await app?.close(); subscriber?.onModuleDestroy(); }
    finally {
      protection?.restore();
      // Windows may retain a short-lived handle after pg_ctl has stopped the server.
      for (let attempt = 0; ; attempt++) {
        try { await cluster.stop(); break; }
        catch (error) {
          if (error.code !== 'EPERM' || attempt === 3) throw error;
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
    }
  };
  try {
    const db = await cluster.start(), repo = entity => db.getRepository(entity);
    protection = restrictConnections([db.options.port]);
    db.setOptions({ entities: typeOrmEntities }); await db.buildMetadatas();
    await db.query('CREATE EXTENSION postgis; CREATE EXTENSION "uuid-ossp"');
    await db.synchronize();
    await db.query('ALTER TABLE bookings DROP COLUMN "proposedPricePerSeat"');
    await db.transaction(manager => new BookingPriceProposal1780000113000().up(manager.queryRunner));
    subscriber = new TransactionalNotificationsSubscriber(db);
    // Real invalidation logic; serialized in-memory entries, no Redis or TTL clock.
    const entries = new Map();
    const cache = new CacheService({
      get: async key => entries.has(key) ? JSON.parse(entries.get(key)) : undefined,
      set: async (key, value) => { entries.set(key, JSON.stringify(value)); },
      del: async key => { entries.delete(key); },
    });
    const secret = randomBytes(32).toString('hex');
    class TestJwtStrategy extends PassportStrategy(Strategy) {
      constructor() { super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
        secretOrKey: secret, algorithms: ['HS256'], ignoreExpiration: false }); }
      validate(payload) { return { userId: payload.sub }; }
    }
    const module = await Test.createTestingModule({ imports: [PassportModule],
      controllers: [BookingsController, RideDeclarationsController, BookingDestinationChangesController, DriverRideActionsController],
      providers: [TestJwtStrategy, DestinationRecoveryService,
        { provide: BookingWaitingService, useValue: new BookingWaitingService(db, cache) },
        // The rejected change is seeded. Only the recovery endpoints are used here.
        { provide: BookingDestinationChangesService, useValue: {} },
        // Keep the real response interceptor and its fresh access-control query.
        ...[Booking, Trip, User, PassengerTripInterruptionRequest, DriverTripInterruptionRequest]
          .map(entity => ({ provide: getRepositoryToken(entity), useValue: repo(entity) })),
        { provide: backend('typeorm').DataSource, useValue: db },
        { provide: CacheService, useValue: cache },
        { provide: ConfigService, useValue: new ConfigService({
          FIRST_TRIP_SUBSIDY_ENABLED: true,
          // No message worker is registered. Guests exist only in this disposable database.
          GUEST_RIDES_ENABLED: 'true', ZWANGA_PUBLIC_WEB_URL: 'https://guest.example.test',
        }) },
        ...bookingDomainProviders(load),
        // Run the real declaration write and after-commit cache invalidation. No effects worker.
        { provide: RideDeclarationsService, inject: [BookingsService], useFactory: bookings =>
          new RideDeclarationsService(new DeclareRideStageService(new TypeOrmRideDeclarationRepository(db)),
            undefined, undefined, bookings) }],
    }).compile();
    const service = module.get(BookingsService);
    app = module.createNestApplication(); app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true,
      forbidNonWhitelisted: true, transformOptions: { enableImplicitConversion: true } }));
    await app.listen(0, '127.0.0.1');
    const port = app.getHttpServer().address().port;
    protection.restore(); protection = restrictConnections([db.options.port, port]);
    const jwt = new JwtService({ secret });
    const actor = async role => {
      const user = await repo(User).save({ firstName: 'Synthetic', lastName: role, role });
      return { id: user.id, token: jwt.sign({ sub: user.id }, { expiresIn: '15m' }) };
    };
    const fixture = async () => {
      const driver = await actor('driver'), passenger = await actor('passenger'), stranger = await actor('driver');
      const trip = await repo(Trip).save({ driverId: driver.id, departureLocation: 'Départ test',
        arrivalLocation: 'Arrivée test', departureDate: new Date(Date.now() + 3600000),
        totalSeats: 4, availableSeats: 4, pricePerSeat: 3000, status: 'upcoming',
        departurePoint: { type: 'Point', coordinates: [15.3, -4.32] },
        arrivalPoint: { type: 'Point', coordinates: [15.35, -4.34] } });
      return { driver, passenger, stranger, trip };
    };
    return { db, service, fixture, close, actor, baseUrl: `http://127.0.0.1:${port}/api/v1`,
      gpsServices(history) {
        return {
          boarding: new AutomaticBoardingService(new TypeOrmAutomaticBoardingRepository(repo(Booking), repo(User)),
            history, { get: () => undefined }),
          dropoff: new AutomaticDropoffService(new TypeOrmAutomaticRideProgressRepository(repo(Booking), db), history),
          refresh: async booking => { await service.invalidateBookingCaches(booking); return booking; },
        };
      },
      autoProgress: new TypeOrmAutomaticRideProgressRepository(repo(Booking), db),
      cacheDiscovery: () => cache.set(CacheService.getTripsListKey('discovery-v2'), [], 60),
      discovery: () => cache.get(CacheService.getTripsListKey('discovery-v2')),
      cachedBooking: id => cache.get(CacheService.getBookingKey(id)),
      blockedConnections: () => protection.count(),
      booking: id => repo(Booking).findOneByOrFail({ id }),
      trip: id => repo(Trip).findOneByOrFail({ id }),
      notificationCount: () => repo(Notification).count(),
      notices: bookingId => repo(Notification).createQueryBuilder('notice')
        .where("notice.data ->> 'bookingId' = :bookingId", { bookingId }).getMany(),
    };
  } catch (error) {
    try { await close(); } catch (cleanupError) { console.error('Disposable test cleanup:', cleanupError.message); }
    throw error;
  }
}
module.exports = { startBookingBackend };
