import { canTryDocumentSignature } from './documentDraft';
import { intakeApplication, priceSelection, validIntakePolicy } from './documentIntake';
import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import React, { useEffect, useRef } from "react";
import { BackHandler, Keyboard, ScrollView, Text, TouchableOpacity, View } from "react-native";
import type { CurrentDocumentCase, ProOffering, ProCase } from "@/types/proServices";
import { ServiceButton, ServiceLayout, s } from "./ServiceLayout";
import { ServiceNeedStep, ServiceContactStep } from "./ServiceFormFields";
import { DocumentSelectionStep } from './DocumentSelectionStep';
import { DocumentVehicleStep } from './DocumentVehicleStep';
import { ServiceFormReview } from "./ServiceFormReview";
import { f } from "./ServiceForm.styles";
import { applicationSnapshot, serviceFormSteps, validateProStep, type FormStep } from "./proServiceFormModel";
import { useProServiceForm } from "./useProServiceForm";
import { DocumentSupportLink } from './DocumentSupportLink';
import { DocumentFlowProgress } from './DocumentFlowProgress';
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
  cancelledRequest,
}: {
  offering: ProOffering;
  initial: { fullName: string; phone: string };
  active: boolean;
  existing?: Pick<ProCase, 'id' | 'application' | 'updatedAt' | 'editMode'>;
  currentDocumentId?: string;
  cancelledRequest?: CurrentDocumentCase['cancelledRequest'];
}) {
  const c = useProServiceForm(offering, initial, existing, active);
  const [signing, setSigning] = React.useState<'trial' | 'published'>();
  const [trialFinished, setTrialFinished] = React.useState(false);
  const [signedId, setSignedId] = React.useState<string>();
  const policy = offering.code === 'documents' && !c.uncertain ? offering.intake : undefined;
  const localTrial = offering.code === 'documents' && !offering.intake && !c.uncertain &&
    offering.availability === 'open' && canTryDocumentSignature();
  const selection = policy || localTrial ? intakeApplication(c.form, c.fixedDocuments) : c.form;
  const revision = existing && policy ? {
    id: existing.id, expectedUpdatedAt: existing.updatedAt, mode: existing.editMode ?? 'full' as const,
  } : undefined;
  const { step, sent, locked, goTo } = c;
  const steps = c.steps ?? serviceFormSteps(offering.code === 'documents', c.additionsOnly);
  const currentStep = steps[step];
  const isReview = currentStep.id === 'review';
  const choosingDocuments = currentStep.id === 'documents';
  const documentPages = useDocumentPages(offering.documentOptions ?? [], `${existing?.id ?? 'new'}:${c.form ? applicationVehicleType(c.form) ?? '' : ''}`, active && !locked);
  const { page, change: changePage } = documentPages;
  const mustReviewDocuments = offering.code === 'documents' && isReview && !documentPages.reviewed && !c.uncertain;
  const selectedCount = choosingDocuments
    ? c.form.documents?.filter(code => !c.fixedDocuments?.includes(code)).length ?? 0 : 0;
  const browseNext = choosingDocuments && !selectedCount && !documentPages.last;
  const contactErrors = isReview && offering.code === 'documents' && !sent && !c.uncertain
    ? validateProStep(c.form, offering, 'contact', false) : {};
  const invalidContact = !!(contactErrors.fullName || contactErrors.phone);
  const canTest = localTrial && isReview && !mustReviewDocuments && !locked && !!selection.documents.length;
  const reviewBlocked = isReview && !mustReviewDocuments && (invalidContact || (localTrial
    ? !canTest : !!policy && (!c.consent || !priceSelection(policy, selection))));
  useEffect(() => { setTrialFinished(false); }, [isReview, c.form]);
  const scrollRef = useRef<ScrollView>(null);
  const openedReceipt = useRef<string | undefined>(undefined);
  const trackingId = offering.code === 'documents'
    ? signedId ?? sent ?? c.existingId ?? (!existing && !c.hasAttempt ? currentDocumentId : undefined)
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
  }, [active, choosingDocuments, page]);
  useEffect(() => {
    if (signing || !active || (step === 0 && !(choosingDocuments && page > 0))) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (sent) router.replace(servicesRoute);
        else if (locked) router.push(servicesRoute);
        else if (choosingDocuments && page > 0) changePage(page - 1);
        else goTo((step - 1) as FormStep);
        return true;
      },
    );
    return () => subscription.remove();
  }, [signing, active, step, locked, goTo, sent, choosingDocuments, page, changePage]);
  const onBack = () => {
    if (c.sent) router.replace(servicesRoute);
    else if (c.locked)
      router.push(servicesRoute); // Keep an uncertain in-memory attempt available on return.
    else if (choosingDocuments && page > 0) changePage(page - 1);
    else if (c.step > 0) c.goTo((c.step - 1) as FormStep);
    else if (router.canGoBack()) router.back();
    else router.replace(servicesRoute);
  };
  if (!sent && !trackingId && policy != null && !validIntakePolicy(policy)) {
    return <ServiceLayout title="Ma demande de documents" onBack={onBack}>
      <Text accessibilityRole="alert" style={s.error}>Tarifs indisponibles. Rouvrez le service pour les actualiser.</Text>
      <ServiceButton title="Retour aux services" onPress={() => router.replace(servicesRoute)} />
      <DocumentSupportLink compact />
    </ServiceLayout>;
  }
  if (!sent && trackingId) return <ServiceLayout title="Ma demande de documents">
    <Text style={s.text}>Votre demande existe déjà. Retrouvez son avancement.</Text>
    <ServiceButton title="Suivre ma demande" disabled={!active}
      onPress={() => { if (active) router.replace(`/services/${trackingId}` as Href); }} />
  </ServiceLayout>;
  if (signing) {
    // Keep the native photo workflow outside the legacy form until a user enters it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SignedDocumentRequest } = require('./SignedDocumentRequest') as typeof import('./SignedDocumentRequest');
    const common = { active, application: applicationSnapshot(selection), onBack: () => setSigning(undefined) };
    if (signing === 'trial' && localTrial) return <SignedDocumentRequest {...common} trial={{
      options: offering.documentOptions, additionsOnly: c.additionsOnly,
      onComplete: () => { setTrialFinished(true); setSigning(undefined); },
    }} />;
    if (signing === 'published' && policy) return <SignedDocumentRequest key={policy.version} {...common} policy={policy} revision={revision} onSaved={setSignedId} />;
  }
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
      compact={offering.code === 'documents'}
      title={c.continuation ? "Nouvelle demande liée" : existing ? "Modifier ma demande" : "Nouvelle demande"}
      onBack={onBack}
      scrollRef={scrollRef}
      allowBackGesture={!c.locked}
      footer={
        <>
          {invalidContact && <Text accessibilityRole="alert" style={s.error}>
            {c.additionsOnly ? 'Contact du dossier invalide. Contactez le support.' : 'Vérifiez vos coordonnées pour continuer.'}
          </Text>}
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
                ? browseNext ? 'Voir les documents suivants' : `Continuer avec ma sélection (${selectedCount})`
                : !isReview
                ? "Continuer"
                : localTrial ? trialFinished ? "Refaire le test" : "Tester le contrat et les pièces"
                : policy ? "Préparer et signer" : c.uncertain
                  ? "Vérifier mon envoi"
                  : existing && !c.continuation ? "Enregistrer les modifications" : "Envoyer ma demande"
            }
            busy={c.busy}
            disabled={
              !active || reviewBlocked || (locked && !c.uncertain) ||
              (choosingDocuments && !offering.documentOptions?.length) ||
              ((!existing || !!policy) && !c.uncertain && offering.availability !== "open")
            }
            onPress={() => {
              Keyboard.dismiss();
              if (!active || reviewBlocked || (locked && !c.uncertain)) return;
              if (mustReviewDocuments) c.goTo(steps.findIndex(item => item.id === 'documents'));
              else if (browseNext) changePage(page + 1);
              else if (choosingDocuments) {
                if (documentPages.confirm()) c.next();
              }
              else if (!isReview) c.next();
              else if (localTrial) {
                if (canTest && canTryDocumentSignature()) setSigning('trial');
              } else if (policy) {
                if (offering.availability === 'open' && c.consent && priceSelection(policy, selection)) setSigning('published');
              } else void c.submit();
            }}
          />}
          {/* The step lives at the top of the screen; the footer only reassures before sending. */}
          {(c.uncertain || isReview) && <Text style={f.footerNote}>
            {c.uncertain
              ? "Même demande · aucun nouvel envoi distinct"
              : localTrial ? "Test local · aucun envoi de dossier"
              : offering.code === 'documents' && !policy && !offering.documentContractEnabled
                ? "Devis sans engagement · aucun paiement" : "Aucun paiement à cette étape"}
          </Text>}
        </>
      }
    >
      <DocumentFlowProgress steps={steps.map(item => item.label)} step={c.step} />
      {!existing && step === 0 && cancelledRequest && <TouchableOpacity style={[s.notice, s.row]}
        accessibilityRole="button" accessibilityLabel="Voir ma demande annulée"
        disabled={!active || locked}
        onPress={() => { if (active && !locked) router.push(`/services/${cancelledRequest.id}` as Href); }}>
        <Ionicons name="time-outline" color="#405568" size={20} />
        <Text style={[f.small, s.flex]}>Votre demande du {new Date(cancelledRequest.createdAt).toLocaleDateString('fr-FR')} reste annulée. Vous créez un autre dossier.</Text>
        <Ionicons name="chevron-forward" color="#405568" size={18} />
      </TouchableOpacity>}
      {existing && step === 0 && <Text style={f.small}>{policy ? c.continuation
        ? 'Contrat séparé. Le dossier initial et ses versements restent inchangés.'
        : 'Vérifiez les prix, joignez les pièces et signez la nouvelle version.'
        : c.continuation
        ? 'Nouvelle demande avec devis distinct. Le dossier initial et ses paiements restent inchangés.'
        : 'Même dossier · modifications réétudiées avant accord.'}</Text>}
      {(!existing || !!policy) && offering.availability !== "open" && (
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
      {currentStep.id === 'vehicle' && <DocumentVehicleStep policy={policy} controller={c} active={active} />}
      {currentStep.id === 'need' && <ServiceNeedStep controller={c} offering={offering} />}
      {currentStep.id === 'documents' && <DocumentSelectionStep controller={c} offering={offering} active={active}
        navigation={documentPages} />}
      {currentStep.id === 'contact' && <ServiceContactStep controller={c} />}
      {isReview && localTrial && trialFinished && <View style={s.notice}>
        <Text accessibilityRole="alert" style={s.label}>Signature de test terminée</Text>
        <Text style={s.text}>Aucun dossier envoyé ou modifié. Les pièces et la signature restent hors du devis.</Text>
      </View>}
      {isReview && <ServiceFormReview contactErrors={contactErrors} localTrial={localTrial} revision={revision} controller={c} offering={offering} active={active} />}
      {canTest && <ServiceButton secondary disabled={!active || invalidContact || !c.consent}
        title={existing && !c.continuation ? 'Enregistrer sans signature' : 'Demander un devis sans signature'}
        onPress={() => { if (active && !invalidContact && c.consent && !locked) void c.submit(); }} />}
    </ServiceLayout>
  );
}
