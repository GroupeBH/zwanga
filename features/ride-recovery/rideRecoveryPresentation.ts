import type { Booking } from '@/types';
import type { RideOutboxEntry, RideSnapshot, RideStage } from './rideRecoveryModel';
import { rideEntryMessage } from './rideRecoveryModel';

type RideActor = 'driver' | 'passenger';
const STAGES: RideStage[] = ['pickup', 'dropoff'];

export const RIDE_CONFIRM_LABEL = 'Oui, confirmer';

export function rideActionQuestion(actor: RideActor, stage: RideStage) {
  if (actor === 'passenger') return stage === 'pickup' ? 'Vous êtes dans le véhicule ?' : 'Vous êtes arrivé ?';
  return stage === 'pickup' ? 'Le passager est dans le véhicule ?' : 'Le passager est descendu ?';
}

/** Share the existing sheet's availability rules with its entry-point label. */
export function rideBookingStages(item: Booking, snapshot: RideSnapshot | undefined, entries: RideOutboxEntry[], actor: RideActor, tripRequestId?: string | null, online = false) {
  // Keep the origin available offline, even before the declarations endpoint answers.
  const driverOnly = !!item.isGuestRide || snapshot?.confirmationMode === 'driver_only' || Boolean(tripRequestId || item.trip?.tripRequestId);
  const readOnly = driverOnly && actor === 'passenger';
  const localPickup = !readOnly && entries.some(value => value.bookingId === item.id && value.stage === 'pickup' && value.decision === 'confirm' && !['blocked', 'disputed'].includes(value.state));
  const canArrive = Boolean(item.pickedUp || snapshot?.pickup.status === 'confirmed' || localPickup);
  return STAGES.map(stage => {
    const prompt = snapshot?.arrivalAssistance;
    const arrivalPromptId = !item.isGuestRide && actor === 'passenger' && stage === 'dropoff' && online && prompt?.canAccept && Date.parse(prompt.expiresAt) > Date.now() ? prompt.id : undefined;
    const storedEntry = entries.find(value => value.bookingId === item.id && value.stage === stage);
    const entry = arrivalPromptId && storedEntry?.state === 'blocked' && storedEntry.arrivalPromptId !== arrivalPromptId ? undefined : storedEntry;
    const serverStage = snapshot?.[stage];
    const status = (stage === 'pickup' ? item.pickedUp : item.droppedOff) ? 'confirmed' as const : serverStage?.status;
    return {
      stage, entry, status, canArrive, driverOnly, guest: item.isGuestRide, readOnly: readOnly && !arrivalPromptId, arrivalPromptId,
      unavailable: Boolean((readOnly && !arrivalPromptId) || item.status !== 'accepted' || item.droppedOff || item.droppedOffAt || entry || serverStage?.[actor] || status === 'confirmed' || status === 'disputed' || (stage === 'dropoff' && !canArrive)),
      own: serverStage?.[actor],
      other: serverStage?.[actor === 'driver' ? 'passenger' : 'driver'],
      question: arrivalPromptId ? 'Êtes-vous descendu ici ? Confirmer termine votre course et ouvre le paiement.' : rideActionQuestion(actor, stage),
    };
  });
}

/** Never describe the other person's receipt as the current user's confirmation. */
export function rideStageMessage(stage: ReturnType<typeof rideBookingStages>[number], actor: RideActor) {
  const { entry, status, own, other } = stage;
  if (stage.arrivalPromptId && !entry && status !== 'confirmed' && status !== 'disputed') {
    return 'Le véhicule est arrêté près de votre destination. Confirmez uniquement si vous êtes bien arrivé. Sans réponse, cette proposition ne termine pas la course.';
  }
  if (stage.readOnly && !['confirmed', 'disputed'].includes(status ?? '')) {
    if (stage.guest) return stage.stage === 'pickup' ? 'En attente de l’embarquement de votre invité.' : 'En attente de l’arrivée de votre invité.';
    return stage.stage === 'pickup' ? 'En attente de votre embarquement.' : 'En attente de votre arrivée.';
  }
  if (stage.driverOnly && status !== 'confirmed' && status !== 'disputed' &&
      (entry?.state === 'received' || (!entry && own === 'confirm'))) {
    return 'Votre validation est reçue. Validation du serveur en cours…';
  }
  if (status === 'awaiting_other' && !entry && !own && other === 'confirm') {
    return `${actor === 'driver' ? 'Le passager' : 'Le conducteur'} a confirmé. Votre validation est attendue.`;
  }
  if (!['confirmed', 'disputed', 'ready'].includes(status ?? '') &&
      (entry?.state === 'received' || (!entry && own === 'confirm'))) {
    return `Votre validation est reçue. En attente ${actor === 'driver' ? 'du passager' : 'du conducteur'}.`;
  }
  return rideEntryMessage(entry, status);
}

export function rideRecoveryTrigger(actor: RideActor, availableStages: RideStage[]) {
  const pickup = availableStages.includes('pickup');
  const dropoff = availableStages.includes('dropoff');
  if (pickup && dropoff) return {
    label: 'Gérer les passagers',
    accessibilityLabel: 'Confirmer un embarquement ou une arrivée à destination',
    icon: 'people-outline' as const,
  };
  if (pickup || dropoff) {
    const label = rideActionQuestion(actor, pickup ? 'pickup' : 'dropoff');
    return { label, accessibilityLabel: label, icon: pickup ? 'car-outline' as const : 'flag-outline' as const };
  }
  return { label: 'Voir les confirmations', accessibilityLabel: 'Voir les confirmations du trajet', icon: 'list-outline' as const };
}
