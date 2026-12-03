import { getProfileStatus } from '@/features/profile/profileStatusModel';
import type { ProfileSummary } from '@/types';

export function homeDriverSetupNotice(summary: ProfileSummary | undefined, userId: string | undefined) {
  const status = getProfileStatus(summary, userId);
  if (!status.isIdentityStatusKnown || status.profileState?.driver.status === 'restricted') return null;
  if (!status.isKycApproved) return status.isKycPending ? {
    key: 'pending', icon: 'time-outline' as const, title: 'Vérification en cours',
    message: 'Votre identité doit être validée pour publier un trajet et recevoir des demandes.',
    action: 'Voir mon dossier', startOnboarding: false,
  } : {
    key: 'identity', icon: 'shield-checkmark-outline' as const, title: 'Vérifiez votre identité',
    message: 'Le KYC est nécessaire pour publier un trajet et recevoir des demandes.',
    action: status.isKycRejected ? 'Reprendre la vérification' : 'Vérifier mon identité', startOnboarding: true,
  };
  if (status.isDriver || status.profileVehicleCount === undefined) return null;
  return status.profileVehicleCount > 0 ? {
    key: 'activate', icon: 'car-outline' as const, title: 'Activez votre profil conducteur',
    message: 'Votre identité et votre véhicule sont prêts. Finalisez votre profil pour recevoir des demandes.',
    action: 'Finaliser mon profil', startOnboarding: true,
  } : {
    key: 'vehicle', icon: 'car-outline' as const, title: 'Ajoutez votre véhicule',
    message: 'Votre identité est vérifiée. Ajoutez un véhicule pour publier et recevoir des demandes.',
    action: 'Ajouter mon véhicule', startOnboarding: true,
  };
}
