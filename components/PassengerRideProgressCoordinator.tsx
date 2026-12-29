import { useAppSelector } from '@/store/hooks';
import { selectIsAuthenticated, selectUser } from '@/store/selectors';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { usePassengerRideProgress } from '@/hooks/passenger-navigation/usePassengerRideProgress';
import { RideToast } from '@/features/navigation/RideToast';
import { useScreenAnnouncement } from '@/hooks/notifications/usePaymentAnnouncement';
import type { PassengerRideNotice } from '@/features/passenger-navigation/passengerRideProgress';

export function PassengerRideProgressCoordinator() {
  const user = useAppSelector(selectUser);
  const authenticated = useAppSelector(selectIsAuthenticated);
  return authenticated && user?.id ? <ProgressSession key={`${user.id}:${getTokenSessionVersion()}`} userId={user.id} /> : null;
}

function ProgressSession({ userId }: { userId: string }) {
  const { notice, visible, close } = usePassengerRideProgress(userId);
  if (!visible || !notice) return null;
  const key = `passenger-progress:${notice.bookingId}:${notice.stage}`;
  return <RideToast key={key} noticeKey={key} title={notice.title} detail={notice.message} onClose={close}>
    <ProgressAnnouncement notice={notice} />
  </RideToast>;
}

function ProgressAnnouncement({ notice }: { notice: PassengerRideNotice }) {
  useScreenAnnouncement({ key: `passenger-progress:${notice.bookingId}:${notice.stage}`, text: notice.message }, true, 'response');
  return null;
}
