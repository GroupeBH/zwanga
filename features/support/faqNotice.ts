type FaqState = { fetching: boolean; failed: boolean; hasRemoteEntries: boolean };

export function faqNotice({ fetching, failed, hasRemoteEntries }: FaqState) {
  if (fetching) return { warning: false, message: "Le centre d'aide se met à jour." };
  if (failed) return {
    warning: true,
    message: "Impossible d'actualiser le centre d'aide. Les réponses déjà disponibles restent accessibles.",
  };
  if (!hasRemoteEntries) return {
    warning: false,
    message: "Consultez les réponses intégrées à l'application.",
  };
  return null;
}
