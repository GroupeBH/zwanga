import {
  SeenDriverPaymentNotices,
  DriverPaymentNotice,
  getStorageKey,
  formatMoney,
  getPaymentModeLabel,
  isDriverUser,
  isTripEligibleForNotice,
} from '../features/driver-payments/paymentNoticeModel';
import { useAppIsActive } from '@/hooks/useAppIsActive';
import { RideModal as Modal } from '@/features/navigation/RideModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RideToast } from '@/features/navigation/RideToast';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Spacing } from '@/constants/styles';
import { useGetMyActivityTripsQuery as useGetMyTripsQuery } from '@/store/api/tripApi';
import { useAppSelector } from '@/store/hooks';
import { selectIsAuthenticated, selectUser } from '@/store/selectors';
import { sharedTripsOptions as sharedActivityQueryOptions } from '@/features/activity/activityQueryOptions';
import { PaymentModalAnnouncement } from '@/components/PaymentModalAnnouncement';
import { driverPaymentAnnouncement } from '@/features/arrival-payment/paymentAnnouncement';
import { useDriverPaymentInbox } from '@/hooks/notifications/useDriverPaymentInbox';
import { boundedSeenPaymentNotices } from '@/features/driver-payments/paymentInbox';
import { CashPaymentRequestNotice } from '@/features/driver-payments/CashPaymentRequestNotice';

const EMPTY_SEEN = {};

