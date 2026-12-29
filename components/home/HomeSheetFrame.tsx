import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { View, type ViewProps } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { nextSheetLevel, sheetLevelAfterDrag, type SheetLevel } from '@/features/home/homeSheetSizing';
import { styles } from '@/features/home/HomeTripsSheet.styles';
import type { useHomeSheet } from '@/hooks/home/useHomeSheet';

type Props = Pick<ViewProps, 'style' | 'onLayout' | 'children'> & {
  sizing: ReturnType<typeof useHomeSheet>['sheetSizing'];
  enabled: boolean;
};

/** Only the grip claims vertical drags. The scroll area and map keep their own gestures. */
export function HomeSheetFrame({ sizing, enabled, style, onLayout, children }: Props) {
  const { stops, level, dragging, beginResize, finishResize } = sizing;
  const height = useSharedValue(stops[level]);
  const generation = useRef(0);
  const token = useMemo(() => ++generation.current, [enabled, stops, level, beginResize]);
  const activeToken = useSharedValue(0);
  useLayoutEffect(() => {
    activeToken.value = enabled ? token : 0;
    height.value = stops[level];
    return () => {
      activeToken.value = 0;
      cancelAnimation(height);
    };
  }, [activeToken, enabled, height, level, stops, token]);
  const animated = useAnimatedStyle(() => ({ height: height.value }));

  const gesture = useMemo(() => {
    const settle = (target: SheetLevel) => {
      'worklet';
      height.value = withTiming(stops[target], { duration: 160 }, finished => {
        if (finished && activeToken.value === token) runOnJS(finishResize)(target);
      });
    };
    const pan = Gesture.Pan().enabled(enabled).maxPointers(1)
      .activeOffsetY([-6, 6]).failOffsetX([-18, 18])
      .onStart(event => {
        if (activeToken.value !== token) return;
        cancelAnimation(height);
        runOnJS(beginResize)(event.translationY > 0);
      })
      .onUpdate(event => {
        if (activeToken.value !== token || !Number.isFinite(event.translationY)) return;
        height.value = Math.min(stops[2], Math.max(stops[0], stops[level] - event.translationY));
      })
      .onEnd((event, success) => {
        if (activeToken.value !== token) return;
        settle(success ? sheetLevelAfterDrag(level, stops, event.translationY, event.velocityY) : level);
      });
    const tap = Gesture.Tap().enabled(enabled).maxDistance(8).onEnd((_event, success) => {
      if (!success || activeToken.value !== token) return;
      const next = nextSheetLevel(level, stops);
      runOnJS(beginResize)(next < level);
      settle(next);
    });
    return Gesture.Exclusive(pan, tap);
  }, [activeToken, beginResize, enabled, finishResize, height, level, stops, token]);

  const maximum = stops[2] > stops[1] ? 2 : 1;
  return <Animated.View style={[style, animated]} onLayout={dragging ? undefined : onLayout}>
    <GestureDetector gesture={gesture}>
      <View collapsable={false} accessible accessibilityRole="adjustable" accessibilityLabel="Hauteur du panneau"
        accessibilityHint="Glissez vers le haut ou le bas, ou touchez pour changer la hauteur."
        accessibilityState={{ disabled: !enabled, expanded: level > 0 }}
        accessibilityValue={{ min: 0, now: level, max: maximum, text: ['Réduit', 'Standard', 'Agrandi'][level] }}
        accessibilityActions={[{ name: 'increment', label: 'Agrandir' }, { name: 'decrement', label: 'Réduire' },
          { name: 'activate', label: 'Changer la hauteur' }]}
        onAccessibilityAction={({ nativeEvent: { actionName } }) => {
          if (!enabled) return;
          if (actionName === 'activate') finishResize(nextSheetLevel(level, stops));
          if (actionName === 'increment' && level < maximum) finishResize(level === 0 ? 1 : 2);
          if (actionName === 'decrement' && level > 0) finishResize(level === 2 ? 1 : 0);
        }}
        style={[styles.sheetHandleButton, level === 0 && styles.collapsedHandleButton]}>
        <View style={styles.sheetHandle} />
      </View>
    </GestureDetector>
    {children}
  </Animated.View>;
}
