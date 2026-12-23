export interface GuestContact { name: string; phone: string }
export interface GuestDraft extends GuestContact { consent: boolean }
export type GuestPayload = GuestContact & { consent: true };

export function newGuestDraft(): GuestDraft {
  return { name: '', phone: '', consent: false };
}

export function guestPhone(input: string) {
  const number = input.trim().replace(/[\s().-]/g, '');
  const phone = /^(?:0|243)?[1-9]\d{8}$/.test(number) ? '+243' + number.slice(-9) : number.replace(/^00/, '+');
  return /^\+[1-9]\d{7,14}$/.test(phone) && (!phone.startsWith('+243') || /^\+243[1-9]\d{8}$/.test(phone)) ? phone : null;
}

export function guestDetails(draft: GuestDraft | null): { contact?: GuestPayload; error?: string } {
  if (!draft) return {};
  const name = draft.name.trim().replace(/\s+/gu, ' ');
  if (!/^[\p{L}][\p{L}\p{M} .’'\-]{1,79}$/u.test(name) || !/\p{L}.*\p{L}/u.test(name))
    return { error: 'Indiquez le nom de la personne qui voyage.' };
  const phone = guestPhone(draft.phone);
  if (!phone) return { error: 'Vérifiez le numéro du passager. Exemple en RDC : 08X XXX XXXX.' };
  if (!draft.consent) return { error: 'Confirmez que cette personne accepte le partage de ses coordonnées.' };
  return { contact: { name, phone, consent: true } };
}

// Never infer a guest from the requester's profile or free text.
export function guestInfo(data: { isGuestRide?: boolean; guestPassenger?: GuestContact | null }) {
  if (data.isGuestRide !== true) return {};
  const { name, phone } = data.guestPassenger ?? {};
  const normalized = typeof phone === 'string' ? guestPhone(phone) : null;
  return { isGuestRide: true, guestPassenger: typeof name === 'string' && name.trim() && normalized
    ? { name: name.trim(), phone: normalized } : undefined };
}
