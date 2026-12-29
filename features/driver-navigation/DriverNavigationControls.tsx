import type { useDriverNavigationFoundation } from '../../hooks/driver-navigation/useDriverNavigationFoundation';
import { isPassengerOnBoard, normalizeDriverLocationObject } from './navigationBooking';
import { styles } from '../screen-styles/app/trip/navigate/detail/index';
import { Colors } from '@/constants/styles';
import { RideModal } from '@/features/navigation/RideModal';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import type { RouteStep, Waypoint } from './navigationModel';
import { getConfirmedDropoffs } from './driverDropoffReceiptsModel';
import { DriverDropoffReceiptsSheet } from './DriverDropoffReceiptsSheet';
import { getDriverNavigationLayout } from './driverNavigationLayout';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
// Short labels with an icon: they keep one size so the dock never grows over the map; the full name is read aloud.
const DOCK_TEXT_SCALE = 1.3;
const DOCK_GAP = 8;

interface DriverNavigationControlsProps {
  foundation: ReturnType<typeof useDriverNavigationFoundation>;
  onContacts: () => void;
  contactsEnabled: boolean;
  tripActions: { handleEditTripFromNavigation: () => void; handlePauseTripFromNavigation: (reason?: 'emergency' | 'other') => void; handleShareTrip: () => Promise<void>; };
  voice: { speakNavigationMessage: (message: string, options?: { force?: boolean; }) => Promise<void>; buildInstructionSpeech: (step: RouteStep, intro?: string) => string; buildWaypointSpeech: (waypoint: Waypoint) => string; toggleVoiceGuidance: () => void; };
  passengerPresentation: { passengerStats: { totalPassengers: number; pendingPickups: number; pendingDropoffs: number; completedPickups: number; completedDropoffs: number; inVehicle: number; passengers: { name: string; pickedUp: boolean; droppedOff: boolean; id: string; }[]; }; fitVehicleAndPassengers: () => void; };
  forceRecalculateRoute: () => void;
  canToggleRouteSections?: boolean;
  dockHeight?: number;
  onDockHeight?: (height: number) => void;
}

interface DockCommand {
  key: string; icon: IconName; label: string; accessibilityLabel: string; hint?: string; onPress: () => void;
  expanded?: boolean; count?: number; busy?: boolean; disabled?: boolean;
}

