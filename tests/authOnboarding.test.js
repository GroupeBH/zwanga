const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const fs = require('node:fs');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const text = tree => typeof tree === 'string' ? tree : Array.isArray(tree) ? tree.map(text).join('') : text(tree?.props?.children ?? '');
const find = (tree, id) => nodes(tree).find(node => node.props.testID === id);
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const assets = Object.fromEntries(['find', 'driver', 'payment'].map(name => [`@/assets/images/onboarding-${name}-kinshasa.jpg`, name]));
const native = { StyleSheet: { create: x => x }, Text: 'Text', View: 'View', TouchableOpacity: 'Button',
  ScrollView: 'Scroll', Image: 'Image', ActivityIndicator: 'Spinner', Animated: { View: 'AnimatedView' } };

function screenFixture(t) {
  const hooks = hookHarness(), back = new Set();
  const state = { width: 390, height: 844, fontScale: 1, focused: true, completions: 0, fail: false };
  const { AuthOnboarding } = loader({ ...assets, react: { ...React, ...hooks.react },
    'react-native': { ...native, useWindowDimensions: () => state,
      BackHandler: { addEventListener: (_, callback) => { back.add(callback); return { remove: () => back.delete(callback) }; } } },
    './useOnboardingMotion': { useOnboardingMotion: () => 1 },
    '@react-navigation/native': { useIsFocused: () => state.focused },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-linear-gradient': { LinearGradient: 'Gradient' },
    'expo-status-bar': { StatusBar: 'StatusBar' }, '@/assets/images/zwanga-transparent.png': 'logo',
    'react-native-safe-area-context': { SafeAreaView: 'SafeArea', useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }) },
  })('features/auth/AuthOnboarding.tsx');
  const render = () => hooks.render(() => AuthOnboarding({ onComplete: () => { if (state.fail) throw Error('navigation'); state.completions++; } }));
  t.after(() => hooks.unmount());
  return { render, state, back, hooks };
}

test('three illustrated steps advance once per rendered press, then finish once', t => {
  const e = screenFixture(t);
  for (const [index, asset] of ['find', 'driver', 'payment'].entries()) {
    const tree = e.render();
    assert.equal(find(tree, 'onboarding-image').props.source, asset);
    assert.ok(nodes(tree).some(n => n.props.accessibilityLabel === `Étape ${index + 1} sur 3`));
    const button = find(tree, 'onboarding-next');
    assert.equal(text(button), index === 2 ? 'Commencer' : 'Suivant');
    button.props.onPress(); button.props.onPress();
    find(tree, 'onboarding-skip').props.onPress(); // stale event must not skip the newly selected slide
    assert.equal(e.state.completions, index === 2 ? 1 : 0);
  }
});

for (const page of [0, 1, 2]) test(`skip is available on step ${page + 1}`, t => {
  const e = screenFixture(t);
  for (let i = 0; i < page; i++) find(e.render(), 'onboarding-next').props.onPress();
  const tree = e.render(); find(tree, 'onboarding-skip').props.onPress(); find(tree, 'onboarding-next').props.onPress();
  assert.equal(e.state.completions, 1);
});

test('visible back and Android back return to the preceding step and clean up listeners', t => {
  const e = screenFixture(t); assert.equal(e.back.size, 0);
  find(e.render(), 'onboarding-next').props.onPress();
  find(e.render(), 'onboarding-next').props.onPress(); e.render();
  assert.equal(e.back.size, 1); assert.equal([...e.back][0](), true);
  assert.equal(find(e.render(), 'onboarding-image').props.source, 'driver');
  find(e.render(), 'onboarding-back').props.onPress(); e.render();
  assert.equal(e.back.size, 0); assert.equal(find(e.render(), 'onboarding-back'), undefined);
  find(e.render(), 'onboarding-next').props.onPress(); e.render(); e.hooks.unmount();
  assert.equal(e.back.size, 0);
});

test('unfocused introduction cannot advance or finish and does not own system bars/back', t => {
  const e = screenFixture(t); find(e.render(), 'onboarding-next').props.onPress(); e.render();
  e.state.focused = false; const tree = e.render();
  find(tree, 'onboarding-next').props.onPress(); find(tree, 'onboarding-skip').props.onPress();
  assert.equal(e.state.completions, 0); assert.equal(e.back.size, 0);
  assert.equal(find(e.render(), 'onboarding-image').props.source, 'driver');
  assert.equal(nodes(tree).filter(n => n.type === 'StatusBar').length, 0);
});

test('a failed completion remains retryable without exposing technical errors', t => {
  const e = screenFixture(t); e.state.fail = true;
  find(e.render(), 'onboarding-skip').props.onPress(); assert.match(text(e.render()), /Impossible de continuer/);
  e.state.fail = false; find(e.render(), 'onboarding-skip').props.onPress(); assert.equal(e.state.completions, 1);
});

test('the brand overlays the portrait sky only when there is space and stays clear of enlarged text', t => {
  const e = screenFixture(t);
  for (const [width, height, fontScale, overlay] of [
    [390, 844, 1, true], [360, 900, 1, true], [320, 568, 1, false], [844, 390, 1, false], [390, 844, 2, false],
  ]) {
    Object.assign(e.state, { width, height, fontScale });
    const tree = e.render();
    const logos = nodes(tree).filter(n => n.type === 'Image' && n.props.source === 'logo');
    assert.equal(logos.length, 1);
    assert.equal(nodes(find(tree, 'onboarding-content')).includes(logos[0]), overlay);
    const { width: w, height: h } = find(tree, 'onboarding-image').props.style;
    if (overlay) assert.ok(h <= w * 1.08, 'keep the destination marker inside the photo on tall phones');
  }
});

