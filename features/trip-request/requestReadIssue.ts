import { getErrorMessageText, getErrorStatus } from '@/utils/errors/errorParsing';

const unavailable = {
  message: 'Cette commande n’est pas disponible. Une commande refusée, expirée ou attribuée à un autre conducteur ne peut plus être ouverte.',
  retry: false,
};
const forbidden = { message: 'Cette commande n’est pas disponible pour votre compte.', retry: false };
const outside = { message: 'Cette commande est hors de votre zone de prise en charge. Actualisez votre position.', retry: true };

/** A masked 404 alone cannot confirm who refused or even whether this request exists. */
export function requestReadIssue(error: unknown) {
  const status = getErrorStatus(error);
  if (status === 403) return forbidden;
  if (status === 410) return unavailable;
  if (status !== 404) return undefined;
  const code = (error as { data?: { code?: string } })?.data?.code;
  // The previous API sent the same location hint without a business code.
  if (code === 'TRIP_REQUEST_OUT_OF_ZONE' || getErrorMessageText(error) === outside.message) return outside;
  return unavailable;
}
