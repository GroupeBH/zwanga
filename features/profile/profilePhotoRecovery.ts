import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export let pendingResultRecoveryInFlight = false;
export const claimedProfileImageUris = new Map<string, number>();
export const DUPLICATE_IMAGE_CLAIM_WINDOW_MS = 30_000;

export type ProfilePhotoSource = 'camera' | 'gallery';
export type ProfilePickerScope = 'profile' | 'signup';
const pendingKey = 'zwanga.profile-gallery.pending';
const MAX_PENDING_AGE_MS = 10 * 60_000;
let galleryActive = false;

// Android has one global pending result for every picker (including KYC and documents).
// Store only the purpose and time, never the image, URI or identity.
export async function launchProfileGallery(scope: ProfilePickerScope) {
  const launch = () => ImagePicker.launchImageLibraryAsync({
    mediaTypes: 'images', allowsEditing: false, quality: 1, base64: false, exif: false,
  });
  if (Platform.OS !== 'android') return launch();
  if (galleryActive || pendingResultRecoveryInFlight) return null;
  galleryActive = true;
  try {
    try {
      const { default: storage } = await import('@react-native-async-storage/async-storage');
      await storage.removeItem(pendingKey);
      // Never relabel an older result as this profile selection.
      await ImagePicker.getPendingResultAsync();
      await storage.setItem(pendingKey, JSON.stringify({ scope, at: Date.now() }));
    } catch { /* Normal selection still works without process-death recovery. */ }
    return await launch();
  } finally {
    try {
      const { default: storage } = await import('@react-native-async-storage/async-storage');
      await storage.removeItem(pendingKey);
    } catch { /* A missing marker disables recovery. */ }
    galleryActive = false;
  }
}

export interface ProfilePhotoSelection {
  uri: string;
  source: ProfilePhotoSource;
}

export type ProfilePhotoConfirmationResult = 'confirm' | 'retry' | 'cancel';

export function claimProfileImageUri(uri: string) {
  const now = Date.now();
  claimedProfileImageUris.forEach((claimedAt, claimedUri) => {
    if (now - claimedAt >= DUPLICATE_IMAGE_CLAIM_WINDOW_MS) {
      claimedProfileImageUris.delete(claimedUri);
    }
  });

  const claimedAt = claimedProfileImageUris.get(uri);
  if (claimedAt && now - claimedAt < DUPLICATE_IMAGE_CLAIM_WINDOW_MS) {
    return false;
  }

  claimedProfileImageUris.set(uri, now);
  return true;
}

export function releaseProfileImageUri(uri: string) {
  claimedProfileImageUris.delete(uri);
}

export async function claimPendingProfileImageUri(scope: ProfilePickerScope = 'profile') {
  if (Platform.OS !== 'android' || pendingResultRecoveryInFlight || galleryActive) {
    return null;
  }

  pendingResultRecoveryInFlight = true;
  try {
    const { default: storage } = await import('@react-native-async-storage/async-storage');
    const saved = await storage.getItem(pendingKey);
    if (!saved) return null;
    await storage.removeItem(pendingKey);
    const marker = JSON.parse(saved);
    const age = Date.now() - marker?.at;
    if (marker?.scope !== scope || !Number.isSafeInteger(marker.at) || age < 0 || age > MAX_PENDING_AGE_MS) return null;
    const result = await ImagePicker.getPendingResultAsync();
    if (!result) {
      return null;
    }

    if ('code' in result) {
      return null;
    }

    if (result.canceled) {
      return null;
    }

    return result.assets?.[0]?.uri ?? null;
  } catch {
    return null;
  } finally {
    pendingResultRecoveryInFlight = false;
  }
}
