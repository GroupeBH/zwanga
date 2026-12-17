export const ONBOARDING_SLIDES = [
  {
    id: 'find',
    image: require('@/assets/images/onboarding-find-kinshasa.jpg'),
    illustration: 'Illustration : une personne recherche son itinéraire à Kinshasa.',
    title: 'Votre prochain trajet,\nen quelques secondes.',
    description: 'Trouvez un conducteur qui va dans votre direction, ou proposez votre trajet à Kinshasa.',
    icon: 'navigate-outline',
    caption: 'Un même chemin, un trajet partagé',
  },
  {
    id: 'trust',
    image: require('@/assets/images/onboarding-driver-kinshasa.jpg'),
    illustration: 'Illustration : un conducteur et son véhicule dans une rue de Kinshasa.',
    title: 'Faites connaissance.\nVoyagez en confiance.',
    description: 'Consultez le profil et les avis, échangez dans l’application et suivez votre trajet.',
    icon: 'shield-checkmark-outline',
    caption: 'Profils, avis et suivi du trajet',
  },
  {
    id: 'share',
    image: require('@/assets/images/onboarding-payment-kinshasa.jpg'),
    illustration: 'Illustration : des passagers partagent un trajet et préparent leur paiement.',
    title: 'Partagez les frais.\nAvancez ensemble.',
    description: 'Mobile Money, jetons ou cash : choisissez parmi les moyens acceptés pour votre trajet.',
    icon: 'wallet-outline',
    caption: 'Le paiement se choisit à la réservation',
  },
] as const;

export function onboardingHeroHeight(height: number, top: number, bottom: number, fontScale: number): number {
  // Reserve the title, description and fixed actions; larger text can scroll without hiding the actions.
  return Math.max(160, Math.min(520, height - top - bottom - 190 - 170 * Math.max(1, fontScale)));
}
