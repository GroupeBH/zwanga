import { getNavigationContacts, isNavigationParticipant, type NavigationContactContext } from '@/features/navigation/navigationContacts';
import { useAppSelector } from '@/store/hooks';
import { useCallback, useEffect, useMemo, useState } from 'react';

export function useNavigationAssistance({ isScreenActive, ...context }: Omit<NavigationContactContext, 'userId'> & { isScreenActive: boolean }) {
  const userId = useAppSelector(state => state.auth.user?.id);
  const [panel, setPanel] = useState<'contacts' | 'sos' | null>(null);
  const [contactId, setContactId] = useState<string | null>(null);
  const { role, trip, booking, bookings } = context;
  const enabled = isScreenActive && isNavigationParticipant({ role, trip, booking, userId });
  useEffect(() => { setPanel(null); setContactId(null); }, [isScreenActive, role, trip?.id, booking?.id, userId]);
  const participants = useMemo(() => enabled && (role === 'driver' || panel === 'contacts')
    ? getNavigationContacts({ role, trip, booking, bookings, userId }) : [],
    [enabled, panel, role, trip, booking, bookings, userId]);
  const contacts = useMemo(() => panel === 'contacts'
    ? participants.filter(person => !contactId || person.id === contactId) : [], [panel, participants, contactId]);
  const openContacts = useCallback(() => { if (enabled) { setContactId(null); setPanel('contacts'); } }, [enabled]);
  const openContact = useCallback((passengerId: string) => {
    if (enabled) { setContactId(passengerId); setPanel('contacts'); }
  }, [enabled]);
  const openSos = useCallback(() => { if (enabled) setPanel('sos'); }, [enabled]);
  const close = useCallback(() => setPanel(null), []);
  return { panel: enabled ? panel : null, isOpen: enabled && panel !== null, enabled, contactCount: participants.length, contacts, openContacts, openContact, openSos, close };
}
