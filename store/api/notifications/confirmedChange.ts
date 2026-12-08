export type NotificationChange = { ids?: string[]; read?: boolean; remove?: boolean };
type NotificationPages = { pages: { notifications: { id: string; isRead: boolean }[] }[] };

export function updateNotificationPages(draft: NotificationPages, change: NotificationChange) {
  const ids = change.ids ? new Set(change.ids) : null;
  for (const page of draft.pages) {
    if (change.remove) page.notifications = page.notifications.filter(row => !ids?.has(row.id));
    else for (const row of page.notifications) {
      if ((!ids || ids.has(row.id)) && change.read !== undefined) row.isRead = change.read;
    }
  }
  // Counts/offsets are server-owned and reconciled by the bounded invalidation read.
}

/** No optimistic acknowledgement: keep existing rows on a refused/ambiguous mutation. */
export async function applyConfirmedNotificationChange(
  queryFulfilled: Promise<unknown>, apply: () => void,
) {
  try {
    await queryFulfilled;
    apply();
  } catch { /* The mutation caller owns the error UI; do not acknowledge failure locally. */ }
}
