import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type MapView from 'react-native-maps';
import type { HomeLocationCalloutHandle, MapCoordinate } from '@/features/home/homeTypes';

type Point = { x: number; y: number };
export function useHomeLocationCallout(mapRef: RefObject<MapView | null>,
  handleRef: RefObject<HomeLocationCalloutHandle | null>, coordinate: MapCoordinate) {
  const [point, setPoint] = useState<Point | null>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { latitude, longitude } = coordinate;
  const hide = useCallback(() => {
    generation.current++;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPoint(null);
  }, []);

  useEffect(() => {
    let active = true;
    hide();
    const handle = {
      hideCallout: hide,
      showCallout: () => {
        if (!active || !mapRef.current || timer.current) return;
        const ticket = ++generation.current;
        // One projection on demand, never a per-frame GPS/map subscription.
        timer.current = setTimeout(() => { timer.current = null; generation.current++; }, 1500);
        void Promise.resolve().then(() => active && generation.current === ticket
          ? mapRef.current?.pointForCoordinate({ latitude, longitude }) : undefined)
          .then(value => {
            if (active && generation.current === ticket && value && Number.isFinite(value.x) && Number.isFinite(value.y)) {
              setPoint(value);
            }
          }).catch(() => {}).finally(() => {
            if (generation.current === ticket) {
              if (timer.current) clearTimeout(timer.current);
              timer.current = null;
            }
          });
      },
    };
    handleRef.current = handle;
    return () => {
      active = false;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (handleRef.current === handle) handleRef.current = null;
    };
  }, [handleRef, hide, latitude, longitude, mapRef]);
  return { point, hide };
}

export function locationCalloutPlacement(point: Point | null, viewport: { width: number; height: number },
  bubble: { width: number; height: number }) {
  if (!point || bubble.width <= 0 || bubble.height <= 0 ||
    point.x < 0 || point.y < 0 || point.x > viewport.width || point.y > viewport.height) return null;
  const left = Math.max(0, Math.min(point.x - bubble.width / 2, viewport.width - bubble.width));
  return { left, top: Math.max(0, point.y - bubble.height - 12),
    pointerOffset: point.x - left - bubble.width / 2 };
}
