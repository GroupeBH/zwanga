import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import {
  ServiceButton,
  ServiceLayout,
  s,
} from "@/features/pro-services/ServiceLayout";
import { ServiceRequestForm } from "@/features/pro-services/ServiceRequestForm";
import { proError } from "@/features/pro-services/model";
import { useGetProOfferingsQuery, useGetCurrentDocumentCaseQuery } from "@/store/api/proServicesApi";
import { useAppSelector } from "@/store/hooks";
import { selectUser } from "@/store/selectors";
import { useScreenIsActive } from "@/hooks/useAppIsActive";

export default function NewServiceScreen() {
  const { service } = useLocalSearchParams<{ service?: string }>();
  const user = useAppSelector(selectUser);
  const active = useScreenIsActive();
  const catalogue = useGetProOfferingsQuery(undefined, { skip: !active });
  const current = useGetCurrentDocumentCaseQuery(undefined, { skip: !active || service !== 'documents', refetchOnMountOrArgChange: true });
  const offering = catalogue.data?.find((item) => item.code === service);
  // Check uniqueness before opening the form, not during its own cache invalidation.
  // Keep the wizard (draft, idempotency key and success receipt) mounted once admitted.
  const formScope = useMemo(() => ({ userId: user?.id, service }), [user?.id, service]);
  const [admittedScope, setAdmittedScope] = useState<typeof formScope>();
  const canOpenDocumentForm = active && !current.isFetching && !current.isError &&
    current.currentData?.request === null;
  const existingId = current.currentData?.request?.id;
  useEffect(() => {
    if (service === 'documents' && active && admittedScope !== formScope &&
        !current.isFetching && !current.isError && existingId)
      router.replace(`/services/${existingId}` as Href);
  }, [service, active, admittedScope, formScope, current.isFetching, current.isError, existingId]);
  useEffect(() => {
    if (service === 'documents' && canOpenDocumentForm) setAdmittedScope(formScope);
  }, [service, canOpenDocumentForm, formScope]);
  if (service === 'documents' && admittedScope !== formScope && !canOpenDocumentForm) {
    const request = current.currentData?.request;
    return <ServiceLayout title="Ma demande de documents">
      {current.isFetching ? <ActivityIndicator /> : current.isError || !current.currentData ? <>
        <Text style={s.error}>Impossible de vérifier votre demande existante. Réessayez.</Text>
        <ServiceButton title="Réessayer" disabled={!active} onPress={() => current.refetch()} />
      </> : request && <>
        <Text style={s.text}>Votre demande existe déjà. Retrouvez son avancement et les messages de l’équipe.</Text>
        <ServiceButton title="Suivre ma demande" disabled={!active}
          onPress={() => { if (active) router.replace(`/services/${request.id}` as Href); }} />
      </>}
    </ServiceLayout>;
  }
  if (offering)
    return (
      <ServiceRequestForm
        key={`${user?.id ?? "anonymous"}:${offering.code}`}
        offering={offering}
        active={active}
        currentDocumentId={service === 'documents' && !current.isFetching && !current.isError ? existingId : undefined}
        initial={{ fullName: user?.name ?? "", phone: user?.phone ?? "" }}
      />
    );
  return (
    <ServiceLayout title="Nouvelle demande">
      {catalogue.isLoading ? (
        <ActivityIndicator
          color="#D84D16"
          accessibilityLabel="Chargement du formulaire"
        />
      ) : (
        <View style={s.notice}>
          <Text style={s.label}>
            {catalogue.isError
              ? "Le formulaire n’a pas pu se charger"
              : "Service indisponible"}
          </Text>
          <Text
            accessibilityRole={catalogue.isError ? "alert" : undefined}
            style={s.text}
          >
            {catalogue.isError
              ? proError(catalogue.error)
              : "Choisissez un service ouvert aux demandes pour continuer."}
          </Text>
          {catalogue.isError && (
            <ServiceButton
              secondary
              title="Réessayer"
              disabled={!active}
              busy={catalogue.isFetching}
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
