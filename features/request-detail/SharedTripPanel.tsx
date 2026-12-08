import { requestPriceLabel } from '@/features/trip-request/requestPriceDisplay';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useDialog } from '@/components/ui/DialogProvider';
import { displayReadOptions } from '@/hooks/useDisplayReads';
import { useProposeSharedTripMutation, useDecideSharedTripMutation, useSharedTripOffersQuery,
  type SharedTripContext, type SharedTripOffer } from '@/store/api/sharedTripApi';
import { getApiErrorMessage, isPassengerKycRequiredError } from '@/utils/errorHelpers';
import { requestSummaryStyles as styles } from './requestSummaryStyles';
import { useRideSocketConnected } from '@/hooks/notifications/useRideSocketConnected';
import { sharedOffersPollInterval } from './requestPollingPolicy';
import { useIdentityCheck } from '@/hooks/useIdentityCheck';
import { DriverIdentityNotice } from '@/features/identity/DriverIdentityNotice';

export function SharedTripPanel({ requestId, isOwner, readsEnabled, context, seats, hasPendingOffer, refresh, onProposed }: {
  requestId: string; isOwner: boolean; readsEnabled: boolean; context?: SharedTripContext;
  seats: number; hasPendingOffer: boolean; refresh: () => unknown; onProposed?: () => void;
}) {
  const { showDialog } = useDialog();
  const identity = useIdentityCheck();
  const socketConnected = useRideSocketConnected(readsEnabled && isOwner);
  const { currentData: offers = [] } = useSharedTripOffersQuery(requestId,
    displayReadOptions(readsEnabled && isOwner, sharedOffersPollInterval(socketConnected)));
  const [propose, proposing] = useProposeSharedTripMutation();
  const [decide, deciding] = useDecideSharedTripMutation();
  const busy = React.useRef(false);
  const activeRequest = React.useRef(requestId);
  activeRequest.current = requestId;
  React.useEffect(() => () => { activeRequest.current = ''; }, []);
  const run = async (action: () => Promise<unknown>, acceptingOffer = false) => {
    if (busy.current) return;
    busy.current = true;
    const current = requestId;
    try {
      await action();
      if (activeRequest.current === current) refresh();
    } catch (error) {
      if (activeRequest.current === current && acceptingOffer && isPassengerKycRequiredError(error)) {
        // The server is authoritative if approval changed since the mobile snapshot.
        identity.checkIdentity('driver_requirement', { force: true });
        refresh();
        return;
      }
      if (activeRequest.current === current) showDialog({ title: 'Partage non confirmé', variant: 'warning',
        message: getApiErrorMessage(error, 'Actualisez la commande et réessayez.') });
    } finally { busy.current = false; }
  };
  const confirmOffer = (offer: SharedTripOffer) => {
    if (offer.requiresPassengerKyc && !identity.checkIdentity('driver_requirement')) return;
    showDialog({
    title: 'Accepter le trajet partagé ?', variant: 'info',
    message: `${offer.driver.firstName} est déjà en trajet. Vous pouvez voyager avec d’autres passagers et faire des arrêts supplémentaires. Prix du trajet : ${requestPriceLabel(offer.pricePerSeat, seats)} pour ${seats} passager(s), avant une éventuelle aide Zwanga. Votre mode de paiement reste inchangé.`,
    actions: [{ label: 'Pas maintenant', variant: 'ghost' }, { label: 'J’accepte le partage', variant: 'primary',
      onPress: () => { void run(() => decide({ requestId, offerId: offer.id, accept: true }).unwrap(), true); } }],
    });
  };
  if (isOwner) return <>{offers.map(offer => <View key={offer.id} style={styles.card}>
    <Text style={styles.name}>Proposition de trajet partagé</Text>
    {offer.requiresPassengerKyc && <DriverIdentityNotice disabled={deciding.isLoading} />}
    <Text style={styles.muted}>{offer.driver.firstName} est déjà en trajet. {requestPriceLabel(offer.pricePerSeat, seats)} pour votre trajet. Votre accord est nécessaire.</Text>
    <View style={styles.actionRow}>
      <TouchableOpacity accessibilityRole="button" disabled={deciding.isLoading} style={styles.cancel}
        onPress={() => { void run(() => decide({ requestId, offerId: offer.id, accept: false }).unwrap()); }}>
        <Text style={styles.cancelText}>Refuser</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={deciding.isLoading} style={styles.primary} onPress={() => confirmOffer(offer)}>
        <Text style={styles.primaryText}>Voir et accepter</Text>
      </TouchableOpacity>
    </View>
    <Text style={styles.muted}>Un refus laisse votre commande ouverte.</Text>
  </View>)}</>;
  if (!context?.hasOngoingTrip) return null;
  return <View style={styles.card}>
    <Text style={styles.name}>Ajouter à votre trajet en cours</Text>
    <Text style={styles.muted}>{hasPendingOffer ? 'Proposition envoyée. Attendez l’accord du passager avant sa prise en charge.' :
      context.trip ? `${context.trip.availableSeats} place(s) disponible(s) · ${requestPriceLabel(context.trip.pricePerSeat, seats)} pour cette commande. Vérifiez que ce détour convient à votre trajet actuel.` : context.reason}</Text>
    {context.trip && !hasPendingOffer && <TouchableOpacity accessibilityRole="button" disabled={proposing.isLoading} style={styles.primary}
      onPress={() => showDialog({ title: 'Proposer le partage ?', variant: 'info',
        message: 'Vous vous engagez à prendre en charge ce passager dans votre trajet actuel si celui-ci accepte. Vérifiez les adresses et le détour avant de confirmer. Aucune nouvelle course indépendante ne sera créée.',
        actions: [{ label: 'Annuler', variant: 'ghost' }, { label: 'Proposer le partage', variant: 'primary',
          onPress: () => { void run(async () => {
            await propose({ requestId, tripId: context.trip!.id }).unwrap();
            if (activeRequest.current === requestId) onProposed?.();
          }); } }],
      })}>
      <Text style={styles.primaryText}>Proposer le partage</Text>
    </TouchableOpacity>}
  </View>;
}
