import React, { useContext, useId, useLayoutEffect, useSyncExternalStore } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RideOverlayContext } from './rideOverlayContext';
import { RideInformationAutoDismiss } from './RideInformationAutoDismiss';

const noopSubscription = () => () => {};
const noToast = () => null;

/** Inline, with no backdrop or Android back handler. A decision always takes priority. */
export function RideToast({ noticeKey, title, detail, onClose, onOpen, openLabel, children }: {
  noticeKey: string; title: string; detail?: string; onClose: () => void;
  onOpen?: () => void; openLabel?: string; children?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const store = useContext(RideOverlayContext);
  const id = useId();
  const shown = useSyncExternalStore(store?.subscribe ?? noopSubscription, store?.getActiveToast ?? noToast, noToast);
  useLayoutEffect(() => store?.registerToast(id), [id, store]);
  if (store && shown !== id) return null;
  const content = <>
    <Ionicons name="checkmark-circle" color="#72E1B0" size={22} />
    <View style={s.text}>
      <Text style={s.title}>{title}</Text>
      {!!detail && <Text style={s.detail}>{detail}</Text>}
    </View>
  </>;
  return <View pointerEvents="box-none" style={[s.position, { top: insets.top + 64 }]}>
    <View style={s.toast} accessibilityLiveRegion="polite">
      {children}
      <RideInformationAutoDismiss noticeKey={noticeKey} onDismiss={onClose} />
      {onOpen ? <TouchableOpacity accessibilityRole="button" accessibilityHint={openLabel} style={s.body} onPress={onOpen}>
        {content}
      </TouchableOpacity> : <View style={s.body}>{content}</View>}
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Fermer le message" style={s.close} onPress={onClose}>
        <Ionicons name="close" size={20} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  </View>;
}

const s = StyleSheet.create({
  position: { position: 'absolute', left: 12, right: 12, zIndex: 1100, alignItems: 'center' },
  toast: { width: '100%', maxWidth: 430, backgroundColor: '#1E294A', borderRadius: 18, flexDirection: 'row', alignItems: 'center', elevation: 5 },
  body: { flex: 1, minHeight: 48, paddingLeft: 14, paddingVertical: 12, gap: 10, flexDirection: 'row', alignItems: 'center' },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15, color: '#FFFFFF', fontWeight: '700' },
  detail: { fontSize: 13, color: '#E2E8F0' },
  close: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
});
