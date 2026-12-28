import type { ReactNode } from 'react';

export const RIDE_OVERLAY_PRIORITY = { information: 10, panel: 30, result: 75, confirmation: 80, payment: 70, sos: 100 };
export type RideOverlayEntry = {
  id: string;
  scope: string;
  priority: number;
  children: ReactNode;
  onRequestClose?: () => void;
  onShow?: () => void;
};
export type RideNotice = { title: string; message?: string; expiresAt: number; dedupeKey?: string };

/** UI only: never owns GPS, payments or ride state. No native modal presentations in a ride scope. */
export function createRideOverlayStore() {
  const scopes = new Set<string>();
  const scopeOwners = new Map<string, Set<string>>();
  const nativeOwners = new Set<string>();
  const toasts = new Set<string>();
  const entries = new Map<string, RideOverlayEntry>();
  const notices = new Map<string, RideNotice>();
  const queuedNotices = new Map<string, RideNotice[]>();
  // Informational notices only. Never suppress decisions, payment or SOS panels.
  const recentNotices = new Map<string, number>();
  const listeners = new Set<() => void>();
  let active: RideOverlayEntry | null = null;
  let snapshot: RideOverlayEntry[] = [];
  const notify = () => {
    snapshot = [...entries.values()];
    let next: RideOverlayEntry | null = null;
    if (!nativeOwners.size) {
      for (const entry of entries.values()) {
        if (entry.scope !== 'global' && !scopes.has(entry.scope)) continue;
        if (!next || entry.priority >= next.priority) next = entry;
      }
    }
    active = next;
    listeners.forEach(listener => listener());
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getActive: () => active,
    // Toasts never reserve the navigation/decision lock. Only the visible one
    // may speak or start its dismissal timer, including across native dismissals.
    getActiveToast: (): string | null => active || nativeOwners.size ? null : toasts.values().next().value ?? null,
    registerToast(id: string) {
      toasts.add(id);
      notify();
      return () => { if (toasts.delete(id)) notify(); };
    },
    // Stable scalar snapshot for screen controllers that only need visibility.
    hasActive: () => active !== null,
    getEntries: () => snapshot,
    hasNavigation: () => scopes.size > 0,
    // Includes UIKit dismissals still in flight, not just the currently visible overlay.
    isBusy: () => scopes.size > 0 || nativeOwners.size > 0 || entries.size > 0,
    getNotice: (scope: string) => notices.get(scope) ?? null,
    setScope(scope: string, enabled: boolean, owner = scope) {
      const owners = scopeOwners.get(scope) ?? new Set<string>();
      if (enabled) owners.add(owner); else owners.delete(owner);
      if (owners.size) scopeOwners.set(scope, owners); else scopeOwners.delete(scope);
      enabled = owners.size > 0;
      if (scopes.has(scope) === enabled) return;
      if (enabled) scopes.add(scope);
      else {
        scopes.delete(scope);
        notices.delete(scope);
        queuedNotices.delete(scope);
        for (const [id, entry] of entries) if (entry.scope === scope) entries.delete(id);
      }
      notify();
    },
    put(entry: RideOverlayEntry) { entries.set(entry.id, entry); notify(); },
    remove(id: string) { if (entries.delete(id)) notify(); },
    blockNative(id: string, blocked: boolean) {
      if (nativeOwners.has(id) === blocked) return;
      if (blocked) nativeOwners.add(id); else nativeOwners.delete(id);
      notify();
    },
    showNotice(scope: string, notice: RideNotice) {
      if (!scopes.has(scope)) return;
      const now = Date.now();
      if (notice.expiresAt <= now) return;
      for (const [key, expires] of recentNotices) if (expires <= now) recentNotices.delete(key);
      const key = JSON.stringify([scope, notice.dedupeKey ? ['event', notice.dedupeKey] : ['text', notice.title, notice.message]]);
      if (recentNotices.has(key)) return;
      const current = notices.get(scope);
      const queue = queuedNotices.get(scope) ?? [];
      if ([current, ...queue].some(item => item && (notice.dedupeKey
        ? item.dedupeKey === notice.dedupeKey : item.title === notice.title && item.message === notice.message))) return;
      if (recentNotices.size >= 256) recentNotices.delete(recentNotices.keys().next().value!);
      recentNotices.set(key, now + (notice.dedupeKey ? 10 * 60_000 : 15_000));
      if (current) {
        // Bounded informational FIFO, not a payment/confirmation queue.
        if (queue.length >= 20) queue.shift();
        queue.push(notice);
        queuedNotices.set(scope, queue);
      } else notices.set(scope, notice);
      notify();
    },
    clearNotice(scope: string, expected?: RideNotice) {
      if (expected && notices.get(scope) !== expected) return;
      const queue = queuedNotices.get(scope);
      let next = queue?.shift();
      while (next && next.expiresAt <= Date.now()) next = queue?.shift();
      // An informational event keeps its original lifetime, even behind a panel.
      if (next) { notices.set(scope, next); notify(); }
      else if (notices.delete(scope)) { queuedNotices.delete(scope); notify(); }
    },
    clearNotices(scope: string) {
      queuedNotices.delete(scope);
      if (notices.delete(scope)) notify();
    },
  };
}
export type RideOverlayStore = ReturnType<typeof createRideOverlayStore>;
