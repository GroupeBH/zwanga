import { useCallback } from 'react';
import { useDialog } from '@/components/ui/DialogProvider';
import { canAutoDismissNavigationDialog } from '@/features/dialogs/informationalDialog';
import type { DialogOptions } from '@/features/dialogs/dialogTypes';

export function useNavigationDialog() {
  const dialog = useDialog();
  const show = dialog.showDialog;
  const showDialog = useCallback((options: DialogOptions) => {
    show({ ...options, autoDismiss: canAutoDismissNavigationDialog(options) });
  }, [show]);
  return { ...dialog, showDialog };
}
