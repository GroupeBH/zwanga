import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { useGeocodeMutation, useReverseGeocodeMutation, type LandmarkPlace } from '@/store/api/googleMapsApi';
import { getGoogleMapsPlaceDetails, searchGoogleMapsPlaces, type GoogleMapsSearchSuggestion } from '@/utils/googleMapsPlaces';
import { findClosestPointOnRoute } from '@/utils/routes/routeGeometry';
import { BoundedCache } from '@/utils/boundedCache';
import { useNavigationRequestGuard } from '@/hooks/navigation/useNavigationRequestGuard';
import { getPickerCoordinate, initialPickerSelection, pickerRoute, pointSelection, readableSelection, sameMapCenter, samePickerPoint, suggestPickup, type MapLocationSelection, type PickerCoordinate } from '@/features/location-picker/locationPickerModel';
import { readableLocation, UNKNOWN_LOCATION_ADDRESS, type ReadableLocation } from '@/utils/readableLocation';
import { requestCurrentLocation } from '@/services/currentLocationRequest';
import { checkForegroundLocationAccess } from '@/services/foregroundLocationAccess';
import { locationAccessMessage } from '@/features/location-picker/locationAccessMessage';
import { useLocationRecovery } from './useLocationRecovery';

type AddressLabel = ReadableLocation & Pick<MapLocationSelection, 'addressComponents'>;
const addresses = new BoundedCache<AddressLabel>(40);
const ADDRESS_WAIT_MS = 8000;
const ignoreMutationState = () => ({});

