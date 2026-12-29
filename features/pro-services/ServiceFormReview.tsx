import { intakeApplication } from './documentIntake';
import { IntakeReview } from './IntakeReview';
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import type { IntakeRevision, ProOffering } from "@/types/proServices";
import type { useProServiceForm } from "./useProServiceForm";
import { f } from "./ServiceForm.styles";
import { s } from "./ServiceLayout";
import { DocumentEstimateReview } from './DocumentEstimateReview';
import { serviceFormSteps, type FormErrors } from './proServiceFormModel';
import { DocumentDetailsFields, ServiceContactStep } from './ServiceFormFields';
import { applicationVehicleType, documentVehicleLabel } from './documentVehicleTypes';

export function ServiceFormReview({
  controller: c,
  revision,
  offering,
  active = true,
  callback = false,
  children,
  dossier = false,
  contactErrors = {},
}: {
  controller: ReturnType<typeof useProServiceForm>;
  offering: ProOffering;
  revision?: IntakeRevision;
  active?: boolean;
  callback?: boolean;
  children?: React.ReactNode;
  dossier?: boolean;
  contactErrors?: FormErrors;
}) {
  const [expanded, setExpanded] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const invalid = !!(contactErrors.fullName || contactErrors.phone);
  const [editing, setEditing] = useState(invalid);
  const isDocument = offering.code === 'documents';
  const contactOpen = isDocument && !c.additionsOnly && !c.locked && (invalid || editing);
  const steps = c.steps ?? serviceFormSteps(offering.code === 'documents', c.additionsOnly);
  const documents = expanded || c.form.documents.length <= 2 ? c.form.documents : [];
  const hasDetails = !!(c.form.vehicleDescription || c.form.plate || c.form.description);
  const vehicleType = applicationVehicleType(c.form);
  return (
    <View style={{ gap: isDocument ? 6 : 12 }}>
      {offering.code !== 'documents' && <View style={f.intro}>
        <Text style={f.title}>Tout est correct ?</Text>
      </View>}
      {dossier ? null : offering.intake ? <IntakeReview indicative={callback} offering={offering} application={intakeApplication(c.form, c.fixedDocuments)} /> :
        offering.code === 'documents' && <DocumentEstimateReview documents={c.form.documents}
        application={callback || c.uncertain ? undefined : intakeApplication(c.form, c.fixedDocuments)}
        fixedDocuments={c.fixedDocuments} additionsOnly={c.additionsOnly} active={active} vehicleType={vehicleType} options={offering.documentOptions} />}
      <View style={isDocument ? undefined : f.reviewSection}>
        <View style={f.reviewHeader}>
          <Text style={[s.label, f.reviewHeading]}>{c.additionsOnly
            ? `${documentVehicleLabel(vehicleType)} · ${c.form.documents.length - c.fixedDocuments.length} ajout(s)`
            : vehicleType ? `${documentVehicleLabel(vehicleType)} · ${c.form.documents.length} document(s)` : 'Votre besoin'}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Modifier mon besoin"
            disabled={c.locked}
            style={f.edit}
            onPress={() => c.goTo(isDocument ? steps.findIndex(item => item.id === 'documents') : 0)}
          >
            <Text style={[f.editLabel, c.locked && s.disabled]}>Modifier</Text>
          </TouchableOpacity>
        </View>
        {offering.code !== 'documents' && documents.map((code) => (
          <View key={code} style={s.row}>
            <View style={f.bullet} />
            <Text style={[f.reviewValue, s.flex]}>
              {offering.documentOptions.find((doc) => doc.code === code)
                ?.label ?? code}
            </Text>
          </View>
        ))}
        {offering.code !== 'documents' && c.form.documents.length > 2 && <TouchableOpacity accessibilityRole="button" style={f.edit}
          accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}>
          <Text style={f.editLabel}>{expanded ? 'Réduire la liste' : `Voir les ${c.form.documents.length} documents`}</Text>
        </TouchableOpacity>}
      </View>
      <View style={f.reviewSection}>
        <View style={f.reviewHeader}>
          {isDocument && !contactOpen
            ? <Text style={[f.reviewValue, f.reviewHeading]}>{c.form.fullName}{'\n'}<Text style={s.text}>{c.form.phone}</Text></Text>
            : <Text style={[s.label, f.reviewHeading]}>Vos coordonnées</Text>}
          {!c.additionsOnly && !(isDocument && invalid) && <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={contactOpen ? 'Terminer la modification des coordonnées' : 'Modifier mes coordonnées'}
            accessibilityState={isDocument ? { expanded: contactOpen } : undefined}
            disabled={c.locked}
            style={f.edit}
            onPress={() => isDocument ? setEditing(!editing) : c.goTo(steps.findIndex(item => item.id === 'contact'))}
          >
            <Text style={[f.editLabel, c.locked && s.disabled]}>{contactOpen ? 'Terminer' : 'Modifier'}</Text>
          </TouchableOpacity>}
        </View>
        {contactOpen ? <ServiceContactStep controller={c} inlineErrors={contactErrors} />
          : !isDocument && <Text style={f.reviewValue}>{c.form.fullName}{'\n'}<Text style={s.text}>{c.form.phone}</Text></Text>}
        {isDocument && !callback && !c.additionsOnly && !c.locked && <>
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: detailsOpen }}
            style={f.disclosure} onPress={() => setDetailsOpen(!detailsOpen)}>
            <Ionicons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={18} color="#B34117" />
            <Text style={[f.editLabel, s.flex]}>{detailsOpen ? 'Masquer les précisions' : dossier ? 'Commentaire (facultatif)'
              : hasDetails ? 'Vérifier mes précisions' : 'Véhicule et commentaire (facultatif)'}</Text>
          </TouchableOpacity>
          {detailsOpen && <DocumentDetailsFields controller={c} commentOnly={dossier} />}
        </>}
        {offering.code !== 'documents' && <>
          {!!c.form.description && <Text style={s.text}>{c.form.description}</Text>}
          {!!(c.form.vehicleDescription || c.form.plate) && <Text style={s.text}>
            Véhicule : {[c.form.vehicleDescription, c.form.plate].filter(Boolean).join(' · ')}
          </Text>}
        </>}
      </View>
      {!callback && (!dossier || !!revision) && (!isDocument || !!offering.intake || c.continuation || offering.documentContractEnabled) && <View style={f.reassurance}>
        <Ionicons name="shield-checkmark-outline" size={21} color="#405568" />
        <Text style={[s.text, s.flex]}>
          {revision?.mode === 'full' ? 'Votre nouvelle signature remplace la version précédente. Tout rendez-vous en cours sera annulé. Zwanga proposera un nouveau créneau.' :
            revision ? 'Vous signez un contrat distinct. Le dossier initial et ses versements restent inchangés. Sa clôture et son règlement sont nécessaires avant la validation du nouveau contrat.' :
            offering.intake ? 'Aucun paiement maintenant.' :
            c.continuation ? 'Devis distinct à accepter. Le dossier initial et ses paiements restent inchangés ; tout engagement encore en cours doit être clôturé avant un nouvel accord.' :
            offering.documentContractEnabled ? 'Après le devis, vérifiez vos informations et le contrat. La signature se fait sur papier.' :
            'Devis définitif et contrat à accepter avant engagement.'}
        </Text>
      </View>}
      {children}
      <TouchableOpacity
        accessibilityRole="checkbox"
        accessibilityState={{ checked: c.consent, disabled: c.locked }}
        activeOpacity={0.7}
        disabled={c.locked}
        onPress={c.toggleConsent}
        style={[f.consent, c.consent && f.consentChecked]}
      >
        <Ionicons
          name={c.consent ? "checkbox" : "square-outline"}
          size={24}
          color="#C34412"
        />
        <Text style={[s.text, s.flex]}>
          {callback ? 'J’autorise Zwanga à utiliser mon identité pour ce dossier et à m’appeler.' : 'J’autorise Zwanga à me contacter pour cette demande.'}
        </Text>
      </TouchableOpacity>
      {!!c.errors.consent && (
        <Text accessibilityRole="alert" style={s.error}>
          {c.errors.consent}
        </Text>
      )}
    </View>
  );
}
