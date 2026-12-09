import { getErrorMessageText, getErrorStatus } from '@/utils/errors/errorParsing';

export function destinationRecoveryError(error: unknown) {
  const status = getErrorStatus(error);
  // A missing endpoint is not a missing booking. Never display its URL or internal IDs.
  if (status === 404 && /^Cannot GET \/[^\s]*destination-change\/recovery\/?(?:\?|$)/.test(getErrorMessageText(error))) {
    return { title: 'Service pas encore disponible', retry: true,
      message: 'Le changement de conducteur nécessite une mise à jour du serveur. Vous pouvez revenir à votre course.' };
  }
  if (status === 'FETCH_ERROR' || status === 'TIMEOUT_ERROR') {
    return { title: 'Connexion indisponible', retry: true,
      message: 'Impossible de joindre Zwanga. Vérifiez votre connexion puis réessayez.' };
  }
  if (status === 401 || status === 403) {
    return { title: 'Accès à vérifier', retry: false,
      message: 'Vérifiez que vous êtes connecté au compte ayant réservé cette course.' };
  }
  if (status === 400 || status === 404 || status === 410) {
    return { title: 'Course indisponible', retry: false,
      message: 'Cette course n’est plus accessible depuis ce lien. Retrouvez-la dans Mes trajets.' };
  }
  if (status === 409) {
    return { title: 'La situation a changé', retry: true,
      message: 'Le refus de destination n’est plus valable. Revenez à la course pour vérifier son état.' };
  }
  if (status === 429) {
    return { title: 'Patientez un instant', retry: true,
      message: 'Trop de vérifications rapprochées. Réessayez dans une minute.' };
  }
  return { title: 'Service momentanément indisponible', retry: true,
    message: 'La reprise ne peut pas être vérifiée maintenant. Revenez à la course ou réessayez dans un instant.' };
}
