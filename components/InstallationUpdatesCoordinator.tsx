import { useInstallationUpdates } from '@/hooks/useInstallationUpdates';
import { useUpdateNotificationOpen } from '@/hooks/useUpdateNotificationOpen';
import { useRetentionContact } from '@/hooks/useRetentionContact';
export function InstallationUpdatesCoordinator() { useInstallationUpdates(); useUpdateNotificationOpen(); useRetentionContact(); return null; }
