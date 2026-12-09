import React, { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BackHandler, Keyboard, Platform, StyleSheet, View } from 'react-native';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { createRideOverlayStore } from './rideOverlayStore';
import { RideOverlayContext, RideOverlayScopeContext, RideOverlayVisibilityContext } from './rideOverlayContext';
import { RideNoticeBanner } from './RideNoticeBanner';

const subscribeNothing = () => () => {};
const noOverlay = () => null;
const noActiveOverlay = () => false;
const emptyEntries: import('./rideOverlayStore').RideOverlayEntry[] = [];
const noEntries = () => emptyEntries;
/** Store-only consumers must not rerender when a panel republishes its JSX. */
export function useRideOverlayStore() { return useContext(RideOverlayContext); }
export function useRideOverlay() {
  const store = useContext(RideOverlayContext);
  const active = useSyncExternalStore(store?.subscribe ?? subscribeNothing, store?.getActive ?? noOverlay, noOverlay);
  return { store, active };
}

/** Producers of RideModal children must not subscribe to those children's identity.
 * A boolean only changes on open/close, not when a panel publishes fresh JSX. */
export function useHasRideOverlay() {
  const store = useContext(RideOverlayContext);
  return useSyncExternalStore(store?.subscribe ?? subscribeNothing, store?.hasActive ?? noActiveOverlay, noActiveOverlay);
}

function RideOverlayHost({ scope, enabled = true }: { scope: string; enabled?: boolean }) {
  const { active, store } = useRideOverlay();
  const entries = useSyncExternalStore(store?.subscribe ?? subscribeNothing, store?.getEntries ?? noEntries, noEntries);
  const foreground = useAppIsActive();
  const shown = enabled && foreground && active?.scope === scope ? active : null;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  // Preserve Modal.onShow for lazy native content (especially the location picker).
  // Fire after commit, only for the visible panel, not on every children update.
  useEffect(() => { shownRef.current?.onShow?.(); }, [shown?.id]);
  useEffect(() => {
    if (!shown || Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      shown.onRequestClose?.(); return true;
    });
    return () => subscription.remove();
  }, [shown]);
  useEffect(() => {
    if (!shown?.id) return;
    return () => Keyboard.dismiss();
  }, [shown?.id]);
  // Keep suspended panels mounted: nested forms must not reset or repeatedly
  // register/unregister when a higher-priority panel takes their place.
  return <>{entries.filter(entry => enabled && entry.scope === scope).map(entry => {
    const visible = entry.id === shown?.id;
    return <View key={entry.id} style={[styles.overlay, !visible && styles.hidden]}
      pointerEvents={visible ? 'auto' : 'none'} accessibilityViewIsModal={visible}
      accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'yes' : 'no-hide-descendants'}
      onAccessibilityEscape={entry.onRequestClose}>
      <RideOverlayVisibilityContext.Provider value={visible}>{entry.children}</RideOverlayVisibilityContext.Provider>
    </View>;
  })}</>;
}

export function RideOverlayProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(createRideOverlayStore);
  return <RideOverlayContext.Provider value={store}>
    {children}
    <RideOverlayHost scope="global" />
  </RideOverlayContext.Provider>;
}

/** Host lives inside its navigation route: child hooks retain the correct focus/theme contexts. */
export function RideOverlayScope({ scopeKey, active, children }: {
  scopeKey: string; active: boolean; children: React.ReactNode;
}) {
  const { store, active: overlay } = useRideOverlay();
  const owner = useId();
  const value = useMemo(() => ({ key: scopeKey, active }), [scopeKey, active]);
  useLayoutEffect(() => {
    store?.setScope(scopeKey, active, owner);
    return () => store?.setScope(scopeKey, false, owner);
  }, [store, scopeKey, active, owner]);
  return <RideOverlayScopeContext.Provider value={value}>
    {/* Keep both native parents stable when the input shield changes. Fabric
        flattening on dismissal can reparent children still held by an Android
        screen transition, causing addViewAt / "child already has a parent". */}
    <View collapsable={false} style={styles.fill}>
      <View collapsable={false} style={styles.fill} pointerEvents={overlay ? 'none' : 'auto'}
        accessibilityElementsHidden={Boolean(overlay)} importantForAccessibility={overlay ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      {active && <RideNoticeBanner scope={scopeKey} />}
      <RideOverlayHost scope={scopeKey} enabled={active} />
    </View>
  </RideOverlayScopeContext.Provider>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 10000, elevation: 10000 },
  hidden: { display: 'none' },
});
