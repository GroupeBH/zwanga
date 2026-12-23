// Metro can escalate a failed requireNativeModule before the calling screen
// handles it. Query the optional registry before loading the JS wrappers.
function available(name: string) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform, requireOptionalNativeModule } = require('expo-modules-core') as typeof import('expo-modules-core');
  return Platform.OS === 'web' || !!requireOptionalNativeModule(name);
}

export function clipboardModule() {
  if (!available('ExpoClipboard')) throw new Error('Presse-papiers indisponible.');
  // Keep clipboard reads inside the original user gesture.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-clipboard') as typeof import('expo-clipboard');
}

export async function sharingModule() {
  if (!available('ExpoSharing')) throw new Error('Le partage de fichiers n’est pas disponible sur cet appareil.');
  return import('expo-sharing');
}

export async function photoModules() {
  if (!available('ExpoImage') || !available('ExpoImageManipulator')) {
    throw new Error('Mettez Zwanga à jour pour préparer cette photo.');
  }
  const { Image } = await import('expo-image');
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  return { Image, ImageManipulator, SaveFormat };
}
