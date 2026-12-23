const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { canAutoDismissNavigationDialog, RIDE_INFORMATION_DURATION_MS } = loader()('features/dialogs/informationalDialog.ts');

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const h = hookHarness(), visibility = { value: true };
  const state = { active: true, version: 1, reader: false, closed: 0, subscriptions: 0, readerChanged: null };
  const load = loader({ react: { ...h.react, useContext: context => context.value },
    'react-native': { AccessibilityInfo: {
      isScreenReaderEnabled: () => state.readerRead ? state.readerRead() : Promise.resolve(state.reader),
      addEventListener: (_name, callback) => { state.readerChanged = callback; state.subscriptions++;
        return { remove: () => state.subscriptions-- }; },
    } },
    '@/hooks/useAppIsActive': { useAppIsActive: () => state.active },
    '@/services/tokenSession': { getTokenSessionVersion: () => state.version },
    './rideOverlayContext': { RideOverlayVisibilityContext: visibility },
  });
  const { RideInformationAutoDismiss } = load('features/navigation/RideInformationAutoDismiss.tsx');
  const props = { noticeKey: 'pickup:booking', onDismiss: () => state.closed++ };
  const render = () => h.render(() => RideInformationAutoDismiss(props));
  t.after(() => h.unmount());
  return { h, state, props, visibility, render, ready: async () => { render(); await Promise.resolve(); render(); } };
}

test('pure navigation information dismisses after six seconds, not on repeated renders', async t => {
  const f = fixture(t); await f.ready();
  t.mock.timers.tick(3000); f.props.onDismiss = () => f.state.closed++; f.render();
  t.mock.timers.tick(2999); assert.equal(f.state.closed, 0);
  t.mock.timers.tick(1); assert.equal(f.state.closed, 1);
  t.mock.timers.tick(30000); assert.equal(f.state.closed, 1);
  assert.equal(RIDE_INFORMATION_DURATION_MS, 6000);
});

for (const hidden of ['priority', 'background']) test(`no timeout while hidden by ${hidden}; resume gets a fresh reading interval`, async t => {
  const f = fixture(t); await f.ready(); t.mock.timers.tick(5000);
  if (hidden === 'priority') f.visibility.value = false; else f.state.active = false;
  f.render(); t.mock.timers.tick(60000); assert.equal(f.state.closed, 0);
  f.visibility.value = true; f.state.active = true; f.render();
  t.mock.timers.tick(5999); assert.equal(f.state.closed, 0);
  t.mock.timers.tick(1); assert.equal(f.state.closed, 1);
});

test('new passenger/stage gets a new deadline and old notice cannot close it', async t => {
  const f = fixture(t); await f.ready(); t.mock.timers.tick(5000);
  f.props.noticeKey = 'dropoff:other-booking'; f.render();
  t.mock.timers.tick(1000); assert.equal(f.state.closed, 0);
  t.mock.timers.tick(5000); assert.equal(f.state.closed, 1);
});

for (const change of ['unmount', 'session', 'disabled', 'no-key']) test(`no late dismissal after ${change}`, async t => {
  const f = fixture(t); await f.ready();
  if (change === 'unmount') f.h.unmount();
  if (change === 'session') f.state.version++;
  if (change === 'disabled') f.props.enabled = false;
  if (change === 'no-key') f.props.noticeKey = undefined;
  if (change !== 'unmount') f.render();
  t.mock.timers.tick(60000); assert.equal(f.state.closed, 0);
});

test('VoiceOver/TalkBack retain manual dismissal and listeners are removed on unmount', async t => {
  const f = fixture(t); f.state.reader = true; await f.ready();
  t.mock.timers.tick(60000); assert.equal(f.state.closed, 0);
  f.state.readerChanged(false); f.render(); t.mock.timers.tick(5000);
  f.state.readerChanged(true); f.render(); t.mock.timers.tick(60000);
  assert.equal(f.state.closed, 0); f.h.unmount(); assert.equal(f.state.subscriptions, 0);
});

test('a late initial accessibility read cannot override a screen-reader activation event', async t => {
  const f = fixture(t); let resolve;
  f.state.readerRead = () => new Promise(done => { resolve = done; });
  f.render(); f.state.readerChanged(true); f.render(); resolve(false);
  await Promise.resolve(); f.render(); t.mock.timers.tick(60000); assert.equal(f.state.closed, 0);
});

test('failed accessibility detection safely keeps manual dismissal', async t => {
  const f = fixture(t); f.state.readerRead = async () => { throw new Error('native unavailable'); };
  await f.ready(); await Promise.resolve(); f.render();
  t.mock.timers.tick(60000); assert.equal(f.state.closed, 0);
});

test('only passive info/success dialogs qualify, never consent, forms, errors or business actions', () => {
  for (const options of [{ title: 'Info' }, { title: 'Success', variant: 'success', actions: [{ label: 'Compris' }] }])
    assert.equal(canAutoDismissNavigationDialog(options), true);
  for (const patch of [{ variant: 'warning' }, { variant: 'danger' }, { autoDismiss: false },
    { dismissible: false }, { content: 'form' }, { previewImageUri: 'photo' },
    { actions: [{ label: 'Payer', onPress() {} }] }, { actions: [{ label: 'Annuler', variant: 'danger' }] },
    { actions: [{ label: 'Rester', autoClose: false }] }])
    assert.equal(canAutoDismissNavigationDialog({ title: 'Info', ...patch }), false);
});

test('navigation wrapper opts into passive dismissal without invoking callbacks', () => {
  const h = hookHarness(), dialogs = [];
  const { useNavigationDialog } = loader({ react: h.react,
    '@/components/ui/DialogProvider': { useDialog: () => ({ showDialog: value => dialogs.push(value) }) },
  })('hooks/navigation/useNavigationDialog.ts');
  const api = h.render(useNavigationDialog);
  api.showDialog({ title: 'Embarquement confirmé', variant: 'success' });
  api.showDialog({ title: 'Payer', variant: 'info', actions: [{ label: 'Valider', onPress: () => assert.fail() }] });
  assert.equal(dialogs[0].autoDismiss, true); assert.equal(dialogs[1].autoDismiss, false); h.unmount();
});
