import type { MapCoordinate } from '@/features/home/homeTypes';
import { useUserLocation } from '@/hooks/useUserLocation';
import {
  normalizeTripMapCoordinate
} from '@/utils/tripCoordinates';
import { useMemo } from 'react';
import { useAppSelector } from '@/store/hooks';
import { driverDispatchApi } from '@/store/api/driverDispatchApi';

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
const selectDispatch = driverDispatchApi.endpoints.driverDispatchStatus.select();

export function useHomeLocation({ isFocused, isDriver, ongoingPassengerBooking, ongoingDriverTrip }: Props) {
  // Read only the choice from the coordinator's cache. No second query or map render per GPS fix.
  const discovery = useAppSelector(state => {
    const data = selectDispatch(state).data;
    return data?.enabled === true && data.driverOnline !== false;
  });
  const { getCurrentLocation, lastKnownLocation } = useUserLocation({
    autoRequest: isFocused,
    promptOnMount: false,
    continuous: Boolean((isDriver && discovery) || ongoingDriverTrip || ongoingPassengerBooking),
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
