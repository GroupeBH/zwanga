import React from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { styles } from '@/features/home/HomeMap.styles';

/** Regular React Native content, outside the map's Android bitmap callout renderer. */
export function HomeUserLocationCallout({ address, pointerOffset = 0 }: { address?: string | null; pointerOffset?: number }) {
  const { width, fontScale } = useWindowDimensions();
  const bubbleWidth = Math.min(fontScale > 1.4 ? 320 : 264, Math.max(0, width - 48));
  const label = address?.trim() || 'Position sur la carte';

  return (
    <View style={{ width: bubbleWidth }}>
      <View collapsable={false} style={styles.userLocationCalloutFrame}
        accessible accessibilityLabel={`Ma position. ${label}`}>
        <View style={styles.userLocationCallout}>
          <View style={styles.userLocationCalloutIcon} accessible={false}>
            <View style={styles.userLocationCalloutTarget} />
          </View>
          <View style={styles.userLocationCalloutContent}>
            <Text style={styles.userLocationCalloutTitle}>Ma position</Text>
            <Text style={styles.userLocationCalloutAddress} numberOfLines={2} ellipsizeMode="tail">
              {label}
            </Text>
          </View>
        </View>
        <View style={[styles.userLocationCalloutPointer, { left: pointerOffset }]} />
      </View>
    </View>
  );
}
