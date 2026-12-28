import type { MapLocationSelection } from '@/features/location-picker/locationPickerModel';
import { referenceTooLong, requestReferenceMessage } from '@/features/trip-request/requestReference';

// A newly typed address must not inherit place types from the previous selection.
export function matchingReferenceLocation(address: string, selection?: MapLocationSelection | null) {
  const normalized = address.trim().toLowerCase();
  return normalized && [selection?.title, selection?.address].some(label => label?.trim().toLowerCase() === normalized)
    ? selection : undefined;
}

export function getTripEditReferenceError(
  references: { departureReference: string; arrivalReference: string },
) {
  if (referenceTooLong(references.departureReference)) {
    return requestReferenceMessage('departure');
  }
  if (referenceTooLong(references.arrivalReference)) {
    return requestReferenceMessage('arrival');
  }
  return null;
}
