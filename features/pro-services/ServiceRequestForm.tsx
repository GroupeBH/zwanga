import { DocumentIdentityStep } from './DocumentIdentityStep';
import { intakeApplication, priceSelection, validIntakePolicy } from './documentIntake';
import { Ionicons } from "@expo/vector-icons";
import { router, type Href } from "expo-router";
import React, { useEffect, useRef } from "react";
import { BackHandler, Keyboard, ScrollView, Text, TouchableOpacity, View } from "react-native";
import type { DocumentIdentity, CurrentDocumentCase, ProOffering, ProCase } from "@/types/proServices";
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
import { useDocumentReview } from './useDocumentReview';
import { DocumentBasket } from './DocumentBasket';
import type { User } from '@/types';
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
  owner,
}: {
  offering: ProOffering;
  owner?: User;
  initial: { fullName: string; phone: string };
  active: boolean;
  existing?: Pick<ProCase, 'id' | 'application' | 'updatedAt' | 'editMode' | 'quote'>;
  currentDocumentId?: string;
  cancelledRequest?: CurrentDocumentCase['cancelledRequest'];
}) {
  const [identity, setIdentity] = React.useState<DocumentIdentity>();
  const [signedId, setSignedId] = React.useState<string>();
  const c = useProServiceForm(offering, initial, existing, active, {
    userId: owner?.id, cancelledId: cancelledRequest?.id, finished: !!signedId || !!currentDocumentId,
  });
  // Only an amendment to an already signed contract still needs a new signature.
  const amendment = !!existing?.quote?.intake && existing.editMode === 'full';
  const callback = offering.code === 'documents' && !amendment;
  const policy = amendment && !c.uncertain ? offering.intake : undefined;
  const selection = policy ? intakeApplication(c.form, c.fixedDocuments) : c.form;
  const revision = existing && policy ? {
    id: existing.id, expectedUpdatedAt: existing.updatedAt, mode: existing.editMode ?? 'full' as const,
  } : undefined;
  const { step, sent, locked, goTo } = c;
  const steps = c.steps ?? serviceFormSteps(offering.code === 'documents', c.additionsOnly);
  const currentStep = steps[step];
  const isReview = currentStep.id === 'review';
  const choosingDocuments = currentStep.id === 'documents';
  const documentReview = useDocumentReview(offering.documentOptions ?? [],
    JSON.stringify([existing?.id, offering.intake?.version, c.form && applicationVehicleType(c.form)]), active && !locked);
  const mustReviewDocuments = offering.code === 'documents' && isReview && !documentReview.reviewed && !c.uncertain;
  const selectedCount = choosingDocuments
    ? c.form.documents?.filter(code => !c.fixedDocuments?.includes(code)).length ?? 0 : 0;
  const incomplete = choosingDocuments && (!selectedCount || (!!offering.intake &&
    !priceSelection(offering.intake, intakeApplication(c.form, c.fixedDocuments), amendment)));
  const contactErrors = isReview && offering.code === 'documents' && !sent && !c.uncertain
    ? validateProStep(c.form, offering, 'contact', false) : {};
  const invalidContact = !!(contactErrors.fullName || contactErrors.phone);
  const published = !!policy && isReview && !mustReviewDocuments && !sent && !c.alreadyExists && !c.mustReload;
  const reviewBlocked = isReview && !mustReviewDocuments && !c.uncertain &&
    (invalidContact || (callback && (!identity || !c.consent)) || (amendment && !policy));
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
    if (published || !active || step === 0) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (sent) router.replace(servicesRoute);
        else if (locked) router.push(servicesRoute);
        else goTo((step - 1) as FormStep);
        return true;
      },
    );
    return () => subscription.remove();
  }, [published, active, step, locked, goTo, sent]);
  const onBack = () => {
    if (c.sent) router.replace(servicesRoute);
    else if (c.locked)
      router.push(servicesRoute); // Keep an uncertain in-memory attempt available on return.
    else if (c.step > 0) c.goTo((c.step - 1) as FormStep);
    else if (router.canGoBack()) router.back();
    else router.replace(servicesRoute);
  };
  if (!sent && !trackingId && offering.intake != null && !validIntakePolicy(offering.intake)) {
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
  if (c.autosave?.loading && !trackingId) return <ServiceLayout title="Ma demande de documents">
    <Text accessibilityLiveRegion="polite" style={s.text}>Ouverture du dossier…</Text>
  </ServiceLayout>;
  const labels = policy
    ? [...steps.slice(0, -1).map(item => item.label), 'Dossier', 'Signature'] : steps.map(item => item.label);
  if (published && policy) {
    // Keep the native photo workflow outside the legacy form until a user enters it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SignedDocumentRequest } = require('./SignedDocumentRequest') as typeof import('./SignedDocumentRequest');
    return <SignedDocumentRequest key={policy.version} active={active} application={applicationSnapshot(selection)}
      policy={policy} revision={revision} onSaved={setSignedId} steps={labels} options={offering.documentOptions}
      autosave={c.autosave} consent={!!c.consent} invalidContact={invalidContact} open={offering.availability === 'open'}
      onBack={() => { if (active && !locked) goTo(step - 1); }}
      contact={busy => <>
        <DocumentBasket application={selection} active={active} policy={policy} />
        <ServiceFormReview dossier contactErrors={contactErrors} revision={revision}
          controller={{ ...c, locked: busy || !active || locked }} offering={offering} active={active} />
      </>} />;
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
          {callback ? <Text style={s.text}>Zwanga vous appellera pour fixer le rendez-vous.</Text> : <>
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
          </>}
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
          {choosingDocuments && selectedCount > 0 && <DocumentBasket active={active}
            application={intakeApplication(c.form, c.fixedDocuments)} policy={offering.intake} indicative={callback} />}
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
                ? !selectedCount ? 'Choisissez vos documents' : `Continuer avec ma sélection (${selectedCount})`
                : !isReview
                ? "Continuer"
                : c.uncertain
                  ? "Vérifier mon envoi"
                  : existing && !c.continuation ? "Enregistrer les modifications" : "Envoyer ma demande"
            }
            busy={c.busy}
            disabled={
              !active || reviewBlocked || (locked && !c.uncertain) ||
              incomplete ||
              ((!existing || callback || !!policy) && !c.uncertain && offering.availability !== "open")
            }
            onPress={() => {
              Keyboard.dismiss();
              if (!active || incomplete || reviewBlocked || (locked && !c.uncertain)) return;
              if (mustReviewDocuments) c.goTo(steps.findIndex(item => item.id === 'documents'));
              else if (choosingDocuments) {
                if (documentReview.confirm()) c.next();
              }
              else if (!isReview) c.next();
              else if (!amendment) void c.submit(callback ? identity : undefined);
            }}
          />}
          {/* The step lives at the top of the screen; the footer only reassures before sending. */}
          {(c.uncertain || isReview) && <Text style={f.footerNote}>
            {c.uncertain
              ? "Même demande · aucun nouvel envoi distinct"
              : callback ? "Zwanga vous appellera pour fixer le rendez-vous." : "Aucun paiement à cette étape"}
          </Text>}
        </>
      }
    >
      <DocumentFlowProgress steps={labels} step={c.step} />
      {policy && owner?.identityVerified === false && (currentStep.id === 'vehicle' || choosingDocuments) &&
        <TouchableOpacity accessibilityRole="button" style={[s.notice, s.row, { minHeight: 44 }]}
          disabled={!active || locked} onPress={() => router.push('/(tabs)/profile')}>
          <Ionicons name="shield-checkmark-outline" size={19} color="#405568" />
          <Text style={[f.small, s.flex]}>Vérifiez votre identité dans Profil avant de signer.</Text>
          <Ionicons name="chevron-forward" size={17} color="#405568" />
        </TouchableOpacity>}
      {c.autosave?.failed ? <Text accessibilityRole="alert" style={s.error}>Brouillon indisponible. Vous pouvez continuer la saisie.</Text>
        : c.autosave?.restored && (choosingDocuments || step === 0) ? <Text style={f.small}>Brouillon repris · vérifiez votre sélection.</Text> : null}
      {!existing && (step === 0 || (c.autosave?.restored && choosingDocuments)) && cancelledRequest && <TouchableOpacity style={[s.notice, s.row]}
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
      {(!existing || callback || !!policy) && offering.availability !== "open" && (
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
      {currentStep.id === 'vehicle' && <DocumentVehicleStep owner={owner} editing={!!existing || c.autosave?.restored} policy={offering.intake} controller={c} active={active} />}
      {currentStep.id === 'need' && <ServiceNeedStep controller={c} offering={offering} />}
      {currentStep.id === 'documents' && <DocumentSelectionStep forSignature={amendment} controller={c} offering={offering} active={active} />}
      {currentStep.id === 'contact' && <ServiceContactStep controller={c} />}
      {isReview && <ServiceFormReview contactErrors={contactErrors} revision={revision} controller={c} offering={offering} active={active} callback={callback}>
        {callback && !c.uncertain && !c.mustReload && !c.alreadyExists &&
          <DocumentIdentityStep account={owner?.id} caseId={existing?.id} active={active} locked={locked}
            files={c.autosave.files.current} onChange={setIdentity} />}
      </ServiceFormReview>}
    </ServiceLayout>
  );
}
