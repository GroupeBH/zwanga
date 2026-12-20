/* global __dirname */
// Real admin handlers, synthetic React hooks. No API connection or persisted ride.
require('../../tests/helpers/localOnlyNetwork.cjs');
const { loader } = require('../../tests/helpers/loadTypeScript.cjs');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const path = require('node:path');
const backend = path.resolve(__dirname, '../../../zwanga-backend');
const server = createRequire(path.join(backend, 'package.json'));
server('ts-node').register({ transpileOnly: true, project: path.join(backend, 'tsconfig.json') });
server('reflect-metadata');
const { ValidationPipe } = server('@nestjs/common');
const { UpdateTripDto } = server('./src/trips/dto/trip.dto.ts');
const { assertTripDetailsEditable } = server('./src/trips/trip-lifecycle.policy.ts');

const id = require('node:crypto').randomUUID();
const trip = {
  id,
  status: 'upcoming',
  departureDate: '2030-02-06T23:00:42.123Z',
  createdAt: '2030-01-01T00:00:00.000Z',
  departureLocation: 'Site A',
  arrivalLocation: 'Site B',
  totalSeats: 3,
  availableSeats: 3,
  pricePerSeat: 1000,
  isFree: false,
};
const identity = (x) => x;
const { tripsApi } = loader({
  '../api/baseApi': {
    baseApi: { injectEndpoints: (config) => config.endpoints({ query: identity, mutation: identity }) },
  },
  '@/lib/utils/toList': {},
})('../zwanga-admin/lib/features/trips/tripsApi.ts');

function find(node, predicate) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, predicate);
      if (hit) return hit;
    }
  } else if (node?.props) {
    if (predicate(node)) return node.props;
    return find(node.props.children, predicate);
  }
}

function page(ride) {
  let index, request;
  const state = [];
  const mutation = () => [() => {}, {}];
  const jsx = (type, props) => ({ type, props });
  const { RidesPage } = loader({
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: {
      useMemo: (f) => f(),
      useState(initial) {
        const i = index++;
        if (!(i in state)) state[i] = initial;
        return [
          state[i],
          (v) => {
            state[i] = typeof v === 'function' ? v(state[i]) : v;
          },
        ];
      },
    },
    'next/navigation': {},
    'lucide-react': {},
    '@/lib/features/admin/insights': {
      buildTripLifecycleBuckets: () => [],
      getTripLifecycleStatus: (t) => t.status,
      getTripLifecycleLabel: identity,
    },
    '@/lib/features/admin/exportApi': { useExportAdminXlsMutation: mutation },
    '@/lib/features/trips/tripsApi': {
      useGetTripsPageQuery: () => ({ currentData: { trips: [ride], total: 1 } }),
      useUpdateAdminTripMutation: () => [
        (arg) => ({
          unwrap: async () => {
            request = tripsApi.updateAdminTrip.query(arg);
          },
        }),
        {},
      ],
      useDeactivateAdminTripMutation: mutation,
      useDeleteAdminTripMutation: mutation,
    },
    '@/lib/features/trips/useTripListFilters': {
      useTripListFilters: () => ({ query: { page: 1, lifecycleStatus: 'all' }, search: '' }),
    },
    '@/lib/utils/apiErrors': { getApiErrorStatus: () => undefined },
    '@/lib/utils/downloadBlob': {},
    '@/app/components/ui/Feedback': { notify: () => {} },
    '@/app/components/ui/Pagination': {},
    '../trips/TripStatement': {},
    '@/app/components/admin/OngoingTripsMap': {},
    '../styles/page.module.css': {},
    '@/app/components/ui/Skeleton': {},
  })('../zwanga-admin/app/(admin)/rides/page.tsx');
  const render = () => {
    index = 0;
    return RidesPage();
  };
  const edit = find(
    render(),
    (el) => el.type === 'button' && el.props.children === 'Modifier' && !el.props.disabled,
  );
  return {
    edit,
    async submit(expected, input, { price, status } = {}) {
      edit.onClick();
      const field = find(render(), (el) => el.props.type === 'datetime-local');
      assert.equal(field.value, expected);
      if (input) field.onChange({ target: { value: input } });
      const priceInput = find(render(), (el) => el.props.type === 'number' && el.props.min === 0);
      if (ride.tripRequestId) assert.equal(priceInput.disabled, true);
      if (price !== undefined) priceInput.onChange({ target: { value: String(price) } });
      const statusInput = find(render(), (el) => el.type === 'select' && el.props.value === ride.status);
      if (ride.status === 'upcoming')
        assert.equal(
          find(statusInput.children, (el) => el.props.value === 'completed'),
          undefined,
        );
      if (status) statusInput.onChange({ target: { value: status } });
      await find(render(), (el) => el.type === 'form').onSubmit({ preventDefault() {} });
      return request;
    },
  };
}

async function run() {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  const previous = process.env.TZ;
  try {
    for (const [zone, expected, shifted] of [
      ['UTC', '2030-02-06T23:00', '2030-02-07T04:00:00.000Z'],
      ['Africa/Kinshasa', '2030-02-07T00:00', '2030-02-07T03:00:00.000Z'],
      ['Africa/Lubumbashi', '2030-02-07T01:00', '2030-02-07T02:00:00.000Z'],
    ]) {
      process.env.TZ = zone;
      const request = await page(trip).submit(expected);
      assert.equal(request.url, '/admin/trips/' + id);
      assert.equal(request.method, 'PUT');
      const body = await pipe.transform(JSON.parse(JSON.stringify(request.body)), {
        type: 'body',
        metatype: UpdateTripDto,
      });
      assert.equal(body.departureDate, undefined);
      assert.equal(body.status, undefined);
      const changed = await page(trip).submit(expected, '2030-02-07T04:00');
      assert.equal(changed.body.departureDate, shifted);
      const price = await page(trip).submit(expected, undefined, { price: 2000 });
      assert.equal(price.body.pricePerSeat, 2000);
      assert.equal(price.body.departureDate, undefined);
      console.log('PASS', zone, { unchanged: 'omitted', changed: shifted });
    }
    process.env.TZ = 'UTC';
    const expected = '2030-02-06T23:00';
    const agreed = await page({ ...trip, tripRequestId: id }).submit(expected);
    assert.equal(agreed.body.pricePerSeat, undefined);
    assert.equal(agreed.body.isFree, undefined);
    assert.equal(await page(trip).submit(expected, undefined, { price: 2000, status: 'ongoing' }), undefined);
    assert.deepEqual((await page(trip).submit(expected, undefined, { status: 'ongoing' })).body, {
      status: 'ongoing',
    });
    assert.equal(await page(trip).submit(expected, undefined, { status: 'completed' }), undefined);
    const aboard = { ...trip, status: 'ongoing', bookings: [{ status: 'accepted', pickedUp: true }] };
    assert.equal(page(aboard).edit, undefined);
    assert.ok(page({ ...aboard, bookings: [{ status: 'accepted', pickedUp: true, droppedOff: true }] }).edit);
    console.log('PASS', 'agreed price, state transitions and pickup');
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
  for (const status of ['completed', 'cancelled', 'expired']) {
    const ride = { ...trip, status };
    const offered = Boolean(page(ride).edit);
    assert.throws(
      () => assertTripDetailsEditable(ride),
      (e) => e.response?.code === 'TRIP_NOT_EDITABLE',
    );
    assert.equal(offered, false);
    console.log('PASS', status, { editOffered: offered });
  }
}
run().catch((e) => {
  console.error(e.response ?? e);
  process.exitCode = 1;
});
