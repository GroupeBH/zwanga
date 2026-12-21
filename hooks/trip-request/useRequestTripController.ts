import { useRequestRouteEffects } from './useRequestRouteEffects';
import { useRequestQuickPlaces } from './useRequestQuickPlaces';
import { useRequestBudgetSummary } from './useRequestBudgetSummary';
import { useRequestRoutePrefill } from './useRequestRoutePrefill';
import { type AddressInputMode } from '@/components/AddressEntryModeSelector';
import { type AddressSectionStep } from '@/components/AddressSectionSlider';
import { clampRequestPrice, LatLng, PickerTarget, RequestFormStep } from '@/features/trip-request/requestFormModel';
import { useUserLocation } from '@/hooks/useUserLocation';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useGeocodeMutation } from '@/store/api/googleMapsApi';
import { useGetFavoriteLocationsQuery } from '@/store/api/userApi';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { startTransition, useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRequestDraft } from './useRequestDraft';
import { useRequestSchedule } from './useRequestSchedule';
import { useRequestSubmission } from './useRequestSubmission';
import { useDirectDriverPrefill } from './useDirectDriverPrefill';

export function useRequestTripController() {
  const isScreenActive = useScreenIsActive();
  const draft = useRequestDraft();

  const schedule = useRequestSchedule({ isScreenActive, timePreset: draft.timePreset, departureDateMin: draft.departureDateMin,
    flexibilityMinutes: draft.flexibilityMinutes, hasChosenDepartureTime: draft.hasChosenDepartureTime,
    setHasChosenDepartureTime: draft.setHasChosenDepartureTime, setTimePreset: draft.setTimePreset,
    setDepartureDateMin: draft.setDepartureDateMin, setFlexibilityMinutes: draft.setFlexibilityMinutes });

  const router = useRouter();

  const requestParams = useLocalSearchParams<{
    destinationRecoveryId?: string;
    entry?: string;
    chooseSchedule?: string;
    arrival?: string;
    arrivalAddress?: string;
    arrivalLat?: string;
    arrivalLng?: string;
    departure?: string;
    departureAddress?: string;
    departureLat?: string;
    departureLng?: string;
    minSeats?: string;
    seats?: string;
    targetDriverId?: string;
    targetVehicleType?: string;
    departureReference?: string;
    arrivalReference?: string;
  }>();
  const recoveryPrefilled = useRef('');
  const { setTimePreset, setHasChosenDepartureTime, setTargetDriver } = draft;
  useEffect(() => {
    if (!requestParams.destinationRecoveryId || recoveryPrefilled.current === requestParams.destinationRecoveryId) return;
    recoveryPrefilled.current = requestParams.destinationRecoveryId;
    setTimePreset('now'); setHasChosenDepartureTime(true); setTargetDriver(null);
  }, [requestParams.destinationRecoveryId, setTimePreset, setHasChosenDepartureTime, setTargetDriver]);
  const directDriverPrefill = useDirectDriverPrefill(requestParams.targetDriverId, requestParams.targetVehicleType, isScreenActive, draft);

  const insets = useSafeAreaInsets();

  const { getCurrentLocation, lastKnownLocation } = useUserLocation({
    autoRequest: false,
    trackingProfile: 'nearby',
  });

  const departureAutoFillStartedRef = useRef(false);

  const departureTouchedRef = useRef(false);

  const screenMountedRef = useRef(true);

  const quickPlaceRequestSeqRef = useRef<Record<PickerTarget, number>>({
    departure: 0,
    arrival: 0,
  });

  const { data: favoriteLocations = [] } = useGetFavoriteLocationsQuery();

  const [geocodeManualAddress] = useGeocodeMutation();

  const [addressInputMode, setAddressInputMode] = useState<AddressInputMode>('map');

  const [addressSectionStep, setAddressSectionStep] = useState<AddressSectionStep>('method');

  const [activePicker, setActivePicker] = useState<PickerTarget | null>(null);

  const [showAdvanced, setShowAdvanced] = useState(false);

  const [showQuickLandmarks, setShowQuickLandmarks] = useState(true);

  const [quickPlaceResolvingKey, setQuickPlaceResolvingKey] = useState<string | null>(null);

  const [requestFormStep, setRequestFormStep] = useState<RequestFormStep>('route');

  const [routeCoordinates, setRouteCoordinates] = useState<LatLng[]>([]);

  const [isRouteLoading, setIsRouteLoading] = useState(false);

  const [hasAppliedRoutePrefill, setHasAppliedRoutePrefill] = useState(false);

  const { favoriteSuggestions, routePreviewRegion } = useRequestRoutePrefill({
    screenMountedRef,
    departureLocation: draft.departureLocation,
    arrivalLocation: draft.arrivalLocation,
    routeCoordinates,
    favoriteLocations,
    hasAppliedRoutePrefill,
    requestParams,
    setNumberOfSeats: draft.setNumberOfSeats,
    setHasAppliedRoutePrefill,
    setAddressInputMode,
    setRequestFormStep,
    departureTouchedRef,
    setDepartureLocation: draft.setDepartureLocation,
    setDepartureManualAddress: draft.setDepartureManualAddress,
    setArrivalLocation: draft.setArrivalLocation,
    setArrivalManualAddress: draft.setArrivalManualAddress,
    setDepartureReference: draft.setDepartureReference,
    setArrivalReference: draft.setArrivalReference,
    setAddressSectionStep,
    departureAutoFillStartedRef,
    departureManualAddress: draft.departureManualAddress,
    lastKnownLocation,
    getCurrentLocation,
  });

  const { vehicleOptions, recommendedPricePerSeat, hasDepartureAddress, hasArrivalAddress, departureAddress, arrivalAddress, canSubmitRequestDetails, budgetValue, selectedVehicleOptionUnavailable, budgetHintLabel, budgetLabel, isPriceLoading, isVehicleOptionsError, requestSeatsLabel, routeDistanceLabel, retryVehicleOptions, totalBudgetLabel } = useRequestBudgetSummary({
    departureLocation: draft.departureLocation,
    departureManualAddress: draft.departureManualAddress,
    arrivalLocation: draft.arrivalLocation,
    arrivalManualAddress: draft.arrivalManualAddress,
    departureReference: draft.departureReference,
    arrivalReference: draft.arrivalReference,
    numberOfSeats: draft.numberOfSeats,
    hasSpecifiedNumberOfSeats: draft.hasSpecifiedNumberOfSeats,
    selectedVehicleType: draft.selectedVehicleType,
    selectedVehicleTypes: draft.selectedVehicleTypes,
    maxPricePerSeat: draft.maxPricePerSeat,
    hasEditedBudget: draft.hasEditedBudget,
  });

  const { setDepartureManualGeocodeStatus, setArrivalManualGeocodeStatus, arrivalManualGeocodeStatus, departureManualGeocodeStatus } = useRequestRouteEffects({
    addressInputMode,
    departureManualAddress: draft.departureManualAddress,
    departureLocation: draft.departureLocation,
    setDepartureLocation: draft.setDepartureLocation,
    arrivalManualAddress: draft.arrivalManualAddress,
    arrivalLocation: draft.arrivalLocation,
    setArrivalLocation: draft.setArrivalLocation,
    setRouteCoordinates,
    setIsRouteLoading,
    vehicleOptions,
    setSelectedVehicleType: draft.setSelectedVehicleType,
    hasEditedBudget: draft.hasEditedBudget,
    setMaxPricePerSeat: draft.setMaxPricePerSeat,
    recommendedPricePerSeat,
  });

  const primaryLabel =
    requestFormStep === 'route'
      ? !hasDepartureAddress
        ? 'Définir le départ'
        : !hasArrivalAddress
          ? 'Indiquer la destination'
          : 'Continuer'
      : !draft.hasChosenDepartureTime ? 'Choisir l’heure de départ'
        : draft.targetDriver ? 'Envoyer à ce conducteur' : 'Commander le trajet';

  const updateBudget = (value: number) => {
    draft.setHasEditedBudget(true);
    draft.setMaxPricePerSeat(String(clampRequestPrice(value)));
  };

  const openPickerFor = (target: PickerTarget) => {
    if (target === 'departure') {
      departureTouchedRef.current = true;
    }
    setAddressInputMode('map');
    setAddressSectionStep(target);
    setActivePicker(target);
  };

  const swapRoutePoints = () => {
    departureTouchedRef.current = true;
    const tempLoc = draft.departureLocation;
    const tempManual = draft.departureManualAddress;
    const tempRef = draft.departureReference;
    draft.setDepartureLocation(draft.arrivalLocation);
    draft.setDepartureManualAddress(draft.arrivalManualAddress);
    draft.setDepartureReference(draft.arrivalReference);
    draft.setArrivalLocation(tempLoc);
    draft.setArrivalManualAddress(tempManual);
    draft.setArrivalReference(tempRef);
  };

  const { applyQuickPlaceToNextSlot, applySelectionToNextSlot } = useRequestQuickPlaces({
    addressSectionStep,
    hasDepartureAddress,
    setAddressInputMode,
    departureTouchedRef,
    setDepartureLocation: draft.setDepartureLocation,
    setDepartureManualAddress: draft.setDepartureManualAddress,
    setAddressSectionStep,
    setArrivalLocation: draft.setArrivalLocation,
    setArrivalManualAddress: draft.setArrivalManualAddress,
    quickPlaceRequestSeqRef,
    setQuickPlaceResolvingKey,
    setDepartureManualGeocodeStatus,
    setArrivalManualGeocodeStatus,
    geocodeManualAddress,
    screenMountedRef,
  });

  const {
    traveller, createdRequestId,
    submissionRecoveryMessage,
    submissionError,
    isCreating,
    handleCreateRequest,
    isRequestSuccessVisible,
    isResolvingSentRequest,
    requestSuccessDetailLabel,
    requestSuccessText,
    goToRequestSuccessDetail,
    goHomeAfterRequestSuccess
  } = useRequestSubmission({
    destinationRecoveryId: requestParams.destinationRecoveryId,
    getCurrentLocation,
    targetDriver: draft.targetDriver,
    setTargetDriver: draft.setTargetDriver,
    arrivalLocation: draft.arrivalLocation,
    departureLocation: draft.departureLocation,
    timePreset: draft.timePreset,
    hasChosenDepartureTime: draft.hasChosenDepartureTime,
    setDepartureDateMin: draft.setDepartureDateMin,
    setFlexibilityMinutes: draft.setFlexibilityMinutes,
    description: draft.description,
    departureReference: draft.departureReference,
    arrivalReference: draft.arrivalReference,
    hasSpecifiedNumberOfSeats: draft.hasSpecifiedNumberOfSeats,
    numberOfSeats: draft.numberOfSeats,
    selectedVehicleType: draft.selectedVehicleType,
    selectedVehicleTypes: draft.selectedVehicleTypes,
    requestPaymentMode: draft.requestPaymentMode,
    departureAddress,
    arrivalAddress,
    hasDepartureAddress,
    hasArrivalAddress,
    canSubmitRequestDetails: canSubmitRequestDetails && !directDriverPrefill.blocked,
    budgetValue,
    selectedVehicleOptionUnavailable,
    getCurrentDepartureWindow: schedule.getCurrentDepartureWindow,
    setRequestFormStep,
    setAddressSectionStep
  });

  const handlePrimaryAction = async () => {
    if (!hasDepartureAddress) {
      setRequestFormStep('route');
      openPickerFor('departure');
      return;
    }
    if (!hasArrivalAddress) {
      setRequestFormStep('route');
      openPickerFor('arrival');
      return;
    }
    if (requestFormStep === 'route') {
      startTransition(() => {
        setRequestFormStep('details');
      });
      return;
    }
    if (!draft.hasChosenDepartureTime) { schedule.openCustomPicker('time'); return; }
    if (directDriverPrefill.blocked) return;
    await handleCreateRequest();
  };

  const primaryButtonDisabled =
    isCreating ||
    (requestFormStep === 'details' && (!canSubmitRequestDetails || directDriverPrefill.blocked));

  const primaryIconName: keyof typeof Ionicons.glyphMap =
    !hasDepartureAddress || !hasArrivalAddress || requestFormStep === 'route'
      ? 'arrow-forward'
      : 'send';

  return {
    traveller, isDestinationRecovery: Boolean(requestParams.destinationRecoveryId),
    getCurrentLocation,
    isHomeEntry: requestParams.entry === 'home',
    isScreenActive,
    hasAppliedRoutePrefill,
    directDriverPrefill,
    requireDepartureChoice: requestParams.chooseSchedule === '1',
    targetDriver: draft.targetDriver,
    setTargetDriver: draft.setTargetDriver,
    activePicker,
    addressInputMode,
    addressSectionStep,
    applyPreset: schedule.applyPreset,
    getCurrentDepartureWindow: schedule.getCurrentDepartureWindow,
    applyQuickPlaceToNextSlot,
    applySelectionToNextSlot,
    arrivalAddress,
    arrivalLocation: draft.arrivalLocation,
    arrivalManualAddress: draft.arrivalManualAddress,
    arrivalManualGeocodeStatus,
    arrivalReference: draft.arrivalReference,
    budgetHintLabel,
    budgetLabel,
    budgetValue,
    createdRequestId,
    canSubmitRequestDetails: canSubmitRequestDetails && !directDriverPrefill.blocked,
    departureAddress,
    departureDateMin: draft.departureDateMin,
    departureLocation: draft.departureLocation,
    departureManualAddress: draft.departureManualAddress,
    departureManualGeocodeStatus,
    departureReference: draft.departureReference,
    departureTouchedRef,
    description: draft.description,
    favoriteSuggestions,
    flexibilityMinutes: draft.flexibilityMinutes,
    goHomeAfterRequestSuccess,
    goToRequestSuccessDetail,
    handleCreateRequest,
    handleIosPickerChange: schedule.handleIosPickerChange,
    confirmIosPicker: schedule.confirmIosPicker,
    closeDatePicker: schedule.closeDatePicker,
    handlePrimaryAction,
    hasArrivalAddress,
    hasDepartureAddress,
    hasChosenDepartureTime: draft.hasChosenDepartureTime,
    hasSpecifiedNumberOfSeats: draft.hasSpecifiedNumberOfSeats,
    insets,
    iosPickerMode: schedule.iosPickerMode,
    iosPickerValue: schedule.iosPickerValue,
    isCreating,
    isPriceLoading,
    isRequestSuccessVisible,
    isResolvingSentRequest,
    isRouteLoading,
    isVehicleOptionsError,
    numberOfSeats: draft.numberOfSeats,
    openCustomPicker: schedule.openCustomPicker,
    openPickerFor,
    primaryButtonDisabled,
    pickerError: schedule.pickerError,
    primaryIconName,
    primaryLabel,
    quickPlaceResolvingKey,
    requestFormStep,
    requestPaymentMode: draft.requestPaymentMode,
    requestSeatsLabel,
    requestSuccessDetailLabel,
    requestSuccessText,
    routeCoordinates,
    routeDistanceLabel,
    routePreviewRegion,
    router,
    selectedVehicleType: draft.selectedVehicleType,
    selectedVehicleTypes: draft.selectedVehicleTypes,
    setActivePicker,
    setAddressInputMode,
    setAddressSectionStep,
    setArrivalLocation: draft.setArrivalLocation,
    setArrivalManualAddress: draft.setArrivalManualAddress,
    setArrivalReference: draft.setArrivalReference,
    setDepartureLocation: draft.setDepartureLocation,
    setDepartureManualAddress: draft.setDepartureManualAddress,
    setDepartureReference: draft.setDepartureReference,
    setDescription: draft.setDescription,
    setFlexibilityMinutes: draft.setFlexibilityMinutes,
    setHasSpecifiedNumberOfSeats: draft.setHasSpecifiedNumberOfSeats,
    setHasChosenDepartureTime: draft.setHasChosenDepartureTime,
    setNumberOfSeats: draft.setNumberOfSeats,
    setRequestFormStep,
    setRequestPaymentMode: draft.setRequestPaymentMode,
    setSelectedVehicleType: draft.setSelectedVehicleType,
    setSelectedVehicleTypes: draft.setSelectedVehicleTypes,
    setShowAdvanced,
    setShowQuickLandmarks,
    retryVehicleOptions,
    showAdvanced,
    showQuickLandmarks,
    submissionError,
    submissionRecoveryMessage,
    swapRoutePoints,
    timePreset: draft.timePreset,
    timeSummary: schedule.timeSummary,
    totalBudgetLabel,
    updateBudget,
    vehicleOptions
  };
}
export type RequestTripController = ReturnType<typeof useRequestTripController>;
