import {
  DialogVariant,
  DialogAction,
  DialogOptions,
  DialogState,
  PendingDialogAction,
  DialogContextValue,
} from '../../features/dialogs/dialogTypes';
import React, { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { RideModal as Modal } from '@/features/navigation/RideModal';
import { RideOverlayProvider } from '@/features/navigation/RideOverlayProvider';
import { RIDE_OVERLAY_PRIORITY } from '@/features/navigation/rideOverlayStore';
import { Ionicons } from '@expo/vector-icons';
import { BorderRadius, Colors, FontSizes, FontWeights, Spacing } from '@/constants/styles';
import { ACTION_COLORS } from '@/constants/actionColors';
import { getApiErrorMessage } from '@/utils/errorHelpers';
import { RideInformationAutoDismiss } from '@/features/navigation/RideInformationAutoDismiss';
import { canAutoDismissNavigationDialog } from '@/features/dialogs/informationalDialog';

const DialogContext = createContext<DialogContextValue | undefined>(undefined);

const VARIANT_CONFIG: Record<
  DialogVariant,
  { icon: keyof typeof Ionicons.glyphMap; accent: string; background: string }
> = {
  info: {
    icon: 'information-circle',
    accent: Colors.info,
    background: 'rgba(52, 152, 219, 0.12)',
  },
  success: {
    icon: 'checkmark-circle',
    accent: Colors.success,
    background: 'rgba(46, 204, 113, 0.12)',
  },
  warning: {
    icon: 'warning',
    accent: Colors.warning,
    background: 'rgba(247, 184, 1, 0.16)',
  },
  danger: {
    icon: 'alert-circle',
    accent: Colors.danger,
    background: 'rgba(239, 68, 68, 0.14)',
  },
};

export function DialogProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [runningActionLabel, setRunningActionLabel] = useState<string | null>(null);
  const pendingDismissActionRef = useRef<PendingDialogAction | null>(null);
  const ownerKeyRef = useRef<string | undefined>(undefined);

  const hideDialog = useCallback(() => {
    ownerKeyRef.current = undefined;
    pendingDismissActionRef.current = null;
    setDialog(null);
    setRunningActionLabel(null);
  }, []);
  const hideDialogFor = useCallback((ownerKey: string) => {
    if (ownerKeyRef.current === ownerKey) hideDialog();
  }, [hideDialog]);

  const showDialog = useCallback(
    (options: DialogOptions) => {
      ownerKeyRef.current = options.ownerKey;
      // A new dialog supersedes an action awaiting dismissal of an older one.
      pendingDismissActionRef.current = null;
      const variant = options.variant ?? 'info';
      const message =
        (variant === 'danger' || variant === 'warning') && options.message
          ? getApiErrorMessage(
              { message: options.message },
              variant === 'warning'
                ? "Cette action n'a pas pu \u00eatre termin\u00e9e. V\u00e9rifiez les informations puis r\u00e9essayez."
                : 'Une erreur est survenue. Veuillez r\u00e9essayer.',
            )
          : options.message;
      setRunningActionLabel(null);
      setDialog({
        visible: true,
        variant,
        icon: options.icon ?? VARIANT_CONFIG[variant].icon,
        previewImageUri: options.previewImageUri,
        content: options.content,
        dismissible: options.dismissible ?? true,
        autoDismiss: options.autoDismiss === true && canAutoDismissNavigationDialog(options),
        title: options.title,
        message,
        actions:
          options.actions && options.actions.length > 0
            ? options.actions
            : [{ label: 'Fermer', variant: 'primary' }],
      });
    },
    [],
  );

  const value = useMemo(() => ({ showDialog, hideDialog, hideDialogFor }), [showDialog, hideDialog, hideDialogFor]);

  const currentVariant = dialog?.variant ?? 'info';
  const variantStyle = VARIANT_CONFIG[currentVariant];

  const runDialogAction = useCallback(async ({ action, dialog: sourceDialog }: PendingDialogAction) => {
    setRunningActionLabel(action.label);

    try {
      await action.onPress?.();
    } catch (error) {
      console.error(`[DialogProvider] Action failed: ${action.label}`, error);
      setDialog((currentDialog) =>
        !currentDialog || currentDialog === sourceDialog
          ? {
              visible: true,
              variant: 'danger',
              icon: VARIANT_CONFIG.danger.icon,
              dismissible: true,
              title: 'Action impossible',
              message: 'Une erreur inattendue est survenue. Veuillez réessayer.',
              actions: [{ label: 'Fermer', variant: 'primary' }],
            }
          : currentDialog,
      );
    } finally {
      setRunningActionLabel(null);
    }
  }, []);

  const handleModalDismiss = useCallback(() => {
    const pendingAction = pendingDismissActionRef.current;
    if (!pendingAction) return;

    pendingDismissActionRef.current = null;
    void runDialogAction(pendingAction);
  }, [runDialogAction]);

  const handleActionPress = (action: DialogAction) => {
    if (runningActionLabel) return;

    if (!action.onPress) {
      hideDialog();
      return;
    }

    const pendingAction = { action, dialog };

    if (action.autoClose === false) {
      void runDialogAction(pendingAction);
      return;
    }

    setRunningActionLabel(action.label);

    // The chosen action now owns dismissal, including the iOS onDismiss callback.
    ownerKeyRef.current = undefined;
    if (Platform.OS === 'ios') {
      // iOS must finish dismissing the current native modal before another
      // modal or screen is presented. Otherwise, an invisible modal layer can
      // remain above the app and block every touch on the underlying screen.
      pendingDismissActionRef.current = pendingAction;
      setDialog(null);
      return;
    }

    setDialog(null);
    void runDialogAction(pendingAction);
  };

  const handleRequestClose = useCallback(() => {
    if (dialog?.dismissible !== false) {
      hideDialog();
    }
  }, [dialog?.dismissible, hideDialog]);

  const getActionLoaderColor = (action: DialogAction) => {
    if (!action.variant || action.variant === 'primary') {
      return Colors.white;
    }

    if (action.variant === 'danger' || action.variant === 'destructive') {
      return Colors.white;
    }

    return Colors.gray[800];
  };

  return (
    <DialogContext.Provider value={value}>
      <RideOverlayProvider>
      {children}
      <Modal
        priority={RIDE_OVERLAY_PRIORITY.confirmation}
        visible={dialog?.visible ?? false}
        transparent
        animationType="fade"
        onDismiss={handleModalDismiss}
        onRequestClose={handleRequestClose}
      >
        <View style={styles.overlay}>
          <View style={styles.card}>
            <RideInformationAutoDismiss noticeKey={dialog} enabled={dialog?.autoDismiss === true && !runningActionLabel}
              onDismiss={() => setDialog(current => current === dialog ? null : current)} />
            {dialog?.previewImageUri ? (
              <Image
                key={dialog.previewImageUri}
                source={{ uri: dialog.previewImageUri }}
                style={styles.previewImage}
                resizeMode="cover"
              />
            ) : dialog?.content ? null : (
              <View style={[styles.iconWrapper, { backgroundColor: variantStyle.background }]}>
                <View style={[styles.iconBadge, { backgroundColor: variantStyle.accent }]}>
                  <Ionicons name={dialog?.icon ?? variantStyle.icon} size={28} color={Colors.white} />
                </View>
              </View>
            )}
            <Text style={styles.title}>{dialog?.title}</Text>
            {dialog?.message ? <Text style={styles.message}>{dialog.message}</Text> : null}
            {dialog?.content ? <View style={styles.content}>{dialog.content}</View> : null}
            <View style={styles.actions}>
              {dialog?.actions?.map((action) => {
                const isRunningAction = runningActionLabel === action.label;
                const actionVariant = action.variant ?? 'primary';

                return (
                  <TouchableOpacity
                    key={action.label}
                    onPress={() => handleActionPress(action)}
                    disabled={Boolean(runningActionLabel)}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: Boolean(runningActionLabel), busy: isRunningAction }}
                    style={[
                      styles.actionButton,
                      actionVariant === 'primary' && styles.actionPrimary,
                      actionVariant === 'secondary' && styles.actionSecondary,
                      actionVariant === 'ghost' && styles.actionGhost,
                      (actionVariant === 'danger' || actionVariant === 'destructive') &&
                        styles.actionDanger,
                      runningActionLabel && action.label !== runningActionLabel && styles.actionDisabled,
                    ]}
                  >
                    <View style={styles.actionContent}>
                      {isRunningAction && (
                        <ActivityIndicator size="small" color={getActionLoaderColor(action)} />
                      )}
                      <Text
                        style={[
                          styles.actionText,
                          actionVariant === 'primary' && styles.actionTextPrimary,
                          actionVariant === 'ghost' && styles.actionTextGhost,
                          (actionVariant === 'danger' || actionVariant === 'destructive') &&
                            styles.actionTextDanger,
                        ]}
                      >
                        {action.label}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
      </RideOverlayProvider>
    </DialogContext.Provider>
  );
}

export function useDialog() {
  const context = useContext(DialogContext);
  if (!context) {
    throw new Error('useDialog must be used within a DialogProvider');
  }
  return context;
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15,15,15,0.7)',
    justifyContent: 'center',
    padding: Spacing.xl,
  },
  card: {
    backgroundColor: Colors.white,
    borderRadius: BorderRadius.xxl,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconWrapper: {
    width: 80,
    height: 80,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: FontSizes.xl,
    fontWeight: FontWeights.bold,
    color: Colors.gray[900],
    textAlign: 'center',
  },
  message: {
    fontSize: FontSizes.base,
    color: Colors.gray[600],
    textAlign: 'center',
    lineHeight: 22,
  },
  previewImage: {
    width: 184,
    height: 184,
    borderRadius: 92,
    backgroundColor: Colors.gray[100],
    borderWidth: 4,
    borderColor: Colors.white,
    shadowColor: Colors.black,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 8,
  },
  content: {
    width: '100%',
  },
  actions: {
    width: '100%',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  actionButton: {
    minHeight: 48,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.gray[200],
  },
  actionContent: {
    minHeight: 20,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  actionPrimary: {
    backgroundColor: ACTION_COLORS.orange,
    borderColor: ACTION_COLORS.orange,
  },
  actionSecondary: {
    backgroundColor: Colors.gray[200],
    borderColor: Colors.gray[300],
  },
  actionGhost: {
    backgroundColor: Colors.gray[100],
    borderColor: Colors.gray[300],
  },
  actionDanger: {
    borderColor: Colors.dangerDark,
    backgroundColor: Colors.dangerDark,
  },
  actionDisabled: {
    opacity: 0.5,
  },
  actionText: {
    flexShrink: 1,
    textAlign: 'center',
    fontWeight: FontWeights.semibold,
    color: Colors.gray[800],
  },
  actionTextPrimary: {
    color: Colors.white,
  },
  actionTextGhost: {
    color: Colors.gray[800],
  },
  actionTextDanger: {
    color: Colors.white,
  },
});