/** Mounted for one modal session. Only validated selections escape to the parent form. */
export function useLocationPicker({ initialLocation, initialSearchQuery = '', routeCoordinates, pickupLimitMeters, routeStatus, autoLocateOnOpen = false, active = true, onSelect, onClose }: {
  initialLocation?: MapLocationSelection | null; initialSearchQuery?: string;
  routeCoordinates?: PickerCoordinate[]; pickupLimitMeters?: number;
  routeStatus?: 'loading' | 'ready' | 'unavailable'; autoLocateOnOpen?: boolean; active?: boolean;
  onSelect: (selection: MapLocationSelection) => void | boolean; onClose: () => void;
}) {
  const pickup = pickupLimitMeters !== undefined;
  const route = useMemo(() => pickerRoute(routeCoordinates, pickup), [routeCoordinates, pickup]);
  const suggestion = useMemo(() => pickup && routeStatus === 'ready' ? suggestPickup(initialLocation, route) : null,
    [initialLocation, pickup, route, routeStatus]);
  const normalize = useCallback((point: PickerCoordinate) => {
    const valid = getPickerCoordinate(point.latitude, point.longitude);
    if (!valid) return null;
    return pickupLimitMeters === undefined && route.length > 1 ? findClosestPointOnRoute(valid, route)?.closestPoint ?? valid : valid;
  }, [route, pickupLimitMeters]);
  const [selection, setSelection] = useState(() => suggestion ?? initialPickerSelection(initialLocation, normalize));
  const [suggestedPickup, setSuggestedPickup] = useState(!!suggestion);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const [target, setCameraTarget] = useState<PickerCoordinate>(selection);
  const [query, setQuery] = useState(initialSearchQuery);
  const [searchOpen, setSearchOpen] = useState(Boolean(initialSearchQuery));
  const [suggestions, setSuggestions] = useState<GoogleMapsSearchSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [panning, setPanning] = useState(false);
  const [pendingAddress, setPendingAddress] = useState<MapLocationSelection | null>(suggestion);
  const pendingAddressRef = useRef(pendingAddress);
  const [addressUnavailable, setAddressUnavailable] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  // A failed search must not turn the old camera centre into a valid destination.
  const [needsMapPoint, setNeedsMapPoint] = useState(false);
  const activeRef = useRef(true);
  const committedRef = useRef(false);
  const panningRef = useRef(false);
  const touchedRef = useRef(!!suggestion || (pickup && !!initialSearchQuery));
  // MapView captures initialRegion before the layout effect applies a late suggestion.
  const cameraTarget = suggestion && !touchedRef.current ? suggestion : target;
  const searchAbortRef = useRef<AbortController | null>(null);
  const locateAgain = useRef<() => void>(() => {});
  const recovery = useLocationRecovery(() => locateAgain.current(), active);
  const { clear: clearRecovery, setIssue } = recovery;
  const { begin, cancel } = useNavigationRequestGuard(true, 'picker-selection');
  const [geocode] = useGeocodeMutation({ selectFromResult: ignoreMutationState });
  const [reverseGeocode] = useReverseGeocodeMutation({ selectFromResult: ignoreMutationState });

  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);

  // Reopen on the last choice after suspension.
  useEffect(() => {
    if (active) return;
    setCameraTarget({ ...selectionRef.current });
    panningRef.current = false; setPanning(false);
  }, [active]);

  const closeSearch = useCallback(() => { setSearchOpen(false); Keyboard.dismiss(); }, []);
  const chooseOnMap = useCallback(() => {
    if (!active || !activeRef.current || committedRef.current) return;
    touchedRef.current = true;
    cancel();
    searchAbortRef.current?.abort();
    clearRecovery();
    setLocating(false);
    setResolving(false);
    setNotice(null);
    setNeedsMapPoint(true);
    closeSearch();
  }, [active, cancel, clearRecovery, closeSearch]);
  const choose = useCallback((value: MapLocationSelection, lookupAddress = false, moveCamera = true) => {
    if (!activeRef.current) return;
    const point = normalize(value);
    if (!point) { setNotice('Choisissez un lieu situé en République démocratique du Congo.'); return; }
    clearRecovery();
    searchAbortRef.current?.abort();
    cancel();
    touchedRef.current = true;
    const changedBySnap = !samePickerPoint(point, getPickerCoordinate(value.latitude, value.longitude)!);
    const next = changedBySnap ? pointSelection(point) : readableSelection({ ...value, ...point });
    setSuggestedPickup(false);
    // Lock synchronously, even if a press arrives before the next render or debounce.
    pendingAddressRef.current = lookupAddress || changedBySnap ? next : null;
    setPendingAddress(pendingAddressRef.current);
    setAddressUnavailable(false);
    selectionRef.current = next;
    setSelection(next);
    setNeedsMapPoint(false);
    if (lookupAddress) setQuery('');
    setNotice(null);
    setLocating(false);
    setResolving(false);
    setPanning(false);
    panningRef.current = false;
    if (moveCamera || changedBySnap || pickup) setCameraTarget(point);
    closeSearch();
    return next;
  }, [cancel, clearRecovery, closeSearch, normalize, pickup]);

  // A delayed road response or a retry may only seed an untouched picker.
  useLayoutEffect(() => {
    if (suggestion && !touchedRef.current && choose(suggestion, true)) setSuggestedPickup(true);
  }, [choose, suggestion]);

  // Search depends on what was typed, never on map movement or a returned address.
  useEffect(() => {
    const text = query.trim();
    let current = true;
    setSuggestions([]);
    setSearchNotice(null);
    if (!searchOpen || text.length < 3) { setSearching(false); return; }
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearching(true);
    const timer = setTimeout(() => {
      const promise = searchGoogleMapsPlaces(text, selectionRef.current, 5, controller.signal);
      void promise.then(results => {
        if (!current || controller.signal.aborted) return;
        setSuggestions(results);
        if (!results.length) {
          setSearchNotice('Lieu introuvable');
          setNeedsMapPoint(true);
        }
      }).catch(() => {
        if (current && !controller.signal.aborted) {
          setSearchNotice('Recherche indisponible');
          setNeedsMapPoint(true);
        }
      }).finally(() => { if (current) setSearching(false); });
    }, 550);
    return () => {
      current = false; clearTimeout(timer); controller.abort();
      if (searchAbortRef.current === controller) searchAbortRef.current = null;
    };
  }, [query, searchOpen]);

  useEffect(() => {
    if (!pendingAddress || panning) return;
    let current = true;
    let request: ReturnType<typeof reverseGeocode> | undefined;
    const { latitude, longitude } = pendingAddress;
    const key = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
    const finish = (label?: AddressLabel) => {
      if (!current || !activeRef.current || panningRef.current || pendingAddressRef.current !== pendingAddress) return;
      if (label && label.address !== UNKNOWN_LOCATION_ADDRESS) {
        const next = { ...pendingAddress, ...label };
        selectionRef.current = next;
        setSelection(next);
      } else {
        setAddressUnavailable(true);
      }
      pendingAddressRef.current = null;
      setPendingAddress(null);
    };
    const cached = addresses.get(key);
    if (cached) { finish(cached); return; }
    const deadline = setTimeout(() => {
      finish();
      request?.abort();
      request = undefined;
    }, ADDRESS_WAIT_MS);
    const timer = setTimeout(() => {
      request = reverseGeocode({ lat: latitude, lng: longitude, language: 'fr', region: 'cd' });
      void request.unwrap().then(response => {
        if (!current || pendingAddressRef.current !== pendingAddress) return;
        const label = { ...readableLocation(response), ...(response.addressComponents ? { addressComponents: response.addressComponents } : {}) };
        if (label.address !== UNKNOWN_LOCATION_ADDRESS) addresses.set(key, label, 300_000);
        finish(label);
      }).catch(() => finish()).finally(() => { clearTimeout(deadline); request = undefined; });
    }, 400);
    return () => { current = false; clearTimeout(timer); clearTimeout(deadline); request?.abort(); };
  }, [pendingAddress, panning, reverseGeocode]);


  const close = useCallback(() => {
    activeRef.current = false;
    clearRecovery();
    searchAbortRef.current?.abort();
    cancel();
    closeSearch();
    onClose();
  }, [cancel, clearRecovery, closeSearch, onClose]);

  const commit = useCallback((selected: MapLocationSelection) => {
    if (!active || !activeRef.current || committedRef.current || panningRef.current || pendingAddressRef.current) return;
    if (routeStatus && routeStatus !== 'ready') return;
    if (pickupLimitMeters !== undefined) {
      const nearest = findClosestPointOnRoute(selected, route);
      if (!nearest) { setNotice('Itinéraire indisponible. Réessayez.'); return; }
      if (nearest.distance * 1000 > pickupLimitMeters) {
        setNotice('Départ à ' + pickupLimitMeters + ' m maximum du trajet.');
        return;
      }
    }
    committedRef.current = true;
    try {
      if (onSelect(selected) === false) { committedRef.current = false; return; }
      close();
    } catch {
      committedRef.current = false;
      setNotice('Impossible de valider ce lieu. Réessayez.');
    }
  }, [active, close, onSelect, pickupLimitMeters, route, routeStatus]);

  // Async lookups must use the latest route, active state and parent callback.
  const currentChoice = useRef({ choose, commit });
  currentChoice.current = { choose, commit };
  const selectSuggestion = useCallback((value: MapLocationSelection) => {
    if (!activeRef.current || committedRef.current) return;
    const selected = currentChoice.current.choose(value);
    if (!selected) return;
    if (selected.latitude !== value.latitude || selected.longitude !== value.longitude) {
      setNotice('Point ajusté au trajet. Vérifiez sa position.');
      return;
    }
    currentChoice.current.commit(selected);
  }, []);

  const resolvePlace = useCallback(async (source: GoogleMapsSearchSuggestion | string) => {
    if (!active || !activeRef.current || committedRef.current) return;
    touchedRef.current = true;
    const token = begin(typeof source === 'string' ? source : source.id);
    if (!token) return;
    const controller = new AbortController();
    let geocodeRequest: ReturnType<typeof geocode> | undefined;
    token.attach({ abort: () => { controller.abort(); geocodeRequest?.abort(); } });
    closeSearch();
    setResolving(true);
    setLocating(false);
    setNotice(null);
    try {
      const text = typeof source === 'string' ? source : source.name;
      let suggestion = typeof source === 'string' ? undefined : source;
      if (!suggestion) {
        // Acquiring another lease before search closes preserves a pending identical read.
        const results = await searchGoogleMapsPlaces(text, selectionRef.current, 5, controller.signal);
        if (!token.isCurrent()) return;
        suggestion = results[0];
      }
      let point = suggestion?.coordinates?.latitude != null && suggestion.coordinates.longitude != null
        ? getPickerCoordinate(suggestion.coordinates.latitude, suggestion.coordinates.longitude) : null;
      let name = suggestion?.name || text;
      let address = suggestion?.fullAddress || name;
      let placeTypes = suggestion?.placeType;
      let addressComponents: MapLocationSelection['addressComponents'];
      // A result already containing coordinates is usable immediately, even offline.
      if (!point && suggestion) {
        const detail = await getGoogleMapsPlaceDetails(suggestion.id, controller.signal);
        if (!token.isCurrent()) return;
        if (detail?.coordinates?.latitude != null && detail.coordinates.longitude != null) {
          point = getPickerCoordinate(detail.coordinates.latitude, detail.coordinates.longitude);
          name = detail.name || name;
          address = detail.fullAddress || address;
          placeTypes = detail.placeType;
        }
      }
      // A free-text fallback can point at another place of the same name.
      // A tapped prediction must resolve to its own coordinates.
      if (!point && typeof source === 'string') {
        const request = geocode({ address: text, region: 'cd' });
        geocodeRequest = request;
        const result = await request.unwrap();
        if (!token.isCurrent()) return;
        point = getPickerCoordinate(result.lat, result.lng);
        const label = readableLocation({ ...result, name });
        addressComponents = result.addressComponents;
        name = label.title;
        address = label.address;
      }
      if (!token.isCurrent()) return;
      if (point) (typeof source === 'string' ? currentChoice.current.choose : selectSuggestion)({ ...point, title: name, address,
        ...(placeTypes ? { placeTypes } : {}), ...(addressComponents ? { addressComponents } : {}) });
      else {
        setSearchOpen(true);
        setNeedsMapPoint(true);
        setNotice('Lieu introuvable');
      }
    } catch {
      if (token.isCurrent()) {
        setSearchOpen(true);
        setNeedsMapPoint(true);
        setNotice('Lieu indisponible');
      }
    } finally {
      if (token.isCurrent()) setResolving(false);
      token.finish();
    }
  }, [active, begin, closeSearch, geocode, selectSuggestion]);

  const locate = useCallback(async () => {
    if (!activeRef.current || !active) return;
    touchedRef.current = true;
    const token = begin('gps');
    if (!token) return;
    setLocating(true);
    setResolving(false);
    setNotice(null);
    const controller = new AbortController();
    token.attach({ abort: () => controller.abort() });
    try {
      // Bound native reads, not the user's time in a permission dialog. GPS
      // itself already has a bounded, cancellable watch in requestCurrentLocation.
      const issue = await checkForegroundLocationAccess(controller.signal, token.isCurrent, true);
      if (!token.isCurrent()) return;
      setIssue(issue);
      if (issue) {
        setNotice(locationAccessMessage(issue));
        return;
      }
      const position = await requestCurrentLocation(true, controller.signal, {
        maxAge: 60_000, requiredAccuracy: 100, fallback: false,
      });
      if (!token.isCurrent()) return;
      if (!position) { setNotice('Position indisponible. Réessayez ou choisissez un point sur la carte.'); return; }
      const point = getPickerCoordinate(position.coords.latitude, position.coords.longitude);
      if (!point) { setNotice('Votre position est hors de la zone disponible. Choisissez un lieu en RDC.'); return; }
      choose(pointSelection(point, 'Ma position'), true);
    } catch {
      if (token.isCurrent()) setNotice('Position indisponible. Vérifiez le GPS ou choisissez sur la carte.');
    } finally {
      if (token.isCurrent()) setLocating(false);
      token.finish();
    }
  }, [active, begin, choose, setIssue]);
  locateAgain.current = () => { void locate(); };

  const initialAutoLocate = useRef(autoLocateOnOpen && !initialLocation);
  useEffect(() => {
    if (!initialAutoLocate.current) return;
    const timer = setTimeout(() => {
      if (!touchedRef.current) void locate();
      initialAutoLocate.current = false;
    }, 350);
    return () => clearTimeout(timer);
  }, [locate]);

  useEffect(() => {
    if (needsMapPoint) return;
    const point = normalize(selectionRef.current);
    if (point && !samePickerPoint(point, selectionRef.current)) choose(selectionRef.current);
  }, [choose, needsMapPoint, normalize]);

  const startPanning = useCallback(() => {
    if (panningRef.current) return;
    searchAbortRef.current?.abort();
    setNotice(null);
    clearRecovery();
    touchedRef.current = true;
    cancel();
    setLocating(false);
    setResolving(false);
    panningRef.current = true;
    setPanning(true);
    closeSearch();
  }, [cancel, clearRecovery, closeSearch]);
  const settleMap = useCallback((point: PickerCoordinate) => {
    panningRef.current = false;
    setPanning(false);
    const valid = normalize(point);
    if (!valid) { setCameraTarget({ ...selectionRef.current }); return; }
    if (!sameMapCenter(valid, selectionRef.current)) choose(pointSelection(valid), true, !sameMapCenter(valid, point));
  }, [choose, normalize]);
  const confirm = useCallback(() => {
    if (resolving || locating || searchOpen || needsMapPoint) return;
    const point = normalize(selectionRef.current);
    if (point) commit({ ...selectionRef.current, ...point });
  }, [commit, locating, needsMapPoint, normalize, resolving, searchOpen]);

  return {
    selection, suggestedPickup, cameraTarget, route, query, searchOpen, suggestions, searching, searchNotice, needsMapPoint, chooseOnMap,
    resolving, locating, panning, addressLoading: Boolean(pendingAddress) && !panning, addressUnavailable, notice, recovery,
    setQuery: (text: string) => { setNotice(null); setSearchNotice(null); clearRecovery(); touchedRef.current = true; cancel(); setLocating(false); setResolving(false); setQuery(text); setSearchOpen(true); },
    openSearch: () => { clearRecovery(); touchedRef.current = true; cancel(); setLocating(false); setResolving(false); setSearchOpen(true); }, closeSearch, choose, locate, resolvePlace,
    selectLandmark: (landmark: LandmarkPlace) => resolvePlace(landmark.query || landmark.name),
    startPanning, settleMap, selectSuggestion, confirm, close,
  };
}
