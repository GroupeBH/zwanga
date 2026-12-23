import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'zwanga_intro_completed_v1';
let completed = false;

export const hasCompletedIntroduction = () => completed;

/** Optional presentation preference only: never a session or permission gate. */
export async function readIntroductionCompleted(): Promise<boolean> {
  const value = await AsyncStorage.getItem(KEY);
  completed = completed || value === '1';
  return completed;
}

export function completeIntroduction(): void {
  completed = true;
  // Continue immediately, even if native storage is unavailable or slow.
  void (async () => { await AsyncStorage.setItem(KEY, '1'); })().catch(() => {});
}
