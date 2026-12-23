import { photoModules } from '@/utils/expoCapabilities';
export const PROFILE_PHOTO_MAX_EDGE = 1024;

export function chooseProfilePictureSize(sizes: string[]): string | undefined {
  const available = sizes.flatMap((size) => {
    const match = /^(\d+)x(\d+)$/.exec(size);
    if (!match) return [];
    const width = Number(match[1]), height = Number(match[2]);
    return width > 0 && height > 0 ? [{ size, edge: Math.max(width, height), pixels: width * height }] : [];
  }).sort((a, b) => a.pixels - b.pixels);
  const bounded = available.filter((item) => item.edge <= 2048);
  return bounded[bounded.length - 1]?.size ?? available[0]?.size;
}

export function getProfilePhotoSize(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Cette photo ne peut pas être ouverte. Choisissez une autre photo.');
  }
  const ratio = Math.min(1, PROFILE_PHOTO_MAX_EDGE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/** Resize before preview/upload; never crop the user's photo or overwrite the original. */
export async function prepareProfilePhoto(uri: string): Promise<string> {
  const { Image, ImageManipulator, SaveFormat } = await photoModules();
  const source = await Image.loadAsync(uri, { maxWidth: PROFILE_PHOTO_MAX_EDGE, maxHeight: PROFILE_PHOTO_MAX_EDGE });
  try {
    const size = getProfilePhotoSize(source.width, source.height);
    const context = ImageManipulator.manipulate(source);
    try {
      if (size.width !== source.width || size.height !== source.height) context.resize(size);
      const image = await context.renderAsync();
      try {
        const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
        if (!result.uri || result.uri === uri) throw new Error('Copie temporaire indisponible');
        return result.uri;
      } finally { image.release(); }
    } finally { context.release(); }
  } finally { source.release(); }
}
