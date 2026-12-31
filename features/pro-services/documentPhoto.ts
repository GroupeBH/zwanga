import { photoModules } from '@/utils/expoCapabilities';
const MAX_EDGE = 1800;
const MAX_BYTES = 2 * 1024 * 1024;

// Only call on files produced by the JPEG encoder, never on the picker's URI.
export async function discardDocumentPhoto(uri: string) {
  try {
    const { deleteAsync } = await import('expo-file-system/legacy');
    await deleteAsync(uri, { idempotent: true });
  } catch { /* Temporary files can already have been evicted. */ }
}

export async function prepareDocumentPhoto(
  uri: string, maxBytes = MAX_BYTES, current = () => true,
  { maxEdge = MAX_EDGE, qualities = [0.8, 0.6] } = {},
): Promise<string | null> {
  // Native steps cannot be interrupted. After leaving the form, release their
  // results in the finally blocks without starting the next costly step.
  if (!current()) return null;
  const { Image, ImageManipulator, SaveFormat } = await photoModules();
  const { getInfoAsync } = await import('expo-file-system/legacy');
  if (!current()) return null;
  // Request sampling in the native decoder instead of resizing a full camera bitmap in JS.
  const source = await Image.loadAsync(uri, { maxWidth: maxEdge, maxHeight: maxEdge });
  try {
    if (!current()) return null;
    const context = ImageManipulator.manipulate(source);
    try {
      if (Math.max(source.width, source.height) > maxEdge) {
        context.resize(source.width >= source.height ? { width: maxEdge } : { height: maxEdge });
      }
      const image = await context.renderAsync();
      try {
        for (const compress of qualities) {
          if (!current()) return null;
          const photo = await image.saveAsync({ format: SaveFormat.JPEG, compress });
          if (!photo.uri || photo.uri === uri) throw new Error('Copie temporaire indisponible');
          let keep = false;
          try {
            if (!current()) return null;
            const info = await getInfoAsync(photo.uri);
            if (!current()) return null;
            if (!info.exists || info.isDirectory || !Number.isSafeInteger(info.size) || info.size <= 0)
              throw new Error('Photo illisible');
            if (info.size <= maxBytes) {
              keep = true;
              return photo.uri;
            }
          } finally {
            if (!keep) await discardDocumentPhoto(photo.uri);
          }
        }
        return null;
      } finally { image.release(); }
    } finally { context.release(); }
  } finally { source.release(); }
}
