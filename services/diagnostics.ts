import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

type CrashModule = typeof import('@react-native-firebase/crashlytics');
let moduleCache: CrashModule | null | undefined;
const startedAt = Date.now();
let currentScreen = 'startup';

function getReporter() {
  if (__DEV__ || Platform.OS === 'web') return null;
  if (moduleCache === undefined) {
    try {
      // Lazy and optional in an older development client; release needs a native rebuild.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      moduleCache = require('@react-native-firebase/crashlytics') as CrashModule;
      moduleCache.getCrashlytics();
    } catch { moduleCache = null; }
  }
  return moduleCache;
}

export function initializeDiagnostics() {
  try {
    const reporter = getReporter();
    if (!reporter) return;
    void reporter.setAttributes(reporter.getCrashlytics(), {
      app_version: Constants.expoConfig?.version ?? 'unknown',
      device_model: Device.modelName ?? 'unknown',
      os_version: String(Platform.Version),
      screen: currentScreen,
    }).catch(() => undefined);
  } catch { /* Diagnostics must never prevent startup. */ }
}

export function recordDiagnosticScreen(screen: string) {
  currentScreen = screen;
  try {
    const reporter = getReporter();
    if (!reporter) return;
    void reporter.setAttribute(reporter.getCrashlytics(), 'screen', screen).catch(() => undefined);
    reporter.log(reporter.getCrashlytics(), `screen:${screen}`);
  } catch { /* best effort */ }
}

/** Only the target mode and number of discovery pins. Never include GPS, rides or user IDs. */
export function recordHomeMapDiagnostic(driver: boolean, pinCount?: number) {
  if (Platform.OS !== 'ios') return;
  try {
    const reporter = getReporter();
    if (!reporter) return;
    const phase = pinCount === undefined ? 'selected' : `rendered pins=${pinCount}`;
    reporter.log(reporter.getCrashlytics(), `[HomeMap] ${driver ? 'driver' : 'passenger'} ${phase}`);
  } catch { /* Optional even when switching with the native reporter unavailable. */ }
}

export function reportUnexpectedError(error: Error, componentStack?: string | null) {
  try {
    const reporter = getReporter();
    if (!reporter) return;
    if (componentStack) reporter.log(reporter.getCrashlytics(), componentStack.slice(0, 4000));
    reporter.recordError(reporter.getCrashlytics(), error);
  } catch { /* keep the error recovery UI usable */ }
}

export const getStartupElapsedMs = () => Date.now() - startedAt;

/** Callers supply only allow-listed entry labels and numeric measurements. */
export function reportEntryDiagnostic(code: string, measurements: string, nonfatal: boolean) {
  try {
    const reporter = getReporter();
    if (!reporter) return;
    const instance = reporter.getCrashlytics();
    reporter.log(instance, `[AppEntry] ${code} ${measurements}`);
    // Ordinary offline/auth failures leave a breadcrumb, not a crash report.
    if (nonfatal) {
      const error = new Error(code);
      error.name = 'AppEntryError';
      reporter.recordError(instance, error);
    }
  } catch { /* Never block entry on a missing native reporter. */ }
}
