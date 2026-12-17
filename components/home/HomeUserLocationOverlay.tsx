import { useState, type RefObject } from 'react';
import { View, StyleSheet } from 'react-native';
import type MapView from 'react-native-maps';
import type { HomeLocationCalloutHandle, MapCoordinate } from '@/features/home/homeTypes';
import { locationCalloutPlacement, useHomeLocationCallout } from '@/hooks/home/useHomeLocationCallout';
import { HomeUserLocationCallout } from './HomeUserLocationCallout';

export function HomeUserLocationOverlay({ mapRef, handleRef, coordinate, address }: {
  mapRef: RefObject<MapView | null>; handleRef: RefObject<HomeLocationCalloutHandle | null>;
  coordinate: MapCoordinate; address?: string;
}) {
  const { point, hide } = useHomeLocationCallout(mapRef, handleRef, coordinate);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [bubble, setBubble] = useState({ width: 0, height: 0 });
  const position = locationCalloutPlacement(point, viewport, bubble);
  return <View pointerEvents="box-none" style={StyleSheet.absoluteFillObject} onLayout={({ nativeEvent: { layout } }) => {
    if (layout.width !== viewport.width || layout.height !== viewport.height) {
      hide(); setViewport({ width: layout.width, height: layout.height });
    }
  }}>
    {point && <View pointerEvents="none" style={{ position: 'absolute',
      left: position?.left ?? 0, top: position?.top ?? 0, opacity: position ? 1 : 0 }}
      onLayout={({ nativeEvent: { layout } }) => {
        if (layout.width !== bubble.width || layout.height !== bubble.height) setBubble({ width: layout.width, height: layout.height });
      }}>
      <HomeUserLocationCallout address={address} pointerOffset={position?.pointerOffset ?? 0} />
    </View>}
  </View>;
}
