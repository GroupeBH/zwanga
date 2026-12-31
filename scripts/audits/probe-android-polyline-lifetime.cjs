/* global __dirname */
// Local JVM, no SDK, device or networking. Exercise collection ownership only.
// Extract the installed Android branches so a dependency change cannot silently
// leave a simulation of old collection bookkeeping in the audit.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const maps = path.resolve(__dirname, '../../node_modules/react-native-maps/android/src/main/java/com/rnmaps/maps');
const read = file => fs.readFileSync(path.join(maps, file + '.java'), 'utf8').replaceAll('\r\n', '\n');
const view = read('MapView');
function fragment(text, regex) {
  const result = text.match(regex);
  assert.ok(result, 'Native implementation changed. Review the probe before using it again.');
  return result[1];
}
const add = fragment(view, /else if \(child instanceof MapPolyline\) \{([^{}]+)\}/);
const remove = fragment(view, /else if\s*\(feature instanceof\s+MapPolyline\) \{([^{}]+)\}/);
const list = fragment(view, /(private final List<MapFeature> features = [^;]+;)/);
const lookup = fragment(view, /(private final Map<Polyline, MapPolyline> polylineMap = [^;]+;)/);
const pop = fragment(view, /public void removeFeatureAt\(int index\) \{\s*(MapFeature feature = [^;]+;)/);
const methods = fragment(read('MapPolyline'), /(public Object getFeature\(\)[\s\S]+?public void removeFromMap\(Object collection\) \{[^{}]+\})/);
const source = `
import java.util.*;
class PolylineProbe {
  static class Polyline { void setClickable(boolean clickable) {} }
  static class PolylineManager {
    static class Collection extends HashSet<Polyline> {
      Polyline addPolyline(Object options) { Polyline line = new Polyline(); add(line); return line; }
    }
  }
  interface MapFeature {
    Object getFeature();
    void addToMap(Object collection);
    void removeFromMap(Object collection);
  }
  static class MapPolyline implements MapFeature {
    boolean tappable = true;
    Polyline polyline;
    Object getPolylineOptions() { return null; }
    ${methods}
  }
  ${list}
  ${lookup}
  final PolylineManager.Collection polylineCollection = new PolylineManager.Collection();
  void mount(MapFeature child, int index) { ${add} }
  void unmount(int index) { ${pop} ${remove} }
  public static void main(String[] args) {
    PolylineProbe map = new PolylineProbe();
    for (int i = 1; i <= 100; i++) {
      map.mount(new MapPolyline(), 0);
      if (map.features.size()!=1 || map.polylineCollection.size()!=1) throw new AssertionError();
      map.unmount(0);
      if (!map.features.isEmpty() || !map.polylineCollection.isEmpty()) throw new AssertionError();
      if (i==1 || i==10 || i==100) System.out.println(i + " " + map.polylineMap.size());
    }
  }
}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zwanga-map-probe-'));
const file = path.join(dir, 'PolylineProbe.java');
try {
  fs.writeFileSync(file, source, { flag: 'wx' });
  const output = execFileSync('java', [file], { encoding: 'utf8', timeout: 30_000 });
  const samples = output.trim().split(/\r?\n/).map(line => line.split(' ').map(Number));
  assert.deepEqual(samples.map(row => row[0]), [1, 10, 100]);
  console.log('mount/remove cycles, retained lookup entries (visible features = 0)', samples);
  assert.deepEqual(samples.map(row => row[1]), [0, 0, 0]);
} finally {
  if (fs.existsSync(file)) fs.unlinkSync(file);
  fs.rmdirSync(dir);
}
