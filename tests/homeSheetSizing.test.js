const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { homeSheetStops, nextSheetLevel, sheetLevelAfterDrag } = loader()('features/home/homeSheetSizing.ts');

test('the handle cycles through distinct heights and accepts short, long and fast pulls', () => {
  const stops = homeSheetStops(760, 48, true, 1);
  assert.deepEqual([0, 1, 2].map(level => nextSheetLevel(level, stops)), [1, 2, 0]);
  assert.equal(sheetLevelAfterDrag(1, stops, -36, 0), 2);
  assert.equal(sheetLevelAfterDrag(1, stops, 36, 0), 0);
  assert.equal(sheetLevelAfterDrag(0, stops, -12, -700), 1);
  assert.equal(sheetLevelAfterDrag(0, stops, -570, 0), 2);
  assert.equal(sheetLevelAfterDrag(2, stops, 70, 0), 1);
  assert.equal(sheetLevelAfterDrag(2, stops, 620, 0), 0);
  for (const dy of [NaN, Infinity, -10, 6, 0]) assert.equal(sheetLevelAfterDrag(1, stops, dy, 0), 1);
  assert.equal(sheetLevelAfterDrag(1, stops, -42, Infinity), 1);
  const small = homeSheetStops(290, 30, true, 1.5);
  assert.equal(small[1], small[2]);
  assert.equal(nextSheetLevel(1, small), 0);
  assert.equal(sheetLevelAfterDrag(1, small, -360, 0), 1);
});

function fixture(platform, driver) {
  const hooks = hookHarness();
  const { useHomeSheet } = loader({ react: hooks.react, 'react-native': { Platform: { OS: platform }, StyleSheet: { create: value => value } },
    '@/hooks/useDisplayReads': { useDisplayReadsEnabled: () => true } })('hooks/home/useHomeSheet.ts');
  const props = { width: 390, height: 844, isDriver: driver, isScreenActive: true,
    insets: { bottom: 34, top: 48 }, latestTrips: [], availableDriverRequests: [] };
  const draw = () => hooks.render(() => useHomeSheet(props));
  return { props, draw, hooks };
}

for (const platform of ['android', 'ios']) test(platform + ' dashboard keeps map controls reachable in both modes', () => {
  for (const driver of [true, false]) {
    const f = fixture(platform, driver);
    const regular = f.draw();
    regular.onHomeLayout({ nativeEvent: { layout: { width: 390, height: platform === 'ios' ? 844 : 748 } } });
    const standard = f.draw();
    standard.sheetSizing.finishResize(2);
    const large = f.draw();
    assert.ok(large.sheetHeight > standard.sheetHeight + 100);
    assert.equal(large.mapBottomOffset, large.sheetBottomOffset + large.sheetHeight - 26);
    assert.ok((platform === 'ios' ? 844 : 748) - large.locationButtonBottom - 46 >= f.props.insets.top + 68);
    large.sheetSizing.beginResize(true);
    const preview = f.draw();
    assert.equal(preview.sheetSizing.dragging, true);
    assert.equal(preview.sheetHeight, large.sheetHeight);
    assert.equal(preview.mapBottomOffset, preview.sheetBottomOffset + 78 - 26);
    preview.sheetSizing.finishResize(0);
    assert.equal(f.draw().sheetHeight, 78);
    f.draw().toggleTripsSheet();
    assert.equal(f.draw().sheetHeight, standard.sheetHeight);
    f.hooks.unmount();
  }
});

test('rotation, blur, pickup and active ride invalidate late gestures and preserve the chosen level', () => {
  const f = fixture('ios', true);
  f.draw().sheetSizing.finishResize(2);
  for (const key of ['isHomeSheetLockedRetracted', 'hasRequestPickup', 'isScreenActive']) {
    const before = f.draw();
    before.sheetSizing.beginResize(true);
    f.props[key] = key !== 'isScreenActive';
    const locked = f.draw();
    assert.equal(locked.sheetSizing.dragging, false);
    locked.sheetSizing.finishResize(0);
    f.props[key] = key === 'isScreenActive';
    f.draw();
    before.sheetSizing.finishResize(0);
    assert.equal(f.draw().sheetSizing.level, 2);
  }
  const portrait = f.draw();
  f.props.width = 844; f.props.height = 390;
  assert.equal(f.draw().sheetSizing.level, 1);
  portrait.sheetSizing.finishResize(0);
  f.props.width = 390; f.props.height = 844;
  assert.equal(f.draw().sheetSizing.level, 2);
  f.hooks.unmount();
});

test('only the grip receives drag events, cancelled pulls restore height and stale animations do not commit', () => {
  const hooks = hookHarness(), callbacks = {}, changes = [], animations = [];
  const gesture = () => {
    const g = {};
    for (const method of ['enabled', 'maxPointers', 'activeOffsetY', 'failOffsetX', 'maxDistance']) g[method] = () => g;
    for (const method of ['onStart', 'onUpdate', 'onEnd']) g[method] = fn => { g[method] = fn; return g; };
    return g;
  };
  const { HomeSheetFrame } = loader({
    react: { ...React, ...hooks.react },
    'react-native': { View: 'View', StyleSheet: { create: value => value } },
    'react-native-gesture-handler': { GestureDetector: 'Detector', Gesture: {
      Pan: gesture, Tap: gesture, Exclusive: (pan, tap) => Object.assign(callbacks, { pan, tap }),
    } },
    'react-native-reanimated': {
      default: { View: 'Frame' }, __esModule: true,
      useSharedValue: value => hooks.react.useRef({ value }).current, useAnimatedStyle: fn => fn(),
      withTiming: (target, _, done) => { animations.push(done); return target; },
      cancelAnimation() {}, runOnJS: fn => fn,
    },
  })('components/home/HomeSheetFrame.tsx');
  const sizing = { level: 1, stops: [78, 400, 610], beginResize: () => {}, finishResize: value => changes.push(value) };
  const draw = (enabled = true) => hooks.render(() => HomeSheetFrame({ enabled, sizing, children: 'content' }));
  const tree = draw();
  assert.equal(tree.props.children[1], 'content');
  const grip = tree.props.children[0].props.children;
  assert.equal(grip.props.accessibilityRole, 'adjustable');
  callbacks.pan.onStart({ translationY: -8 });
  callbacks.pan.onUpdate({ translationY: -120 });
  assert.equal(draw().props.style[1].height, 520);
  callbacks.pan.onUpdate({ translationY: -2000 });
  assert.equal(draw().props.style[1].height, 610);
  callbacks.pan.onEnd({}, false);
  assert.equal(draw().props.style[1].height, 400);
  animations.pop()(true);
  callbacks.tap.onEnd({}, true); animations.pop()(true);
  callbacks.pan.onEnd({ translationY: 230, velocityY: 300 }, true);
  draw(false); draw(); animations.pop()(true);
  draw().props.children[0].props.children.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
  assert.deepEqual(changes, [1, 2, 0]);
  hooks.unmount();
});
