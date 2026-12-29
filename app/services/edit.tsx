import React, { useEffect, useState } from 'react';
import type { ProCase, ProOffering } from '@/types/proServices';
import { ActivityIndicator, Text } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useOpeningRefresh } from '@/features/pro-services/useOpeningRefresh';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { useGetProCaseQuery, useGetProOfferingsQuery } from '@/store/api/proServicesApi';
import { ServiceRequestForm } from '@/features/pro-services/ServiceRequestForm';
import { ServiceButton, ServiceLayout, s } from '@/features/pro-services/ServiceLayout';
import { proError } from '@/features/pro-services/model';
import { useAppSelector } from '@/store/hooks';
import { selectUser } from '@/store/selectors';
import { validCatalogue } from '@/utils/proServiceResponses';

export default function EditServiceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const active = useScreenIsActive();
  const owner = useAppSelector(selectUser);
  const result = useGetProCaseQuery(id, { skip: !id || !active, refetchOnMountOrArgChange: true });
  const catalogue = useGetProOfferingsQuery(undefined, { skip: !active, refetchOnMountOrArgChange: true });
  const refreshingCatalogue = useOpeningRefresh(catalogue);
  const checkingCase = useOpeningRefresh(result);
  const item = result.currentData;
  const invalidCatalogue = catalogue.data !== undefined && !validCatalogue(catalogue.data);
  const offering = invalidCatalogue ? undefined : catalogue.data?.find(entry => entry.code === item?.serviceCode);
  const [snapshot, setSnapshot] = useState<{ item: ProCase; offering: ProOffering; ownerId?: string }>();
  useEffect(() => {
    // Keep the price version and draft together. An invalidation during upload
    // must not remount the signature step and delete its working photos.
    if (active && item && id && item.id === id && item.canEdit && offering &&
        !checkingCase && !result.isError && !refreshingCatalogue && !catalogue.isError)
      setSnapshot(previous => previous?.item.id === id && previous.ownerId === owner?.id ? previous : { item, offering, ownerId: owner?.id });
  }, [active, id, item, offering, owner?.id, checkingCase, result.isError, refreshingCatalogue, catalogue.isError]);
  if (snapshot && snapshot.item.id === id && snapshot.ownerId === owner?.id)
    return <ServiceRequestForm key={`${owner?.id}:${id}`} owner={owner ?? undefined} existing={snapshot.item}
      offering={snapshot.offering} initial={snapshot.item.application} active={active} />;
  return <ServiceLayout title="Modifier ma demande">
    {checkingCase || refreshingCatalogue ? <ActivityIndicator /> : <>
      <Text style={s.text}>{invalidCatalogue ? 'Catalogue incomplet. Réessayez.' : result.isError || catalogue.isError
        ? proError(result.error ?? catalogue.error)
        : 'Cette demande ne peut pas être modifiée. Consultez le dossier ou contactez l’assistance.'}</Text>
      <ServiceButton title="Réessayer" disabled={!id || !active} onPress={() => { void result.refetch(); void catalogue.refetch(); }} />
      <ServiceButton title="Voir mon dossier" secondary onPress={() => router.replace((id ? `/services/${id}` : '/services') as Href)} />
    </>}
  </ServiceLayout>;
}