/** Keep interruption, contacts and the passenger list reachable even when the stop panel is hidden. */
export function DriverNavigationControls({
  foundation,
  tripActions, onContacts, contactsEnabled,
  voice,
  passengerPresentation,
  forceRecalculateRoute,
  canToggleRouteSections = false,
  dockHeight, onDockHeight,
}: DriverNavigationControlsProps) {
  const [optionsVisible, setOptionsVisible] = useState(false);
  const { bookings, tripId, isScreenActive } = foundation.data;
  const completed = useMemo(() => getConfirmedDropoffs(bookings ?? [], tripId), [bookings, tripId]);
  const [receiptsTrip, setReceiptsTrip] = useState<string | null>(null);
  const closeReceipts = useCallback(() => setReceiptsTrip(null), []);
  useEffect(closeReceipts, [isScreenActive, tripId, closeReceipts]);
  const receiptsVisible = isScreenActive && receiptsTrip === tripId && completed.length > 0;
  const { width, height, fontScale } = useWindowDimensions();
  const layout = getDriverNavigationLayout(height, foundation.data.insets.top, foundation.data.insets.bottom, fontScale, dockHeight);
  const controlsWidth = width - Math.max(foundation.data.insets.left, 12) - Math.max(foundation.data.insets.right, 12);
  const commandSize = { width: (controlsWidth - DOCK_GAP * 3) / 4, minHeight: layout.controlsMinHeight, height: 'auto' as const, borderRadius: 18 };
  const menuWidth = Math.min(320, controlsWidth);
  // The options stop below the directions: the next turn stays readable while the menu is open.
  const menuMaxHeight = Math.max(80, height - layout.controlsBottom - layout.menuBottom - layout.guidanceTop - layout.guidanceMaxHeight - 8);
  const urgentBookingId = foundation.passengers.activePassengerInterruptionBooking?.id;
  useEffect(() => { setOptionsVisible(false); }, [isScreenActive, tripId, urgentBookingId]);
  const recenterOnMyPosition = () => {
    if (!foundation.data.isScreenActive) return;
    const location = normalizeDriverLocationObject(foundation.refs.currentLocationRef.current)
      ?? normalizeDriverLocationObject(foundation.mapState.currentLocation);
    if (!location) return;
    foundation.focusMapOnCoordinates(
      [{ latitude: location.coords.latitude, longitude: location.coords.longitude }],
      {
        durationMs: 300,
        edgePadding: { top: 150, right: 50, bottom: 300, left: 50 },
        logContext: 'recenter-driver',
        singleCoordinateDelta: 0.005,
      },
    );
  };
  const pausing = foundation.data.isPausingTrip || foundation.data.isRequestingDriverInterruption || foundation.data.isCancellingDriverInterruption;
  const interruptionPending = Boolean(foundation.passengers.activeDriverInterruptionRequest);
  const voiceOn = Boolean(foundation.mapState.isVoiceGuidanceEnabled);
  const remainingStops = (foundation.mapState.waypoints ?? []).filter(point => !point.completed).length;
  const onboard = bookings?.some(isPassengerOnBoard);
  const dock: DockCommand[] = [
    { key: 'interrupt', icon: interruptionPending ? 'hourglass-outline' : onboard ? 'stop-circle' : 'pause-circle',
      label: interruptionPending ? 'Suivi' : onboard ? 'Arrêt' : 'Pause',
      accessibilityLabel: interruptionPending ? 'Voir la demande d’arrêt' : onboard ? 'Demander un arrêt anticipé' : 'Mettre le trajet en pause',
      hint: interruptionPending ? 'Voir les réponses des passagers.' : onboard ? 'Demande l’accord des passagers à bord.' : 'Met le trajet en pause immédiatement.',
      disabled: pausing || (!bookings && !interruptionPending), busy: pausing,
      onPress: () => {
        if (!foundation.data.isPausingTrip && !foundation.data.isRequestingDriverInterruption && !foundation.data.isCancellingDriverInterruption) {
          tripActions.handlePauseTripFromNavigation();
        }
      } },
    { key: 'contact', icon: 'call-outline', label: 'Contact', accessibilityLabel: 'Contacter un passager',
      hint: 'Choisir un passager et un moyen de contact.', disabled: !contactsEnabled, onPress: onContacts },
    { key: 'stops', icon: 'people-outline', label: 'Étapes', accessibilityLabel: 'Les arrêts', count: remainingStops,
      hint: 'Liste des passagers à prendre et à déposer.', onPress: () => foundation.mapState.setPassengersPanelVisible(true) },
    { key: 'more', icon: optionsVisible ? 'close' : 'ellipsis-horizontal', label: optionsVisible ? 'Fermer' : 'Plus',
      accessibilityLabel: optionsVisible ? 'Fermer les options' : 'Options de navigation', expanded: optionsVisible,
      onPress: () => setOptionsVisible(value => !value) },
  ];
  const options: { label: string; icon: IconName; action: () => void; disabled?: boolean; busy?: boolean; hint?: string; switchOn?: boolean }[] = [
    ...(onboard && !interruptionPending ? [{ label: 'Arrêt d’urgence', icon: 'warning-outline' as const,
      disabled: pausing, hint: 'Envoie une demande urgente aux passagers à bord.',
      action: () => { void tripActions.handlePauseTripFromNavigation('emergency'); } }] : []),
    { label: 'Ma position', icon: 'locate', hint: 'Recentre la carte sur votre véhicule.', action: recenterOnMyPosition },
    { label: 'Son du guidage', icon: voiceOn ? 'volume-high' : 'volume-mute', switchOn: voiceOn,
      hint: voiceOn ? 'Coupe les annonces vocales.' : 'Réactive les annonces vocales.', action: voice.toggleVoiceGuidance },
    { label: 'Partager le trajet', icon: 'share-social-outline', disabled: foundation.data.isCreatingTripShareLink,
      busy: foundation.data.isCreatingTripShareLink, hint: 'Envoyer le lien de ce trajet à un proche.',
      action: () => { if (!foundation.data.isCreatingTripShareLink) void tripActions.handleShareTrip(); } },
    { label: 'Actualiser la route', icon: 'refresh', disabled: foundation.mapState.isLoadingRoute, busy: foundation.mapState.isLoadingRoute,
      action: () => { if (!foundation.mapState.isLoadingRoute && foundation.data.isScreenActive) forceRecalculateRoute(); } },
    { label: 'Modifier le trajet', icon: 'create-outline', action: tripActions.handleEditTripFromNavigation },
    ...(foundation.passengers.passengerMapLocations.length > 0 ? [{ label: 'Passagers sur la carte', icon: 'people' as const, action: passengerPresentation.fitVehicleAndPassengers }] : []),
    ...(completed.length > 0 ? [{ label: 'Mes gains', icon: 'receipt-outline' as const,
      action: () => { if (isScreenActive) setReceiptsTrip(tripId); }, disabled: !isScreenActive }] : []),
  ];
  const choose = (action: () => void, disabled?: boolean) => {
    if (!foundation.data.isScreenActive || disabled) return;
    setOptionsVisible(false); action();
  };
  const option = (item: typeof options[number]) => <TouchableOpacity key={item.label}
    style={[menuStyles.option, item.disabled && styles.floatingButtonDisabled]}
    disabled={Boolean(item.disabled || !isScreenActive)} onPress={() => choose(item.action, item.disabled)}
    accessibilityRole={item.switchOn === undefined ? 'button' : 'switch'} accessibilityLabel={item.label} accessibilityHint={item.hint}
    accessibilityState={{ disabled: Boolean(item.disabled || !isScreenActive), busy: item.busy, checked: item.switchOn }}>
    {item.busy ? <ActivityIndicator size="small" color={Colors.primaryDark} /> : <Ionicons name={item.icon} size={22} color={Colors.gray[700]} />}
    <Text style={menuStyles.label}>{item.label}</Text>
    {item.switchOn !== undefined && <Text style={menuStyles.setting}>{item.switchOn ? 'Activé' : 'Muet'}</Text>}
  </TouchableOpacity>;
  return (
    <View pointerEvents="box-none" style={[styles.floatingButtons, {
      right: Math.max(foundation.data.insets.right, 12), alignItems: 'flex-end', justifyContent: 'flex-end',
      // Keep the popup within its parent's touch bounds, especially on Android.
      flexDirection: 'row', gap: DOCK_GAP, bottom: layout.controlsBottom, zIndex: 45,
      width: optionsVisible ? Math.max(menuWidth, controlsWidth) : controlsWidth,
      minHeight: optionsVisible ? menuMaxHeight + layout.menuBottom : undefined,
    }]}>
      {optionsVisible && <View testID="driver-options-menu" style={[menuStyles.menu, { width: menuWidth, maxHeight: menuMaxHeight, bottom: layout.menuBottom }]}>
        <ScrollView bounces={false} style={menuStyles.scroll} contentContainerStyle={menuStyles.content}>
          {options.map(option)}
          {canToggleRouteSections && <View style={menuStyles.views} accessibilityLabel="Vue de la carte">
            <Ionicons name="map-outline" size={22} color={Colors.gray[700]} />
            <View style={menuStyles.segments}>
              {(['next', 'remaining'] as const).map(section => {
                const selected = foundation.mapState.routeSectionFocus === section;
                const label = section === 'next' ? 'Prochain arrêt' : 'Reste du trajet';
                return <TouchableOpacity key={section} style={[menuStyles.segment, selected && menuStyles.segmentSelected]}
                  disabled={!isScreenActive} onPress={() => choose(() => foundation.mapState.setRouteSectionFocus(section))}
                  accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled: !isScreenActive }}>
                  <Text style={[menuStyles.segmentLabel, selected && menuStyles.segmentLabelSelected]}>{label}</Text>
                </TouchableOpacity>;
              })}
            </View>
          </View>}
        </ScrollView>
      </View>}

      <View style={{ flexDirection: 'row', gap: DOCK_GAP }} onLayout={({ nativeEvent }) => {
        // Measure only the buttons, never the expanded menu's touch area.
        const measured = Math.ceil(nativeEvent.layout.height);
        if (Number.isFinite(measured) && measured > 0) onDockHeight?.(measured);
      }}>
        {dock.map(command => <TouchableOpacity key={command.key} testID={`driver-dock-${command.key}`}
          style={[menuStyles.command, commandSize, command.key === 'interrupt' && menuStyles.interrupt,
            (command.disabled || !isScreenActive) && styles.floatingButtonDisabled]}
          onPress={() => {
            if (!foundation.data.isScreenActive || command.disabled) return;
            if (command.key !== 'more') setOptionsVisible(false);
            command.onPress();
          }}
          disabled={!isScreenActive || command.disabled} accessibilityRole="button"
          accessibilityLabel={command.accessibilityLabel} accessibilityHint={command.hint}
          accessibilityValue={command.count ? { text: `${command.count} restant${command.count > 1 ? 's' : ''}` } : undefined}
          accessibilityState={{ disabled: !isScreenActive || !!command.disabled, busy: command.busy, expanded: command.expanded }}>
          {command.busy ? <ActivityIndicator size="small" color={Colors.dangerDark} />
            : <Ionicons name={command.icon} size={24} color={command.key === 'interrupt' ? Colors.dangerDark : Colors.primaryDark} />}
          <Text style={[menuStyles.caption, command.key === 'interrupt' && menuStyles.interruptLabel]} numberOfLines={1}
            adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={DOCK_TEXT_SCALE}>{command.label}</Text>
          {Boolean(command.count) && <View style={menuStyles.badge} accessible={false}>
            <Text style={menuStyles.badgeText} maxFontSizeMultiplier={DOCK_TEXT_SCALE}>{command.count}</Text>
          </View>}
        </TouchableOpacity>)}
      </View>

      <RideModal inApp visible={receiptsVisible} transparent animationType="none" onRequestClose={closeReceipts}>
        {receiptsVisible && <DriverDropoffReceiptsSheet bookings={completed} active={isScreenActive} onClose={closeReceipts} />}
      </RideModal>
    </View>
  );
}

