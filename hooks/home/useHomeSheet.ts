import { getTabBarMetrics } from '@/constants/navigation';
import { Spacing } from '@/constants/styles';
import { useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { HOME_MAP_PADDING } from '@/features/home/homeMapAppearance';
import { homeSheetStops, type SheetLevel } from '@/features/home/homeSheetSizing';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Platform, useWindowDimensions, type LayoutChangeEvent,
} from 'react-native';

import type { useHomeContext } from '@/hooks/home/useHomeContext';
import type { useHomePassengerActivity } from '@/hooks/home/useHomePassengerActivity';
import type { useHomeTripFeed } from '@/hooks/home/useHomeTripFeed';
import type { useHomeTripSelection } from '@/hooks/home/useHomeTripSelection';
type Props =
  Pick<ReturnType<typeof useHomeContext>,
    'isDriver'
    | 'isScreenActive'
    | 'currentUser'
    | 'width'
    | 'insets'
    | 'height'
    | 'router'
  >
  & Pick<ReturnType<typeof useHomeTripSelection>,
    'isHomeSheetLockedRetracted'
    | 'latestTrips'
  >
  & Pick<ReturnType<typeof useHomePassengerActivity>,
    'notificationsData'
    | 'availableDriverRequests'
    | 'availableTripRequestsLoading'
    | 'availableTripRequestsError'
    | 'refetchAvailableTripRequests'
  >
  & Pick<ReturnType<typeof useHomeTripFeed>,
    'tripsLoading'
    | 'tripsError'
    | 'refetchTrips'
  > & { hasMapPriorities?: boolean; hasRequestPickup?: boolean };
