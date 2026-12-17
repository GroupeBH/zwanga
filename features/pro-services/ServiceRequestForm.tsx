import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import React, { useEffect, useRef } from "react";
import { BackHandler, Keyboard, ScrollView, Text, View } from "react-native";
import type { ProOffering, ProCase } from "@/types/proServices";
import { ServiceButton, ServiceLayout, s } from "./ServiceLayout";
import { ServiceNeedStep, ServiceContactStep, ServiceDetailsStep } from "./ServiceFormFields";
import { DocumentSelectionStep } from './DocumentSelectionStep';
import { DocumentVehicleStep } from './DocumentVehicleStep';
import { ServiceFormReview } from "./ServiceFormReview";
import { f } from "./ServiceForm.styles";
import { serviceFormSteps, type FormStep } from "./proServiceFormModel";
import { useProServiceForm } from "./useProServiceForm";
import { DocumentSupportLink } from './DocumentSupportLink';
import { useDocumentPages } from './useDocumentPages';
import { applicationVehicleType } from './documentVehicleTypes';

// The local Expo route type cache is regenerated when Metro starts.
const servicesRoute = "/services" as Href;

export function ServiceRequestForm({
  offering,
  initial,
  active,
  existing,
  currentDocumentId,
}: {
  offering: ProOffering;
  initial: { fullName: string; phone: string };
  active: boolean;
  existing?: Pick<ProCase, 'id' | 'application' | 'updatedAt' | 'editMode'>;
  currentDocumentId?: string;
}) {
  const c = useProServiceForm(offering, initial, existing, active);
  const { step, sent, locked, goTo } = c;
  const steps = serviceFormSteps(offering.code === 'documents', c.additionsOnly);
  const currentStep = steps[step];
  const isReview = currentStep.id === 'review';
  const choosingDocuments = currentStep.id === 'documents';
  const documentPages = useDocumentPages(offering.documentOptions ?? [], `${existing?.id ?? 'new'}:${c.form ? applicationVehicleType(c.form) ?? '' : ''}`, active && !locked);
  const mustReviewDocuments = offering.code === 'documents' && isReview && !documentPages.reviewed && !c.uncertain;
  const scrollRef = useRef<ScrollView>(null);
  const openedReceipt = useRef<string | undefined>(undefined);
  const trackingId = offering.code === 'documents'
    ? sent ?? c.existingId ?? (!existing && !c.hasAttempt ? currentDocumentId : undefined)
    : undefined;
  useEffect(() => {
    if (!active || !trackingId || openedReceipt.current === trackingId) return;
    openedReceipt.current = trackingId;
    router.replace(`/services/${trackingId}` as Href);
  }, [active, trackingId]);
  useEffect(() => {
    if (!active) return;
    Keyboard.dismiss();
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [active, c.step, c.sent, c.uncertain]);
  useEffect(() => {
    if (active && choosingDocuments) scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [active, choosingDocuments, documentPages.page]);
  useEffect(() => {
    if (!active || (step === 0 && !(choosingDocuments && documentPages.page > 0))) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (sent) router.replace(servicesRoute);
        else if (locked) router.push(servicesRoute);
        else if (choosingDocuments && documentPages.page > 0) documentPages.change(documentPages.page - 1);
        else goTo((step - 1) as FormStep);
        return true;
      },
    );
    return () => subscription.remove();
  }, [active, step, locked, goTo, sent, choosingDocuments, documentPages.page, documentPages.change]);
  const onBack = () => {
    if (c.sent) router.replace(servicesRoute);
    else if (c.locked)
      router.push(servicesRoute); // Keep an uncertain in-memory attempt available on return.
    else if (choosingDocuments && documentPages.page > 0) documentPages.change(documentPages.page - 1);
    else if (c.step > 0) c.goTo((c.step - 1) as FormStep);
    else if (router.canGoBack()) router.back();
    else router.replace(servicesRoute);
  };
  if (!sent && trackingId) return <ServiceLayout title="Ma demande de documents">
    <Text style={s.text}>Votre demande existe déjà. Retrouvez son avancement.</Text>
    <ServiceButton title="Suivre ma demande" disabled={!active}
      onPress={() => { if (active) router.replace(`/services/${trackingId}` as Href); }} />
  </ServiceLayout>;
  if (c.sent)
    return (
      <ServiceLayout
        title={existing && !c.continuation ? "Demande modifiée" : "Demande envoyée"}
        onBack={onBack}
        footer={
          <>
            <ServiceButton
              title="Suivre mon dossier"
              onPress={() => router.replace(`/services/${c.sent}` as any)}
            />
            <ServiceButton
              secondary
              title="Retour aux services"
              onPress={() => router.replace(servicesRoute)}
            />
          </>
        }
      >
        <View style={f.success}>
          <View style={f.successIcon}>
            <Ionicons name="checkmark" size={34} color="#206547" />
          </View>
          <Text style={f.title}>{existing && !c.continuation ? "Vos modifications ont été enregistrées." : "Votre demande a bien été reçue."}</Text>
          <Text style={s.text}>
            Vous pouvez retrouver son avancement dans « Mes dossiers ».
          </Text>
          <View>
            <View style={f.nextStep}>
              <Text style={f.stepNumber}>1</Text>
              <View style={s.flex}>
                <Text style={s.label}>Étude de votre besoin</Text>
                <Text style={s.text}>
                  L’équipe examinera la demande et vous contactera.
                </Text>
              </View>
            </View>
            <View style={f.nextStep}>
              <Text style={f.stepNumber}>2</Text>
              <View style={s.flex}>
                <Text style={s.label}>{c.additionsOnly ? "Étude des documents ajoutés" : "Votre accord avant toute suite"}</Text>
                <Text style={s.text}>
                  {c.continuation ? 'Un devis distinct sera proposé. Le contrat et les paiements du dossier initial restent inchangés.' : 'Un devis et des conditions validées devront vous être présentés.'}
                </Text>
              </View>
            </View>
          </View>
          <Text style={f.small}>
            {existing ? 'Aucun nouveau paiement ni financement déclenché.' : 'Aucun paiement effectué. Aucun financement engagé.'}
          </Text>
        </View>
      </ServiceLayout>
    );
  return (
    <ServiceLayout
      headerActions={offering.code === 'documents' ? <DocumentSupportLink compact /> : undefined}
      title={c.continuation ? "Nouvelle demande liée" : existing ? "Modifier ma demande" : "Nouvelle demande"}
      onBack={onBack}
      scrollRef={scrollRef}
      allowBackGesture={!c.locked}
      footer={
        <>
          {!!(c.message || Object.values(c.errors).find(Boolean)) && (
            <Text accessibilityRole="alert" numberOfLines={3} style={s.error}>
              {c.message || Object.values(c.errors).find(Boolean)}
            </Text>
          )}
          {c.alreadyExists || c.mustReload ? (
            <ServiceButton
              title={c.mustReload ? "Actualiser mon dossier" : "Voir ma demande"}
              onPress={() => router.replace((existing || c.existingId
                ? `/services/${c.existingId ?? existing?.id}` : '/services/new?service=documents') as Href)}
            />
          ) : <ServiceButton
            title={
              mustReviewDocuments ? 'Vérifier les documents disponibles' : choosingDocuments
                ? documentPages.last ? `Continuer avec ma sélection (${c.form.documents?.length ?? 0})` : 'Voir les documents suivants'
                : !isReview
                ? "Continuer"
                : c.uncertain
                  ? "Vérifier mon envoi"
                  : existing && !c.continuation ? "Enregistrer les modifications" : "Envoyer ma demande"
            }
            busy={c.busy}
            disabled={
              !active || (locked && !c.uncertain) || (choosingDocuments && !offering.documentOptions?.length) || (!existing && !c.uncertain && offering.availability !== "open")
            }
            onPress={() => {
              Keyboard.dismiss();
              if (!active || (locked && !c.uncertain)) return;
              if (mustReviewDocuments) c.goTo(steps.findIndex(item => item.id === 'documents'));
              else if (choosingDocuments && !documentPages.last) documentPages.change(documentPages.page + 1);
              else if (!isReview) c.next();
              else void c.submit();
            }}
          />}
          <Text style={f.footerNote}>
            {c.uncertain
              ? "Même demande · aucun nouvel envoi distinct"
              : choosingDocuments ? `Choix des documents · ${documentPages.page + 1}/${documentPages.count}` : isReview
                ? "Aucun paiement à cette étape"
                : `Étape ${c.step + 1} sur ${steps.length} · ${currentStep.label}`}
          </Text>
        </>
      }
    >
      <View
        accessible
        accessibilityLabel={`Étape ${c.step + 1} sur ${steps.length} : ${currentStep.label}`}
        style={f.progress}
      >
        {steps.map(({ id }, index) => (
          <View key={id} style={f.progressItem}>
            <View
              style={[f.progressTrack, index <= c.step && f.progressActive]}
            />
          </View>
        ))}
      </View>
      {existing && step === 0 && <Text style={f.small}>{c.continuation
        ? 'Nouvelle demande avec devis distinct. Le dossier initial et ses paiements restent inchangés.'
        : 'Même dossier · modifications réétudiées avant accord.'}</Text>}
      {!existing && offering.availability !== "open" && (
        <Text style={s.error}>
          Les nouvelles demandes sont temporairement indisponibles pour ce
          service.
        </Text>
      )}
      {c.uncertain && (
        <View style={s.notice}>
          <Text style={s.label}>La réception reste à confirmer</Text>
          <Text style={s.text}>
            Vos informations sont conservées sur cet écran. Vérifiez l’envoi
            avec la même demande pour éviter un doublon, ou consultez vos
            dossiers.
          </Text>
          <ServiceButton
            secondary
            title="Voir mes dossiers"
            onPress={() => router.push(servicesRoute)}
          />
        </View>
      )}
      {currentStep.id === 'vehicle' && <DocumentVehicleStep controller={c} active={active} />}
      {currentStep.id === 'need' && <ServiceNeedStep controller={c} offering={offering} />}
      {currentStep.id === 'documents' && <DocumentSelectionStep controller={c} offering={offering} active={active}
        navigation={documentPages} />}
      {currentStep.id === 'contact' && <ServiceContactStep controller={c} separateDetails={offering.code === 'documents'} />}
      {currentStep.id === 'details' && <ServiceDetailsStep controller={c} />}
      {isReview && <ServiceFormReview controller={c} offering={offering} active={active} />}
    </ServiceLayout>
  );
}
