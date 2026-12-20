/* global __dirname */
// Inventaire local, sans installation CocoaPods. Les noms de podspec et les
// versions des paquets Expo sont des indices à confirmer dans l'archive native.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const lock = fs.readFileSync(path.join(root, 'ios/Podfile.lock'), 'utf8');
const resolved = new Map();
for (const line of lock.replace(/^\uFEFF/, '').split(/\r?\n/)) {
  if (line === 'DEPENDENCIES:') break;
  const match = line.match(/^  - ([^ (/]+)(?:\/[^ (]+)? \((\d[\w.-]*)\):?\s*$/);
  if (match) resolved.set(match[1], match[2]);
}
if (!resolved.size) throw new Error('Aucune version CocoaPods lisible');

function autolink(action, platform) {
  const bin = path.join(root, 'node_modules/expo-modules-autolinking/bin/expo-modules-autolinking.js');
  const output = execFileSync(process.execPath, [bin, action, '--platform', platform, '--json'], {
    cwd: root, encoding: 'utf8', timeout: 120_000, maxBuffer: 8 * 1024 * 1024,
  });
  return JSON.parse(output);
}

const expected = new Map();
const rn = autolink('react-native-config', 'ios');
for (const dependency of Object.values(rn.dependencies)) {
  const file = dependency.platforms?.ios?.podspecPath;
  if (file) expected.set(path.basename(file, '.podspec'), null);
}
const expo = autolink('resolve', 'apple');
for (const moduleInfo of expo.modules) {
  for (const pod of moduleInfo.pods ?? []) {
    expected.set(pod.podName, moduleInfo.packageVersion);
  }
}

const missing = [], differences = [];
for (const [pod, version] of expected) {
  if (!resolved.has(pod)) missing.push(pod);
  else if (version && version !== resolved.get(pod)) {
    differences.push({ pod, lock: resolved.get(pod), package: version });
  }
}
// Le validateur de release couvre aussi certains pods indirects et manuels.
console.log(JSON.stringify({ candidates: expected.size, missing: missing.sort(), differences }, null, 2));
