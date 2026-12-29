/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');

// Backport the AIRMap protection from react-native-maps#5871 for Expo's pinned
// version. The Google Maps pod has its own implementation below.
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

function patchGoogleInsertion(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const remove = '- (void)removeReactSubview:(id<RCTComponent>)subview {';
  const nil = '  if (subview == nil) return;';
  const original = insertion.trimStart();
  const bounded = [
    'NSUInteger index = atIndex < 0 ? 0 : MIN((NSUInteger)atIndex, _reactSubviews.count);',
    '  [_reactSubviews insertObject:(UIView *)subview atIndex:index];',
  ].join(newline);
  const fail = () => { throw new Error('Unexpected AIRGoogleMap source. Review the iOS map patch before building.'); };
  for (const signature of [selector, remove]) {
    const start = source.indexOf(signature);
    const end = source.indexOf('\n}', start);
    if (start < 0 || start !== source.lastIndexOf(signature) || end < 0) fail();
    const method = source.slice(start, end);
    const guarded = method.startsWith(signature + newline + nil + newline);
    if (!guarded && !method.startsWith(signature + newline + '  //')) fail();
    // Reject missing views before modifying any of the Google Maps collections.
    let updated = guarded ? method : method.replace(signature, signature + newline + nil);
    if (signature === selector) {
      if (method.split('[_reactSubviews insertObject:').length !== 2 ||
          !method.includes(guarded ? bounded : original)) fail();
      // Nested React children may have changed the count during insertion.
      updated = updated.replace(original, bounded);
    } else if (!method.includes('[_reactSubviews removeObject:(UIView *)subview];')) fail();
    source = source.slice(0, start) + updated + source.slice(end);
  }
  return source;
}

function apply(root = path.resolve(__dirname, '..'), check = false) {
  const maps = path.join(root, 'node_modules/react-native-maps');
  if (JSON.parse(fs.readFileSync(path.join(maps, 'package.json'), 'utf8')).version !== version) {
    throw new Error('react-native-maps version changed. Review the iOS map patch before building.');
  }
  const changes = [
    ['AirMaps', 'AIRMap', patchMapInsertion],
    ['AirGoogleMaps', 'AIRGoogleMap', patchGoogleInsertion],
  ].map(([directory, name, patch]) => {
    const file = path.join(maps, 'ios', directory, name + '.m');
    const before = fs.readFileSync(file, 'utf8');
    const after = patch(before);
    if (check && before !== after) throw new Error('Missing ' + name + ' insertion guard. Run npm run postinstall and rebuild iOS.');
    return { file, before, after };
  });
  for (const { file, before, after } of changes) if (before !== after) fs.writeFileSync(file, after);
}

if (require.main === module) {
  apply(undefined, process.argv.includes('--check'));
  console.log('[ios-map-patch] AIRMap and AIRGoogleMap insertion guards verified in sources.');
}
module.exports = { apply, patchMapInsertion, patchGoogleInsertion };
