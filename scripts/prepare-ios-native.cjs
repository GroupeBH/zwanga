/* global __dirname */
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

/** CocoaPods, not a hand-edited lock, must resolve native dependencies on macOS. */
function prepareIosNative(run = spawnSync, platform = process.platform, {
  refreshLock = false, root = path.resolve(__dirname, '..'),
} = {}) {
  if (platform !== 'darwin') {
    console.error('[ios-native] Exécutez npm run prepare:ios-native sur macOS avec Xcode et CocoaPods. Aucun fichier natif modifié.');
    return 1;
  }
  const ios = path.join(root, 'ios');
  const lock = path.join(ios, 'Podfile.lock');
  const backup = lock + '.zwanga-backup';
  if (fs.existsSync(backup)) {
    console.error('[ios-native] Régénération interrompue. Vérifiez ios/Podfile.lock.zwanga-backup avant de reprendre.');
    return 1;
  }
  const succeeds = ([command, args, cwd]) => {
    const result = run(command, args, { cwd, stdio: 'inherit', timeout: 20 * 60_000, shell: false });
    return !result.error && !result.signal && result.status === 0;
  };
  const preflight = [
    [process.execPath, ['scripts/validate-ios-toolchain.cjs'], root],
    [process.execPath, ['scripts/check-native-sources.cjs'], root],
    [process.execPath, ['scripts/patch-ios-map-insertion.cjs', '--check'], root],
    [process.execPath, ['scripts/patch-expo-location-batches.cjs', '--check'], root],
  ];
  if (!preflight.every(succeeds)) return 1;
  const validate = [process.execPath, ['scripts/validate-ios-crashlytics.cjs'], root];
  const install = [
    ['pod', ['install'], ios],
    validate,
    // Verify a second install needs no change to the newly resolved lock.
    ['pod', ['install', '--deployment'], ios],
  ];
  // Only the explicit repair may release the old pins. Keep the original across
  // CocoaPods failures, a changed manifest, or a failed second installation.
  if (refreshLock) {
    if (!fs.existsSync(lock) || !fs.lstatSync(lock).isFile()) {
      console.error('[ios-native] Verrou initial manquant ou invalide. Vérifiez ios/Podfile.lock.');
      return 1;
    }
    fs.renameSync(lock, backup);
    let verified = false;
    try {
      verified = install.every(succeeds) && succeeds(validate) && fs.statSync(lock, { throwIfNoEntry: false })?.size > 0;
    } finally {
      if (verified) fs.unlinkSync(backup);
      else fs.renameSync(backup, lock);
    }
    if (!verified) {
      console.error('[ios-native] Ancien verrou restauré. Vérifiez les Pods avant toute compilation.');
      return 1;
    }
  } else if (!install.every(succeeds)) {
    return 1;
  }
  console.log('[ios-native] Pods installés et contrôlés. Archive release et essais sur appareils encore nécessaires.');
  return 0;
}
if (require.main === module) process.exitCode = prepareIosNative(spawnSync, process.platform, {
  refreshLock: process.argv.includes('--refresh-lock'),
});
module.exports = { prepareIosNative };
