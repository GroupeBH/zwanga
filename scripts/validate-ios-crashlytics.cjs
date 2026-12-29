const fs = require('node:fs');
const path = require('node:path');

function installedPodVersions(lock) {
  const versions = new Map();
  let inPods = false;
  for (const line of lock.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!inPods) {
      if (line === 'PODS:') inPods = true;
      continue;
    }
    if (/^\S/.test(line)) break;
    // Only resolved top-level PODS entries: DEPENDENCIES also contains two-space
    // entries, but their parenthesized values may be source paths, not versions.
    const match = line.match(/^  - ([^\s(]+) \(([^)]+)\):?\s*$/);
    if (match) versions.set(match[1], match[2]);
  }
  return versions;
}

function diagnosticVersion(version) {
  // Never include arbitrary lock contents (URLs, local paths) in build logs.
  return typeof version === 'string' && /^\d[\da-zA-Z.+-]*$/.test(version)
    ? version : 'absente ou illisible';
}

// CocoaPods/autolinking owns these generated files. Run AFTER pod install, not before it.
function validateIosCrashlytics(lock, project, podsProject) {
  const errors = [];
  const versions = installedPodVersions(lock);
  if (!versions.has('RNFBCrashlytics') || !versions.has('FirebaseCrashlytics')) {
    errors.push('Pods Crashlytics absents : exécuter pod install sur macOS et conserver le lock mis à jour.');
  }
  const phases = project + '\n' + podsProject;
  if (!phases.includes('[RNFB] Crashlytics Configuration') ||
      !/(?:crashlytics\/ios_config\.sh|FirebaseCrashlytics\/run)/.test(phases)) {
    errors.push('Phase de configuration/envoi des symboles Crashlytics absente après autolinking.');
  }
  return errors;
}

function validateIosDidit(lock, sdkPackage, variant) {
  const subspec = { all: 'All', core: 'Core', autodetection: 'AutoDetection', nfc: 'NFC' }[variant];
  const versions = installedPodVersions(lock);
  if (!subspec || !sdkPackage.version || !sdkPackage.diditNativeSdkVersions?.ios ||
      versions.get('SdkReactNative') !== sdkPackage.version ||
      versions.get(`DiditSDK/${subspec}`) !== sdkPackage.diditNativeSdkVersions.ios) {
    return ['Pods Didit absents ou incompatibles avec le SDK installé : ' +
      `SdkReactNative installé=${diagnosticVersion(versions.get('SdkReactNative'))}, attendu=${diagnosticVersion(sdkPackage.version)} ; ` +
      `DiditSDK/${subspec || 'variante invalide'} installé=${diagnosticVersion(versions.get(`DiditSDK/${subspec}`))}, ` +
      `attendu=${diagnosticVersion(sdkPackage.diditNativeSdkVersions?.ios)}. ` +
      'Exécuter pod install sur macOS, puis conserver le lock généré.'];
  }
  return [];
}

// Verify the actual result of CocoaPods resolution. A line in the Podfile alone
// cannot prove that the native implementation will be available to the JS bundle.
function validateIosMapAndLocationPods(lock, maps, location) {
  const versions = installedPodVersions(lock);
  const expected = { 'react-native-maps': maps, 'react-native-google-maps': maps, ExpoLocation: location };
  return Object.entries(expected)
    .filter(([pod, version]) => !version || versions.get(pod) !== version)
    .map(([pod, version]) => `Module iOS ${pod} absent ou incompatible avec la version ${diagnosticVersion(version)}. Exécuter npm run prepare:ios-native sur macOS.`);
}

const runtimePackages = {
  ExpoImage: 'expo-image',
  ExpoImagePicker: 'expo-image-picker',
  ExpoImageManipulator: 'expo-image-manipulator',
  ExpoClipboard: 'expo-clipboard',
  ExpoSharing: 'expo-sharing',
  ExpoNetwork: 'expo-network',
  ExpoStoreReview: 'expo-store-review',
  'react-native-chottulink-sdk': 'react-native-chottulink-sdk',
  RNSVG: 'react-native-svg',
};

