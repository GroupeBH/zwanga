/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');

// Backport the AIRMap protection from react-native-maps#5871 for Expo's pinned
// version. Reassess on upgrade. This is the Apple Maps pod, not Google Maps.
const version = '1.20.1';
const selector = '- (void)insertReactSubview:(id<RCTComponent>)subview atIndex:(NSInteger)atIndex {';
const insertion = '    [_reactSubviews insertObject:(UIView *)subview atIndex:(NSUInteger) atIndex];';
const guard = [
  '    // Zwanga: a deferred Fabric mount can lose its view or outlive its index.',
  '    if (subview != nil) {',
  '        NSUInteger index = atIndex < 0 ? 0 : MIN((NSUInteger)atIndex, _reactSubviews.count);',
  '        [_reactSubviews insertObject:(UIView *)subview atIndex:index];',
  '    }',
];

function patchMapInsertion(source) {
  const guarded = guard.join(source.includes('\r\n') ? '\r\n' : '\n');
  const start = source.indexOf(selector);
  const end = source.indexOf('\n}', start);
  const method = source.slice(start, end);
  if (start < 0 || start !== source.lastIndexOf(selector) || end < 0 ||
      method.split('[_reactSubviews insertObject:').length !== 2 ||
      (!method.includes(insertion) && !method.includes(guarded))) {
    throw new Error('Unexpected AIRMap insertion method. Review the iOS map patch before building.');
  }
  return method.includes(guarded) ? source : source.slice(0, start) +
    method.replace(insertion, guarded) + source.slice(end);
}

function apply(root = path.resolve(__dirname, '..'), check = false) {
  const maps = path.join(root, 'node_modules/react-native-maps');
  if (JSON.parse(fs.readFileSync(path.join(maps, 'package.json'), 'utf8')).version !== version) {
    throw new Error('react-native-maps version changed. Review the iOS map patch before building.');
  }
  const file = path.join(maps, 'ios/AirMaps/AIRMap.m');
  const before = fs.readFileSync(file, 'utf8');
  const after = patchMapInsertion(before);
  if (before === after) return;
  if (check) throw new Error('Missing AIRMap insertion guard. Run npm run postinstall and rebuild iOS.');
  fs.writeFileSync(file, after);
}

if (require.main === module) {
  apply(undefined, process.argv.includes('--check'));
  console.log('[ios-map-patch] AIRMap insertion guard verified in sources.');
}
module.exports = { apply, patchMapInsertion };