test('all text scales; explicit image sizes and pinned actions survive compact, rotated and large-text layouts', t => {
  const e = screenFixture(t);
  for (const [width, height, fontScale] of [[320, 568, 1], [390, 844, 2], [844, 390, 1], [768, 1024, 1]]) {
    Object.assign(e.state, { width, height, fontScale }); const tree = e.render();
    const photo = find(tree, 'onboarding-image'), scroll = find(tree, 'onboarding-content');
    assert.equal(photo.props.style.width, Math.min(576, width));
    assert.ok(photo.props.style.height >= 160 && photo.props.style.height <= 520);
    assert.equal(nodes(tree).filter(n => n.type === 'Image').length, 2, 'only logo and current scene, not three mounted images');
    assert.equal(find(scroll, 'onboarding-next'), undefined);
    assert.ok(find(tree, 'onboarding-skip'));
    assert.ok(nodes(tree).filter(n => n.type === 'Text').every(n => n.props.allowFontScaling !== false && n.props.numberOfLines === undefined));
  }
});

function entryFixture(t, options = {}) {
  const hooks = hookHarness(), disk = new Map(options.seen ? [['zwanga_intro_completed_v1', '1']] : []);
  const io = { reads: 0, writes: 0 };
  const load = loader({ react: { ...React, ...hooks.react }, 'react-native': native,
    './AuthOnboarding': { AuthOnboarding: 'Introduction' }, './AuthWelcome': { AuthWelcome: 'Welcome' },
    '@react-native-async-storage/async-storage': {
      getItem: async key => { io.reads++; if (options.read) return options.read(); return disk.get(key) ?? null; },
      setItem: async (key, value) => { io.writes++; if (options.write) return options.write(); disk.set(key, value); },
    },
  });
  const { AuthEntryExperience } = load('features/auth/AuthEntryExperience.tsx');
  const preference = load('features/auth/onboardingPreference.ts');
  const render = () => hooks.render(() => AuthEntryExperience({ skipIntroduction: options.skipIntroduction }));
  t.after(() => hooks.unmount());
  return { render, preference, io, disk, hooks };
}

test('first visit shows the introduction, completion persists and welcome retains signup/login', async t => {
  const e = entryFixture(t); assert.ok(nodes(e.render()).some(n => n.type === 'Spinner')); await tick();
  assert.equal(e.render().type, 'Introduction'); e.render().props.onComplete(); await tick();
  assert.equal(e.render().type, 'Welcome'); assert.equal(e.preference.hasCompletedIntroduction(), true);
  assert.equal(e.disk.get('zwanga_intro_completed_v1'), '1'); assert.deepEqual(e.io, { reads: 1, writes: 1 });
});

test('a returning guest sees welcome directly after the optional local read', async t => {
  const e = entryFixture(t, { seen: true }); e.render(); await tick();
  assert.equal(e.render().type, 'Welcome'); assert.equal(e.io.writes, 0);
});

test('returning from a restored signup/OTP flow bypasses the presentation read entirely', t => {
  const e = entryFixture(t, { skipIntroduction: true });
  assert.equal(e.render().type, 'Welcome'); assert.deepEqual(e.io, { reads: 0, writes: 0 });
});

test('storage failures fail open to welcome without clearing or rewriting data', async t => {
  const e = entryFixture(t, { read: () => Promise.reject(Error('locked')) });
  e.render(); await tick(); assert.equal(e.render().type, 'Welcome'); assert.equal(e.io.writes, 0);
});

test('a hung read unlocks welcome at 600ms and cannot later interrupt it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const request = deferred(), e = entryFixture(t, { read: () => request.promise });
  e.render(); t.mock.timers.tick(600); assert.equal(e.render().type, 'Welcome');
  request.resolve(null); await tick(); assert.equal(e.render().type, 'Welcome');
});

test('unmount ignores a delayed optional read', async t => {
  const request = deferred(), e = entryFixture(t, { read: () => request.promise });
  e.render(); e.hooks.unmount(); request.resolve(null); await tick();
  assert.ok(nodes(e.render()).some(n => n.type === 'Spinner')); assert.equal(e.io.writes, 0);
});

test('failed or hanging writes never prevent continuing and completion stays remembered in memory', async t => {
  for (const write of [() => Promise.reject(Error('disk')), () => new Promise(() => {})]) {
    const e = entryFixture(t, { write }); e.render(); await tick(); e.render().props.onComplete(); await tick();
    assert.equal(e.render().type, 'Welcome'); assert.equal(e.preference.hasCompletedIntroduction(), true);
  }
});

test('completion wins over an older pending read', async t => {
  const request = deferred(), e = entryFixture(t, { read: () => request.promise });
  const pending = e.preference.readIntroductionCompleted(); e.preference.completeIntroduction(); request.resolve(null);
  assert.equal(await pending, true);
});

test('artwork is bundled, size-bounded, with no GPS, requests, fake reviews or looping animations', () => {
  let bytes = 0;
  for (const name of ['find', 'driver', 'payment']) {
    const file = fs.readFileSync(`assets/images/onboarding-${name}-kinshasa.jpg`);
    bytes += file.length; assert.ok(file.length < 250_000);
    const size = require('image-size').imageSize(file); assert.equal(size.width, 1024); assert.equal(size.height, 1024);
  }
  assert.ok(bytes < 700_000);
  for (const file of ['AuthOnboarding.tsx', 'onboardingSlides.ts', 'useOnboardingMotion.ts']) {
    const source = fs.readFileSync(`features/auth/${file}`, 'utf8');
    assert.doesNotMatch(source, /https?:|MapView|BlurView|setInterval|Animated\.loop|fetch\(|requestPermissions|4\.9|50\+/);
  }
});