function validateIosRuntimePods(lock, messagingEnabled) {
  const installed = installedPodVersions(lock);
  const required = ['ZwangaEnergy', ...Object.keys(runtimePackages)];
  if (messagingEnabled) required.push('RNFBMessaging');
  const missing = required.filter(name => !installed.has(name));
  return missing.length ? [
    `Modules iOS absents après résolution CocoaPods — ${missing.join(', ')}. Exécuter npm run prepare:ios-native sur macOS.`,
  ] : [];
}

// Only compare pods whose podspec takes the version from its npm package.
function expectedIosVersions(messagingEnabled) {
  const packages = {
    ...runtimePackages,
    'React-Core': 'react-native',
    Expo: 'expo',
    EXConstants: 'expo-constants',
    ExpoAsset: 'expo-asset',
    ExpoFileSystem: 'expo-file-system',
    ExpoAdapterGoogleSignIn: '@react-native-google-signin/google-signin',
    RNGoogleSignin: '@react-native-google-signin/google-signin',
    RNFBApp: '@react-native-firebase/app',
    RNFBAnalytics: '@react-native-firebase/analytics',
    RNFBCrashlytics: '@react-native-firebase/crashlytics',
  };
  if (messagingEnabled) packages.RNFBMessaging = '@react-native-firebase/messaging';
  const expected = {};
  for (const [pod, pkg] of Object.entries(packages)) {
    expected[pod] = require(`../node_modules/${pkg}/package.json`).version;
  }
  expected['Firebase/Crashlytics'] = require('../node_modules/@react-native-firebase/app/package.json').sdkVersions.ios.firebase;
  return expected;
}

function validateInstalledPods(lock, manifest, expected) {
  const normalize = value => value.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const errors = [];
  if (!lock.trim() || normalize(lock) !== normalize(manifest)) {
    errors.push('Pods/Manifest.lock absent ou différent de Podfile.lock. Relancer npm run prepare:ios-native sur macOS.');
  }
  const installed = installedPodVersions(lock);
  for (const [pod, version] of Object.entries(expected)) {
    if (!version || installed.get(pod) !== version) {
      errors.push(`${pod} installé=${diagnosticVersion(installed.get(pod))}, attendu=${diagnosticVersion(version)}.`);
    }
  }
  return errors;
}

// EAS may collect extra artifacts even on a failed build. Never export the
// repository snapshot unless it matches the installation and every guard passed.
function stageIosLock(lock, errors, root = process.cwd()) {
  const file = path.join(root, 'dist', 'ios-native', 'Podfile.lock');
  if (errors.length || !lock.trim()) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lock);
}

if (require.main === module) {
  if (!process.argv.includes('--eas') || process.env.EAS_BUILD_PLATFORM === 'ios') {
    const read = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const lock = read('ios/Podfile.lock');
    const messagingEnabled = process.env.EXPO_PUBLIC_IOS_FCM_ENABLED === 'true';
    const sdkPackage = require('../node_modules/@didit-protocol/sdk-react-native/package.json');
    const properties = JSON.parse(read('ios/Podfile.properties.json') || '{}');
    const errors = [
      ...validateIosCrashlytics(lock, read('ios/zwanga.xcodeproj/project.pbxproj'), read('ios/Pods/Pods.xcodeproj/project.pbxproj')),
      ...validateIosDidit(lock, sdkPackage, properties['didit.iosVariant'] || 'autodetection'),
      ...validateIosMapAndLocationPods(lock, require('../node_modules/react-native-maps/package.json').version,
        require('../node_modules/expo-location/package.json').version),
      ...validateIosRuntimePods(lock, messagingEnabled),
      ...validateInstalledPods(lock, read('ios/Pods/Manifest.lock'), expectedIosVersions(messagingEnabled)),
    ];
    if (process.argv.includes('--eas')) stageIosLock(lock, errors);
    if (errors.length) { errors.forEach(error => console.error(`[ios-crashlytics] ${error}`)); process.exitCode = 1; }
    else console.log('[ios-crashlytics] Pods et phase de symboles présents. La réception réelle reste à vérifier sur une archive release.');
  }
}
module.exports = {
  validateIosCrashlytics, validateIosDidit, validateIosRuntimePods, validateIosMapAndLocationPods,
  expectedIosVersions, validateInstalledPods, stageIosLock,
};
