import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAcceptDriverOfferMutation } from '@/store/api/tripRequestApi';
import { useDeclineCounterOfferMutation } from '@/store/api/counterOfferApi';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { acknowledgeRideAlerts, dismissRideResponseNotice, pendingRideResponseNotices } from '@/services/rideAlertSession';
import { getApiErrorMessage, isPassengerKycRequiredError } from '@/utils/errorHelpers';
import { useIdentityCheck } from '@/hooks/useIdentityCheck';
import { DriverIdentityNotice } from '@/features/identity/DriverIdentityNotice';
import type { DriverOffer, TripRequest } from '@/types';
import { NegotiationPriceInput } from './NegotiationPriceInput';
import { alternativesMessage, negotiationActions } from './priceNegotiation';
import { useGetPriceAlternativesQuery } from '@/store/api/priceNegotiationApi';
import { pendingPriceOffers } from './counterOfferPolicy';
import { negotiationStyles as negotiate } from '@/features/trip-request/negotiationStyles';
import { requestPriceLabel, requestTotalPrice } from '@/features/trip-request/requestPriceDisplay';

export function PassengerPriceOffers({ request, enabled, refresh }: { request: TripRequest; enabled: boolean; refresh: () => unknown }) {
  const identity = useIdentityCheck();
  return <>{pendingPriceOffers(request).map(offer => <PassengerPriceOffer key={`${offer.id}:${offer.negotiationStage}`}
    request={request} offer={offer} enabled={enabled} refresh={refresh} identity={identity} />)}</>;
}