// Same action orange as the confirmations; white digits stay above 4.5:1 (4.6:1).
const ACTION_ORANGE = '#D1430F';
// Darker orange for text on the pale selected surface (5.2:1); ACTION_ORANGE would only reach 4.2:1.
const SELECTED_TEXT = '#B93A0C';

const menuStyles = StyleSheet.create({
  menu: { position: 'absolute', right: 0, backgroundColor: Colors.white, borderRadius: 18,
    borderWidth: 1, borderColor: Colors.gray[200], overflow: 'hidden', elevation: 4 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 6, paddingTop: 6, paddingBottom: 4 },
  setting: { color: Colors.gray[700], fontSize: 14, fontWeight: '600' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48 },
  label: { color: Colors.gray[800], fontSize: 15, lineHeight: 20, fontWeight: '600', flex: 1 },
  views: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 12, paddingRight: 6, paddingVertical: 4 },
  segments: { flex: 1, flexDirection: 'row', gap: 6 },
  segment: { flex: 1, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: Colors.gray[200],
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 6 },
  segmentSelected: { borderColor: ACTION_ORANGE, backgroundColor: '#FFF1EB' },
  segmentLabel: { color: Colors.gray[700], fontSize: 14, lineHeight: 18, fontWeight: '600', textAlign: 'center' },
  segmentLabelSelected: { color: SELECTED_TEXT, fontWeight: '700' },
  command: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.white, gap: 3, paddingHorizontal: 4, paddingVertical: 7 },
  interrupt: { backgroundColor: '#FFF1EF', borderWidth: 1, borderColor: '#FFC8BB' },
  caption: { color: Colors.gray[800], fontSize: 12, lineHeight: 16, fontWeight: '700', textAlign: 'center' },
  interruptLabel: { color: Colors.dangerDark },
  badge: { position: 'absolute', top: 5, right: 8, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10,
    backgroundColor: ACTION_ORANGE, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Colors.white, fontSize: 11, lineHeight: 14, fontWeight: '800' },
});
