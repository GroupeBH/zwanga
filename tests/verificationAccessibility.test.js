const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : React.isValidElement(tree) ? [tree, ...nodes(tree.props.children)] : [];
const flatten = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
function contrast(a, b) {
  const luminance = hex => {
    if (hex === 'white') hex = '#FFFFFF';
    assert.match(hex, /^#[\da-f]{6}$/i);
    const c = hex.slice(1).match(/../g).map(h => parseInt(h, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  };
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
function screen(source, canGoBack = true) {
  const starts = [], routes = [];
  const Screen = loader({
    'react-native': { Text: 'Text', View: 'View', TouchableOpacity: 'Button', ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaView: 'View' },
    '@/utils/reanimated': { default: { View: 'View' }, FadeInDown: { springify() {} } },
    'expo-router': { useLocalSearchParams: () => ({ source }), useRouter: () => ({ canGoBack: () => canGoBack, back: () => routes.push('back'), replace: route => routes.push(route) }) },
    '@/components/ui/DialogProvider': { useDialog: () => ({ showDialog: () => { throw Error('No result dialog before starting'); } }) },
    '@/hooks/useDiditKycFlow': { useDiditKycFlow: () => ({ isStartingDiditKyc: false, startDiditKyc: async () => { starts.push(true); } }) },
  })('app/verification.tsx').default;
  return { tree: Screen(), starts, routes };
}
test('identity screen: both choices have explicit names, roles, 48dp targets and readable contrast', () => {
  const f = screen('driver_requirement');
  const buttons = nodes(f.tree).filter(n => n.type === 'Button');
  assert.equal(buttons.length, 2);
  for (const button of buttons) {
    const style = flatten(button.props.style);
    assert.equal(button.props.accessibilityRole, 'button');
    assert.ok(button.props.accessibilityLabel);
    assert.ok((style.minHeight || style.height) >= 48);
    const label = nodes(button).find(n => n.type === 'Text');
    assert.ok(contrast(flatten(label.props.style).color, style.backgroundColor || '#FFFFFF') >= 4.5);
  }
  const subtitle = nodes(f.tree).find(n => n.type === 'Text' && /Ce trajet exige/.test(n.props.children));
  assert.ok(contrast(flatten(subtitle.props.style).color, '#FFFFFF') >= 4.5);
  assert.deepEqual(f.starts, []);
});
test('later returns to the passenger form without starting Didit, including a direct-link fallback', () => {
  for (const source of ['driver_requirement', 'book', 'request', 'extra_seats']) {
    for (const canGoBack of [true, false]) {
      const f = screen(source, canGoBack);
      nodes(f.tree).find(n => n.type === 'Button' && n.props.accessibilityLabel === 'Faire plus tard').props.onPress();
      assert.deepEqual(f.starts, []);
      assert.deepEqual(f.routes, [canGoBack ? 'back' : '/(tabs)']);
    }
  }
});
