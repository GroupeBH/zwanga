import type { MapCoordinate } from '@/features/home/homeTypes';
import { useUserLocation } from '@/hooks/useUserLocation';
import {
  normalizeTripMapCoordinate
} from '@/utils/tripCoordinates';
import { useMemo } from 'react';

import type { useHomeContext } from '@/hooks/home/useHomeContext';
import type { useHomeDriverActivity } from '@/hooks/home/useHomeDriverActivity';
type Props =
  Pick<ReturnType<typeof useHomeContext>,
    'isFocused' | 'isDriver'
  >
  & Pick<ReturnType<typeof useHomeDriverActivity>,
    'ongoingDriverTrip'
    | 'ongoingPassengerBooking'
  >;
export function useHomeLocation({ isFocused, isDriver, ongoingPassengerBooking, ongoingDriverTrip }: Props) {
  const { getCurrentLocation, lastKnownLocation } = useUserLocation({
    autoRequest: isFocused,
    promptOnMount: false,
    continuous: Boolean(isDriver || ongoingDriverTrip || ongoingPassengerBooking),
    rideLocationKey: ongoingDriverTrip ? `driver:${ongoingDriverTrip.id}`
      : ongoingPassengerBooking ? `passenger:${ongoingPassengerBooking.id}` : null,
    trackingProfile:
      ongoingPassengerBooking || ongoingDriverTrip
        ? 'navigation'
        : 'nearby',
  });

  const liveUserCoordinate = useMemo<MapCoordinate | null>(() => {
    return normalizeTripMapCoordinate(
      lastKnownLocation?.coords?.latitude,
      lastKnownLocation?.coords?.longitude,
    );
  }, [lastKnownLocation?.coords?.latitude, lastKnownLocation?.coords?.longitude]);
  return { lastKnownLocation, liveUserCoordinate, getCurrentLocation };
}