export function DriverPaymentNoticeCoordinator() {
  const isAppActive = useAppIsActive();
  const router = useRouter();
  const isAuthenticated = useAppSelector(selectIsAuthenticated);
  const user = useAppSelector(selectUser);
  const driverUser = isDriverUser(user);
  const [seenNotices, setSeenNotices] = useState<SeenDriverPaymentNotices>({});
  const [isSeenLoaded, setIsSeenLoaded] = useState(false);
  const [seenOwner, setSeenOwner] = useState<string>();
  const [activeNotice, setActiveNotice] = useState<DriverPaymentNotice | null>(null);
  const [noticeOwner, setNoticeOwner] = useState<string>();
  const cashConfirmationBusy = useRef(false);
  const handleCashBusy = useCallback((busy: boolean) => { cashConfirmationBusy.current = busy; }, []);
  const storageWrite = useRef(Promise.resolve());
  const inbox = useDriverPaymentInbox(user?.id, isAuthenticated && driverUser,
    seenOwner === user?.id ? seenNotices : EMPTY_SEEN);

  const { data: myTrips = [] } = useGetMyTripsQuery(undefined, {
    ...sharedActivityQueryOptions,
    skip: !isAuthenticated || !driverUser || !inbox.legacy,
  });

  const relevantTrips = useMemo(
    () =>
      myTrips
        .filter(trip => trip.driverId === user?.id && isTripEligibleForNotice(trip))
        .sort((left, right) => Date.parse(right.departureTime) - Date.parse(left.departureTime)),
    [myTrips, user?.id],
  );

  useEffect(() => {
    let cancelled = false;
    setIsSeenLoaded(false);
    setSeenOwner(undefined);
    setActiveNotice(null);
    setNoticeOwner(undefined);

    if (!isAuthenticated || !driverUser || !user?.id) {
      setSeenNotices({});
      setIsSeenLoaded(true);
      return () => {
        cancelled = true;
      };
    }

    void AsyncStorage.getItem(getStorageKey(user.id))
      .then((rawValue) => {
        if (cancelled) return;
        if (!rawValue) {
          setSeenNotices({});
          return;
        }
        setSeenNotices(boundedSeenPaymentNotices(JSON.parse(rawValue)));
      })
      .catch(() => {
        console.warn('[DriverPaymentNotice] Etat local illisible.');
        if (!cancelled) setSeenNotices({});
      })
      .finally(() => {
        if (!cancelled) { setSeenOwner(user.id); setIsSeenLoaded(true); }
      });

    return () => {
      cancelled = true;
    };
  }, [driverUser, isAuthenticated, user?.id]);

  const markNoticeSeen = useCallback(
    (notice: DriverPaymentNotice) => {
      if (!user?.id) return;

      setSeenNotices((current) => {
        const next = boundedSeenPaymentNotices({ ...current, [notice.key]: new Date().toISOString() });
        storageWrite.current = storageWrite.current.then(() => AsyncStorage.setItem(getStorageKey(user.id), JSON.stringify(next)))
          .catch(() => { console.warn('[DriverPaymentNotice] Sauvegarde locale différée.'); });
        return next;
      });
    },
    [user?.id],
  );

  const closeNotice = useCallback(() => {
    if (activeNotice) markNoticeSeen(activeNotice);
    setActiveNotice(null);
  }, [activeNotice, markNoticeSeen]);

  const candidates = useMemo(() => inbox.legacy ? relevantTrips.flatMap(trip => trip.paymentNotices)
    .filter(candidate => candidate.mode !== 'cash') : inbox.notices, [inbox.legacy, inbox.notices, relevantTrips]);
  useEffect(() => {
    if (
      !isAuthenticated ||
      !driverUser ||
      !isSeenLoaded ||
      seenOwner !== user?.id ||
      !isAppActive ||
      activeNotice
    ) {
      return;
    }

    const notice = candidates.find(candidate => !seenNotices[candidate.key]);
    if (notice) { setNoticeOwner(user?.id); setActiveNotice(notice); }
  }, [
    activeNotice,
    driverUser,
    isAuthenticated,
    isSeenLoaded,
    seenNotices,
    candidates,
    seenOwner,
    isAppActive,
    user?.id,
  ]);

  const noticeStillRelevant = candidates.some(notice => notice.key === activeNotice?.key);
  useEffect(() => { if (activeNotice && !noticeStillRelevant) setActiveNotice(null); }, [activeNotice, noticeStillRelevant]);
  const isModalVisible = Boolean(isAuthenticated && noticeOwner === user?.id && seenOwner === user?.id && driverUser && isSeenLoaded && isAppActive && noticeStillRelevant && activeNotice);

  if (isModalVisible && activeNotice && !activeNotice.cashDeclared) {
    const amount = formatMoney(activeNotice.amount, activeNotice.currency);
    const detail = activeNotice.partial
      ? `Reste en cash · ${formatMoney(activeNotice.cashRemainder ?? 0, activeNotice.currency)}`
      : getPaymentModeLabel(activeNotice.mode);
    return <RideToast key={activeNotice.key} noticeKey={activeNotice.key} onClose={closeNotice}
      title={`${activeNotice.partial ? 'Paiement partiel' : 'Paiement reçu'} · ${amount}`}
      detail={`${activeNotice.passengerName || 'Passager'} · ${detail}`} openLabel="Voir le trajet"
      onOpen={() => { closeNotice(); router.push(`/trip/manage/${activeNotice.tripId}`); }}>
      <PaymentModalAnnouncement message={driverPaymentAnnouncement(activeNotice, activeNotice.cashReceived)} enabled />
    </RideToast>;
  }

  return (
    <Modal
      inApp
      visible={isModalVisible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      onRequestClose={() => { if (!cashConfirmationBusy.current) closeNotice(); }}
    >
      <View style={styles.overlay}>
        <PaymentModalAnnouncement message={driverPaymentAnnouncement(activeNotice, activeNotice?.cashReceived)} enabled={isModalVisible} />
        {activeNotice?.cashDeclared ? (
          <CashPaymentRequestNotice key={`${noticeOwner}:${activeNotice.key}`} notice={activeNotice} active={isModalVisible}
            onBusyChange={handleCashBusy}
            onClose={closeNotice} onConfirmed={() => {
              markNoticeSeen({ ...activeNotice, key: `booking-payment:${activeNotice.bookingId}:cash` });
              closeNotice();
            }} />
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    backgroundColor: 'rgba(17, 24, 39, 0.58)',
  },
});
