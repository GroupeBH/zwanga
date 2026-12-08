import type { ViewStyle } from 'react-native';

/** Minimum layout target for icon-only actions; does not change icon artwork. */
export const ICON_BUTTON_TARGET: ViewStyle = {
  minWidth: 48,
  minHeight: 48,
  alignItems: 'center',
  justifyContent: 'center',
};