export function useHomeSheet({
  isDriver,
  isScreenActive = true,
  isHomeSheetLockedRetracted,
  currentUser,
  notificationsData,
  width,
  insets,
  height,
  latestTrips,
  availableDriverRequests,
  availableTripRequestsLoading,
  tripsLoading,
  availableTripRequestsError,
  tripsError,
  refetchAvailableTripRequests,
  refetchTrips,
  router,
  hasMapPriorities = false,
  hasRequestPickup = false,
}: Props) {
  const { fontScale } = useWindowDimensions();
  const [sheetLevel, setSheetLevel] = useState<SheetLevel>(1);
  const sheetOffline = !useDisplayReadsEnabled(true);

  const firstName = currentUser?.firstName?.trim() || currentUser?.name?.trim().split(/\s+/)[0] || '';
  // `name` is the account's display name in the current API (no separate username).
  const accountName = (currentUser?.name?.trim() || currentUser?.firstName?.trim() || '').normalize('NFC');
  const profileInitial = Array.from(Array.from(accountName)[0]?.toUpperCase() || '?')[0];

  const unreadNotifications = notificationsData?.unreadCount ?? 0;

  const tabBarMetrics = getTabBarMetrics(insets.bottom, fontScale);

  const sheetBottomOffset = Platform.OS === 'ios' ? Math.max(tabBarMetrics.height - 2, 0) : 0;

  // Android excludes the tab bar from the scene; iOS overlays it. Measure the
  // actual scene so the map keeps the same ~37% share as the reference layouts.
  const [viewport, setViewport] = useState<{ width: number; height: number } | null>(null);
  const onHomeLayout = useCallback((event: LayoutChangeEvent) => {
    const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
    if (nextWidth <= 0 || nextHeight <= 0) return;
    setViewport(previous => previous?.width === nextWidth && previous.height === nextHeight
      ? previous : { width: nextWidth, height: nextHeight });
  }, []);
  const viewportHeight = viewport?.width === width ? viewport.height
    : height - (Platform.OS === 'ios' ? 0 : tabBarMetrics.height);
  const availableHeight = Math.max(0, viewportHeight - sheetBottomOffset);
  // Priorities are overlays, not layout content: adding/removing one must never
  // resize the native map or push the discovery panel down.
  const topInset = insets.top || 0;
  const stops = useMemo(() => homeSheetStops(availableHeight, topInset, isDriver, fontScale),
    [availableHeight, topInset, isDriver, fontScale]);
  const level = sheetLevel === 2 && stops[2] === stops[1] ? 1 : sheetLevel;
  const locked = isHomeSheetLockedRetracted || hasRequestPickup;
  const effectiveTripsSheetOpen = level !== 0 && !locked;

  // An ongoing ride gets a compact summary with a real navigation action, not
  // the disabled collapsed discovery handle. Leave at least 45% to the map.
  const ongoingSheetHeight = Math.min(288, availableHeight * 0.55);
  const pickupSheetHeight = Math.min(fontScale > 1.3 ? 420 : 350, availableHeight * (fontScale > 1.3 ? 0.66 : 0.58));
  const sheetHeight = hasRequestPickup ? pickupSheetHeight : isHomeSheetLockedRetracted ? ongoingSheetHeight
    : stops[level];

  const [sheetMeasurement, setSheetMeasurement] = useState<{ height: number; width: number; open: boolean; expectedHeight: number } | null>(null);
  // Native layout events can arrive after blur, rotation, collapse or unmount.
  // Each committed layout context invalidates callbacks from the previous one.
  const layoutContext = useMemo(() => ({ width, open: effectiveTripsSheetOpen, isScreenActive, sheetHeight, stops, locked }),
    [width, effectiveTripsSheetOpen, isScreenActive, sheetHeight, stops, locked]);
  const liveLayoutContext = useRef<typeof layoutContext | null>(null);
  useLayoutEffect(() => {
    // A hidden sheet may settle after a cached/network update. Retain its current
    // valid size for the return to Home; only obsolete callbacks are discarded.
    liveLayoutContext.current = layoutContext;
    return () => { liveLayoutContext.current = null; };
  }, [isScreenActive, layoutContext]);
  // Resize the native map at most once for a downward pull and once on settlement.
  // Pixel-by-pixel motion belongs to the handle on the UI thread.
  const [preview, setPreview] = useState<{ context: typeof layoutContext; down: boolean } | null>(null);
  const dragging = preview?.context === layoutContext;
  const beginResize = useCallback((down: boolean) => {
    if (isScreenActive && !locked && liveLayoutContext.current === layoutContext) setPreview({ context: layoutContext, down });
  }, [isScreenActive, locked, layoutContext]);
  const finishResize = useCallback((next: SheetLevel) => {
    if (!isScreenActive || locked || liveLayoutContext.current !== layoutContext) return;
    setPreview(null);
    setSheetLevel(next);
  }, [isScreenActive, locked, layoutContext]);
  // Measure only to position the map control. Never feed this height back into
  // the sheet itself: its viewport determines its height, without a layout loop.
  const onSheetLayout = useCallback((event: LayoutChangeEvent) => {
    if (liveLayoutContext.current !== layoutContext) return;
    const measuredHeight = Math.ceil(event.nativeEvent.layout.height);
    if (!Number.isFinite(measuredHeight) || measuredHeight <= 0) return;
    setSheetMeasurement(previous => {
      if (liveLayoutContext.current !== layoutContext) return previous;
      return previous?.height === measuredHeight && previous.width === width && previous.open === effectiveTripsSheetOpen && previous.expectedHeight === sheetHeight
        ? previous : { height: measuredHeight, width, open: effectiveTripsSheetOpen, expectedHeight: sheetHeight };
    });
  }, [layoutContext, width, effectiveTripsSheetOpen, sheetHeight]);
  const displayedSheetHeight = sheetMeasurement?.width === width
    && sheetMeasurement.open === effectiveTripsSheetOpen && sheetMeasurement.expectedHeight === sheetHeight ? sheetMeasurement.height : sheetHeight;
  const locationButtonBottom = sheetBottomOffset + displayedSheetHeight + Spacing.md;
  const mapBottomOffset = sheetBottomOffset + (dragging && preview.down ? stops[0] : sheetHeight) - 26;
  const priorityTop = (insets.top || 0) + Spacing.lg + (fontScale > 1.3 && isDriver ? 150 : 56);
  const priorityBottom = sheetBottomOffset + sheetHeight + 72;
  // On short screens use the space BESIDE the location control instead of
  // changing the map/panel heights. The complete priority deck can scroll.
  const compactPriorities = viewportHeight - priorityTop - priorityBottom < 96;
  const mapPriorityLayout = { top: priorityTop,
    bottom: compactPriorities ? sheetBottomOffset + sheetHeight + 12 : priorityBottom,
    compact: compactPriorities };
  const homeMapPadding = HOME_MAP_PADDING;
  const showLocationLegend = !(hasMapPriorities && compactPriorities) && (locked || level !== 2);

  const tripCardWidth = Math.min(width - 40, 354);

  // Driver discovery is always clients, including after returning from a ride.
  const isRequestsSheetMode = isDriver;

  const sheetTitle = isHomeSheetLockedRetracted
    ? 'Trajet en cours'
    : isRequestsSheetMode
      ? 'Clients'
      : 'Trajets';

  const sheetLoading = isRequestsSheetMode ? availableTripRequestsLoading : tripsLoading && latestTrips.length === 0;

  const sheetError = isRequestsSheetMode ? availableTripRequestsError : tripsError && latestTrips.length === 0;

  const sheetEmpty = isRequestsSheetMode ? availableDriverRequests.length === 0 : latestTrips.length === 0;

  const refetchSheetContent = useCallback(() => {
    if (isRequestsSheetMode) {
      return refetchAvailableTripRequests();
    }

    return refetchTrips();
  }, [isRequestsSheetMode, refetchAvailableTripRequests, refetchTrips]);

  const openSheetIndex = useCallback(() => {
    if (isRequestsSheetMode) {
      router.push('/requests');
      return;
    }

    router.push('/search');
  }, [isRequestsSheetMode, router]);

  const toggleTripsSheet = useCallback(() => {
    if (locked || !isScreenActive) return;
    setPreview(null);
    setSheetLevel(current => current === 0 ? 1 : 0);
  }, [locked, isScreenActive]);
  const sheetSizing = useMemo(() => ({ stops, level, dragging, beginResize, finishResize }),
    [stops, level, dragging, beginResize, finishResize]);
  return {
    firstName,
    profileInitial,
    unreadNotifications,
    sheetBottomOffset,
    sheetHeight,
    sheetSizing,
    onSheetLayout,
    effectiveTripsSheetOpen,
    toggleTripsSheet,
    sheetTitle,
    openSheetIndex,
    isRequestsSheetMode,
    sheetLoading,
    sheetOffline,
    sheetError,
    refetchSheetContent,
    sheetEmpty,
    tripCardWidth,
    locationButtonBottom,
    mapBottomOffset,
    mapPriorityLayout,
    homeMapPadding,
    showLocationLegend,
    onHomeLayout,
  };
}
