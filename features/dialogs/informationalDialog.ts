import type { DialogOptions } from './dialogTypes';

export const RIDE_INFORMATION_DURATION_MS = 6_000;

/** Positive opt-in at navigation callers; a timer must never decide for the user. */
export function canAutoDismissNavigationDialog(options: DialogOptions) {
  return options.autoDismiss !== false && options.dismissible !== false && !options.content && !options.previewImageUri &&
    (!options.variant || options.variant === 'info' || options.variant === 'success') &&
    !options.actions?.some(action => action.onPress || action.autoClose === false ||
      action.variant === 'danger' || action.variant === 'destructive');
}
