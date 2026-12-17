import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import type { ProOffering } from "@/types/proServices";
import type { useProServiceForm } from "./useProServiceForm";
import { f } from "./ServiceForm.styles";
import { s } from "./ServiceLayout";
import { DocumentEstimateReview } from './DocumentEstimateReview';
import { serviceFormSteps } from './proServiceFormModel';
import { applicationVehicleType, documentVehicleLabel } from './documentVehicleTypes';

export function ServiceFormReview({
  controller: c,
  offering,
  active = true,
}: {
  controller: ReturnType<typeof useProServiceForm>;
  offering: ProOffering;
  active?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const steps = serviceFormSteps(offering.code === 'documents', c.additionsOnly);
  const documents = expanded || c.form.documents.length <= 2 ? c.form.documents : [];
  const hasDetails = !!(c.form.vehicleDescription || c.form.plate || c.form.description);
  const vehicleType = applicationVehicleType(c.form);
  return (
    <View style={{ gap: 6 }}>
      {offering.code !== 'documents' && <View style={f.intro}>
        <Text style={f.title}>Tout est correct ?</Text>
      </View>}
      {offering.code === 'documents' && <DocumentEstimateReview documents={c.form.documents}
        fixedDocuments={c.fixedDocuments} additionsOnly={c.additionsOnly} active={active} vehicleType={vehicleType} options={offering.documentOptions} />}
      <View style={f.reviewSection}>
        <View style={f.reviewHeader}>
          <Text style={[s.label, f.reviewHeading]}>{vehicleType ? `${documentVehicleLabel(vehicleType)} · ${c.form.documents.length} document(s)` : 'Votre besoin'}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Modifier mon besoin"
            disabled={c.locked}
            style={f.edit}
            onPress={() => c.goTo(0)}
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
          <Text style={[s.label, f.reviewHeading]}>Vos coordonnées</Text>
          {!c.additionsOnly && <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Modifier mes coordonnées"
            disabled={c.locked}
            style={f.edit}
            onPress={() => c.goTo(steps.findIndex(item => item.id === 'contact'))}
          >
            <Text style={[f.editLabel, c.locked && s.disabled]}>Modifier</Text>
          </TouchableOpacity>}
        </View>
        <Text style={f.reviewValue}>{c.form.fullName}{'\n'}<Text style={s.text}>{c.form.phone}</Text></Text>
        {offering.code === 'documents' && hasDetails && !c.additionsOnly && <TouchableOpacity
          accessibilityRole="button" accessibilityLabel="Vérifier mes précisions" disabled={c.locked} style={f.edit}
          onPress={() => c.goTo(steps.findIndex(item => item.id === 'details'))}>
          <Text style={f.editLabel}>Véhicule / commentaire · vérifier</Text>
        </TouchableOpacity>}
        {offering.code !== 'documents' && <>
          {!!c.form.description && <Text style={s.text}>{c.form.description}</Text>}
          {!!(c.form.vehicleDescription || c.form.plate) && <Text style={s.text}>
            Véhicule : {[c.form.vehicleDescription, c.form.plate].filter(Boolean).join(' · ')}
          </Text>}
        </>}
      </View>
      <View style={f.reassurance}>
        <Ionicons name="shield-checkmark-outline" size={21} color="#405568" />
        <Text style={[s.text, s.flex]}>
          {c.continuation ? 'Devis distinct à accepter. Le dossier initial et ses paiements restent inchangés ; tout engagement encore en cours doit être clôturé avant un nouvel accord.' :
            'Devis définitif et contrat à accepter avant engagement.'}
        </Text>
      </View>
      <TouchableOpacity
        accessibilityRole="checkbox"
        accessibilityState={{ checked: c.consent, disabled: c.locked }}
        activeOpacity={0.7}
        disabled={c.locked}
        onPress={c.toggleConsent}
        style={f.consent}
      >
        <Ionicons
          name={c.consent ? "checkbox" : "square-outline"}
          size={24}
          color="#C34412"
        />
        <Text style={[s.text, s.flex]}>
          J’autorise Zwanga à me contacter pour cette demande.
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
