import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import {
  ServiceButton,
  ServiceLayout,
  s,
} from "@/features/pro-services/ServiceLayout";
import { ServiceRequestForm } from "@/features/pro-services/ServiceRequestForm";
import { useOpeningRefresh } from "@/features/pro-services/useOpeningRefresh";
import type { ProOffering } from "@/types/proServices";
import { proError } from "@/features/pro-services/model";
import { useGetProOfferingsQuery, useGetCurrentDocumentCaseQuery } from "@/store/api/proServicesApi";
import { useAppSelector } from "@/store/hooks";
import { selectUser } from "@/store/selectors";
import { useScreenIsActive } from "@/hooks/useAppIsActive";
import { validCatalogue, validCurrentDocuments } from '@/utils/proServiceResponses';

export default function NewServiceScreen() {
  const { service } = useLocalSearchParams<{ service?: string }>();
  const user = useAppSelector(selectUser);
  const active = useScreenIsActive();
  const catalogue = useGetProOfferingsQuery(undefined, { skip: !active, refetchOnMountOrArgChange: service === 'documents' });
  const current = useGetCurrentDocumentCaseQuery(undefined, { skip: !active || service !== 'documents', refetchOnMountOrArgChange: true });
  const refreshingCatalogue = useOpeningRefresh(catalogue, service === 'documents');
  const checkingCase = useOpeningRefresh(current);
  const invalidCatalogue = catalogue.data !== undefined && !validCatalogue(catalogue.data);
  const catalogueFailed = invalidCatalogue || catalogue.isError;
  const latestOffering = invalidCatalogue ? undefined : catalogue.data?.find((item) => item.code === service);
  // Check uniqueness before opening the form, not during its own cache invalidation.
  // Keep the wizard (draft, idempotency key and success receipt) mounted once admitted.
  const formScope = useMemo(() => ({ userId: user?.id, service }), [user?.id, service]);
  const [snapshot, setSnapshot] = useState<{ scope: typeof formScope; offering: ProOffering }>();
  const admittedScope = snapshot?.scope;
  const offering = snapshot?.scope === formScope ? snapshot.offering : latestOffering;
  const freshCatalogue = !refreshingCatalogue && !catalogueFailed && !catalogue.isLoading;
  const dossier = validCurrentDocuments(current.currentData) ? current.currentData : undefined;
  const canOpenDocumentForm = active && !checkingCase && !current.isError &&
    dossier?.request === null;
  const existingId = dossier?.request?.id;
  useEffect(() => {
    if (service === 'documents' && active && admittedScope !== formScope &&
        !checkingCase && !current.isError && existingId)
      router.replace(`/services/${existingId}` as Href);
  }, [service, active, admittedScope, formScope, checkingCase, current.isError, existingId]);
  useEffect(() => {
    if (service === 'documents' && admittedScope !== formScope && canOpenDocumentForm && freshCatalogue && latestOffering)
      setSnapshot({ scope: formScope, offering: latestOffering });
  }, [service, admittedScope, canOpenDocumentForm, formScope, freshCatalogue, latestOffering]);
  if (service === 'documents' && admittedScope !== formScope && !canOpenDocumentForm) {
    const request = dossier?.request;
    return <ServiceLayout title="Ma demande de documents">
      {checkingCase ? <ActivityIndicator /> : current.isError || !dossier ? <>
        <Text style={s.error}>Impossible de vérifier votre demande existante. Réessayez.</Text>
        <ServiceButton title="Réessayer" disabled={!active} onPress={() => current.refetch()} />
      </> : request && <>
        <Text style={s.text}>Votre demande existe déjà. Retrouvez son avancement et les messages de l’équipe.</Text>
        <ServiceButton title="Suivre ma demande" disabled={!active}
          onPress={() => { if (active) router.replace(`/services/${request.id}` as Href); }} />
      </>}
    </ServiceLayout>;
  }
  if (offering && (service !== 'documents' || admittedScope === formScope || freshCatalogue))
    return (
      <ServiceRequestForm
        key={`${user?.id ?? "anonymous"}:${offering.code}`}
        offering={offering}
        owner={user ?? undefined}
        active={active}
        currentDocumentId={service === 'documents' && !checkingCase && !current.isError ? existingId : undefined}
        cancelledRequest={service === 'documents' && dossier?.request === null ? dossier.cancelledRequest : undefined}
        initial={{ fullName: user?.name ?? "", phone: user?.phone ?? "" }}
      />
    );
  return (
    <ServiceLayout title="Nouvelle demande">
      {catalogue.isLoading || refreshingCatalogue ? (
        <ActivityIndicator
          color="#D84D16"
          accessibilityLabel="Chargement du formulaire"
        />
      ) : (
        <View style={s.notice}>
          <Text style={s.label}>
            {catalogueFailed
              ? "Le formulaire n’a pas pu se charger"
              : "Service indisponible"}
          </Text>
          <Text
            accessibilityRole={catalogueFailed ? "alert" : undefined}
            style={s.text}
          >
            {invalidCatalogue ? "Catalogue incomplet. Réessayez." : catalogue.isError
              ? proError(catalogue.error)
              : "Choisissez un service ouvert aux demandes pour continuer."}
          </Text>
          {catalogueFailed && (
            <ServiceButton
              secondary
              title="Réessayer"
              disabled={!active}
              busy={refreshingCatalogue}
              onPress={() => catalogue.refetch()}
            />
          )}
          <ServiceButton
            secondary
            title="Voir les services"
            onPress={() => router.replace("/services" as Href)}
          />
        </View>
      )}
    </ServiceLayout>
  );
}