// The global ride overlay lives outside IdentityProvider. Identity checks stay
// on the order screen, while both surfaces share the same guarded decisions.
type OfferProps = { request: TripRequest; offer: DriverOffer; enabled: boolean; refresh: () => unknown } & (
  | { identity: ReturnType<typeof useIdentityCheck>; panel?: never }
  | { identity?: never; panel: { canRespond: () => boolean; silence: () => void; open: () => void } }
);
export function PassengerPriceOffer({ request, offer, enabled, refresh, identity, panel }: OfferProps) {
  const router = useRouter();
  const [negotiating, setNegotiating] = useState(false), [changing, setChanging] = useState(false);
  const [editingPrice, setEditingPrice] = useState(false);
  const budget = requestTotalPrice(request.maxPricePerSeat, request.numberOfSeats);
  const actions = negotiationActions(offer, 'passenger');
  const alternatives = useGetPriceAlternativesQuery({ requestId: request.id, offerId: offer.id }, { skip: !enabled || !changing, refetchOnMountOrArgChange: true });
  const [accept, accepting] = useAcceptDriverOfferMutation(), [decline, declining] = useDeclineCounterOfferMutation();
  const [error, setError] = useState('');
  const busy = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const offers = pendingPriceOffers(request);
  const decide = async (offerId: string, yes: boolean) => {
    if (!mounted.current || !enabled || negotiating || editingPrice || busy.current || panel?.canRespond() === false ||
        (yes && !actions.accept) || !offers.some(offer => offer.id === offerId)) return;
    if (yes && offer.requiresPassengerKyc && !identity?.checkIdentity('driver_requirement')) { panel?.open(); return; }
    panel?.silence();
    const version = getTokenSessionVersion(); busy.current = true; setError('');
    try {
      if (yes) await accept({ tripRequestId: request.id, payload: { offerId } }).unwrap();
      else await decline({ requestId: request.id, offerId }).unwrap();
      if (!mounted.current || version !== getTokenSessionVersion()) return;
      acknowledgeRideAlerts(alert => alert.recipientId === request.passengerId && alert.data.offerId === offerId);
      pendingRideResponseNotices(request.passengerId).filter(alert => alert.data.offerId === offerId ||
        (yes && alert.data.type === 'driver_offer' && alert.data.tripRequestId === request.id)).forEach(dismissRideResponseNotice);
      refresh();
    } catch (cause) {
      if (mounted.current && version === getTokenSessionVersion()) {
        if (isPassengerKycRequiredError(cause)) {
          if (panel) { panel.open(); return; }
          identity.checkIdentity('driver_requirement', { force: true });
        }
        setChanging(false);
        setError(getApiErrorMessage(cause, 'Réponse non confirmée. Actualisez avant de réessayer.')); refresh();
      }
    } finally { busy.current = false; }
  };
  const disabled = !enabled || negotiating || accepting.isLoading || declining.isLoading;
  const acceptButton = actions.accept && !editingPrice && !changing && (
    <Pressable accessibilityRole="button" disabled={disabled} style={[s.button, s.primary, disabled && s.disabled]} onPress={() => { void decide(offer.id, true); }}>
      {accepting.isLoading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={s.primaryText}>Accepter ce prix</Text>}
    </Pressable>
  );
  return <View style={s.section}>
    {!panel && <>
    <Text style={s.title}>{offer.negotiationStage === 'passenger_counter' ? 'Votre prix envoyé au conducteur' : `${offer.driverName || 'Un conducteur'} propose ${offer.negotiationStage === 'driver_final' ? 'son prix ferme' : offer.requiresPassengerKyc ? 'ce trajet avec une identité vérifiée' : 'un prix'}`}</Text>
    <Text style={s.price}>{requestPriceLabel(offer.pricePerSeat, request.numberOfSeats)} pour le trajet</Text>
    <Text style={s.hint}>Pour {request.numberOfSeats} passager(s), avant une éventuelle aide Zwanga.</Text>
    {budget !== null && <Text style={negotiate.budget}>Votre budget initial · {requestPriceLabel(request.maxPricePerSeat, request.numberOfSeats)}</Text>}
    {!!offer.vehicleInfo && <Text style={s.hint}>{offer.vehicleInfo}</Text>}
    {offer.requiresPassengerKyc && <DriverIdentityNotice disabled={disabled} />}
    {offer.negotiationStage === 'passenger_counter' && <Text style={s.hint}>En attente : le conducteur peut accepter ou proposer son prix ferme.</Text>}
    </>}
    {panel && acceptButton}
    {!changing && <NegotiationPriceInput request={request} offer={offer} actor="passenger" disabled={disabled}
      refresh={refresh} canSubmit={panel?.canRespond} onBusyChange={setNegotiating}
      onEditingChange={editing => { if (editing) panel?.silence(); setEditingPrice(editing); }} />}
    {!editingPrice && !changing && <View style={s.actions}>
      <Pressable accessibilityRole="button" disabled={disabled} style={[s.button, !panel && s.secondary, disabled && s.disabled]}
        onPress={() => { panel?.silence(); setChanging(true); }}><Text style={s.secondaryText}>Chercher un autre conducteur</Text></Pressable>
      {!panel && acceptButton}
    </View>}
    {changing && <View style={s.section}>
      <Text accessibilityLiveRegion="polite" style={s.hint}>{alternatives.isFetching ? 'Recherche des autres conducteurs…' : alternativesMessage(alternatives.isError ? undefined : alternatives.currentData, request.id, offer.id)}</Text>
      <Text style={s.hint}>Ce prix sera refusé. Votre commande restera ouverte.</Text>
      <Pressable accessibilityRole="button" disabled={disabled} style={[s.button, s.secondary, disabled && s.disabled]} onPress={() => void decide(offer.id, false)}><Text style={s.secondaryText}>{declining.isLoading ? 'Refus en cours…' : 'Refuser et chercher un autre'}</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={disabled} style={s.link} onPress={() => setChanging(false)}><Text style={s.secondaryText}>Garder ce conducteur</Text></Pressable>
    </View>}
    {!panel && <Pressable accessibilityRole="button" disabled={disabled} style={s.link} onPress={() => router.push({ pathname: '/driver/[id]', params: { id: offer.driverId, viewOnly: 'true' } })}>
      <Text style={s.secondaryText}>Voir le conducteur</Text>
    </Pressable>}
    {!!error && <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
  </View>;
}
const s = StyleSheet.create({ section: { gap: 8, paddingVertical: 12 }, title: { color: '#202734', fontSize: 16, fontWeight: '700' },
  price: { color: '#202734', fontSize: 22, fontWeight: '800' }, hint: { color: '#536071', fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, button: { flexGrow: 1, padding: 12, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  primary: { backgroundColor: '#CE4613' }, secondary: { backgroundColor: '#F2F4F6' }, primaryText: { color: '#FFFFFF', fontWeight: '700' },
  secondaryText: { textAlign: 'center', color: '#BA3E0F', fontWeight: '600' }, link: { minHeight: 44, justifyContent: 'center' }, disabled: { opacity: 0.5 },
  error: { color: '#B42318', fontSize: 13, lineHeight: 19 } });
