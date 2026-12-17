import { type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';

export type DialogVariant = 'info' | 'success' | 'warning' | 'danger';

export interface DialogAction {
  label: string;
  onPress?: () => unknown;
  /** Defaults to primary; ghost remains a lower-emphasis, neutral filled action. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'destructive';
  autoClose?: boolean;
}

export interface DialogOptions {
  /** Stable ride event identity, used only by informational ride banners. */
  dedupeKey?: string;
  /** Optional owner key for targeted dismissal; never closes a newer dialog. */
  ownerKey?: string;
  title: string;
  message?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  previewImageUri?: string;
  content?: ReactNode;
  variant?: DialogVariant;
  actions?: DialogAction[];
  dismissible?: boolean;
  /** Navigation information only; actions, warnings and forms remain manual. */
  autoDismiss?: boolean;
}

export interface DialogState extends DialogOptions {
  visible: boolean;
}

export interface PendingDialogAction {
  action: DialogAction;
  dialog: DialogState | null;
}

export interface DialogContextValue {
  showDialog: (options: DialogOptions) => void;
  hideDialog: () => void;
  hideDialogFor: (ownerKey: string) => void;
}
