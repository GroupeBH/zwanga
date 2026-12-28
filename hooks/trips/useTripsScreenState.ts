import { MainTab, SubTab, EditTripStep } from '../../features/trips/tripsModel';
import { type MapLocationSelection } from '@/components/LocationPickerModal';
import { useTutorialGuide } from '@/contexts/TutorialContext';
import { useTripsFeeds } from './useTripsFeeds';
import {
  useDeleteTripMutation,
  useGetMyRecurringTripsQuery,
  useUpdateTripMutation,
} from '@/store/api/tripApi';
import { useGetVehiclesQuery } from '@/store/api/vehicleApi';
import type { Trip } from '@/types';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTripEditReferences } from './useTripEditReferences';
import { useAppSelector } from '@/store/hooks';
import { selectIsDriverAccount } from '@/features/navigation/accountTabPolicy';



export function useTripsScreenState() {
  const editReferences = useTripEditReferences();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isDriver = useAppSelector(selectIsDriverAccount);
  const [selectedTab, setMainTab] = useState<MainTab>('published');
  const mainTab = isDriver ? selectedTab : 'bookings';
  const [subTab, setSubTab] = useState<SubTab>('upcoming');
  const [searchQuery, setSearchQuery] = useState('');
  const { publications } = useLocalSearchParams<{ publications?: string }>();
  useEffect(() => {
    if (!isDriver || !publications) return;
    setMainTab('published');
    setSubTab('upcoming');
    setSearchQuery('');
  }, [isDriver, publications]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const feeds = useTripsFeeds(mainTab, subTab, searchQuery);
  const { myTrips, myBookings, tripsLoading, tripsFetching, tripsError, refetchTrips,
    bookingsLoading, bookingsFetching, bookingsError, refetchBookings } = feeds;
  const { data: recurringTemplates = [] } = useGetMyRecurringTripsQuery(undefined, { skip: !isDriver });
  const { data: userVehicles = [], isLoading: vehiclesLoading } = useGetVehiclesQuery(undefined, { skip: !isDriver });
  const activeUserVehicles = useMemo(
    () => userVehicles.filter((vehicle) => vehicle.isActive !== false),
    [userVehicles],
  );
  const [updateTripMutation, { isLoading: isSavingTrip }] = useUpdateTripMutation();
  const [deleteTripMutation, { isLoading: isDeletingTrip }] = useDeleteTripMutation();
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Trip | null>(null);
  const [editStep, setEditStep] = useState<EditTripStep>(1);
  const [editSeats, setEditSeats] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editDateTime, setEditDateTime] = useState<Date | null>(null);
  const [iosPickerMode, setIosPickerMode] = useState<'date' | 'time' | null>(null);
  const [editRouteMode, setEditRouteMode] = useState<'map' | 'manual'>('map');
  const [editDepartureSelection, setEditDepartureSelection] = useState<MapLocationSelection | null>(null);
  const [editArrivalSelection, setEditArrivalSelection] = useState<MapLocationSelection | null>(null);
  const [editDepartureManualAddress, setEditDepartureManualAddress] = useState('');
  const [editArrivalManualAddress, setEditArrivalManualAddress] = useState('');
  const [editRoutePickerTarget, setEditRoutePickerTarget] = useState<'departure' | 'arrival' | null>(null);
  const [editVehicleId, setEditVehicleId] = useState<string | null>(null);
  const [editModalSuspended, setEditModalSuspended] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );
  const { shouldShow: shouldShowTripsGuide, complete: completeTripsGuide } =
    useTutorialGuide('trips_screen');
  const [tripsGuideVisible, setTripsGuideVisible] = useState(false);

  return {
    editReferences,
    feeds,
    shouldShowTripsGuide,
    setTripsGuideVisible,
    completeTripsGuide,
    myTrips,
    recurringTemplates,
    setIsRefreshing,
    refetchTrips,
    refetchBookings,
    myBookings,
    subTab,
    searchQuery,
    mainTab,
    tripsLoading,
    bookingsLoading,
    tripsError,
    bookingsError,
    tripsFetching,
    bookingsFetching,
    editDateTime,
    setEditDateTime,
    setIosPickerMode,
    iosPickerMode,
    setFeedback,
    setEditingTrip,
    setEditSeats,
    setEditPrice,
    setEditDepartureSelection,
    setEditArrivalSelection,
    setEditDepartureManualAddress,
    setEditArrivalManualAddress,
    setEditRouteMode,
    setEditRoutePickerTarget,
    setEditVehicleId,
    setEditStep,
    setEditModalSuspended,
    editArrivalSelection,
    editDepartureSelection,
    editArrivalManualAddress,
    editDepartureManualAddress,
    editRouteMode,
    setDeleteTarget,
    insets,
    editingTrip,
    editVehicleId,
    editSeats,
    editPrice,
    updateTripMutation,
    deleteTarget,
    deleteTripMutation,
    router,
    setMainTab,
    setSubTab,
    setSearchQuery,
    feedback,
    isRefreshing,
    editModalSuspended,
    editStep,
    vehiclesLoading,
    activeUserVehicles,
    isSavingTrip,
    editRoutePickerTarget,
    isDeletingTrip,
    tripsGuideVisible,
  };
}
