import type { ContractProfile, ProApplication } from '@/types/proServices';
import { DocumentDraftReview } from './DocumentDraftReview';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { documentPriceLabel } from './documentPricing';
import { useDocumentEstimate } from './useDocumentEstimate';
import { s } from './ServiceLayout';
import { f } from './ServiceForm.styles';
import type { DocumentVehicleType } from '@/types/documentPricing';
import { estimatedMonthly } from './documentFinance';
import { documentPresentation } from './documentPresentation';
import { d } from './documentFlow.styles';

export function DocumentEstimateReview({ documents, fixedDocuments, additionsOnly, active, vehicleType, options = [], application, profile }: {
  documents: string[]; fixedDocuments: string[]; additionsOnly: boolean; active: boolean;
  vehicleType?: DocumentVehicleType;
  application?: ProApplication;
  profile?: ContractProfile;
  options?: { code: string; label: string }[];
}) {
  const [expanded, setExpanded] = useState(false);
  const { selected, estimate, enabled, fetching, failed, retry } = useDocumentEstimate({
    documents, fixedDocuments, additionsOnly, active, vehicleType,
  });
  if (!selected.length) return null;
  const monthly = estimate ? estimatedMonthly(estimate) : null;
  const rows = selected.map(code => ({ code, label: documentPresentation(code, estimate?.items?.find(line => line.code === code)?.label ?? options.find(line => line.code === code)?.label).label,
    price: estimate?.items?.find(line => line.code === code)?.price }));
  const showAll = expanded || rows.length <= 2;
  const prices = <View style={f.reviewSection}>
    <View style={f.reviewHeader}>
      <View style={f.reviewHeading}>
        <Text style={s.label}>{additionsOnly ? 'Estimation des ajouts' : 'Coût global estimé'}</Text>
        {estimate && <>
          {!estimate.complete && estimate.knownDocuments && <Text style={f.small}>Sous-total connu</Text>}
          <Text style={f.amount}>{documentPriceLabel(estimate.knownDocuments)}</Text>
        </>}
      </View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={failed ? 'Réessayer l’estimation' : 'Actualiser l’estimation'}
        accessibilityState={{ disabled: !enabled || fetching }} disabled={!enabled || fetching}
        style={[f.edit, { minWidth: 44, alignItems: 'center' }, (!enabled || fetching) && s.disabled]}
        onPress={retry}>
        <Ionicons name="refresh-outline" size={21} color="#B34117" />
      </TouchableOpacity>
    </View>
    {estimate ? <>
      {estimate.complete && estimate.financedTotal && <Text style={f.small}>
        À crédit sur 12 mois : {documentPriceLabel(estimate.financedTotal)}, frais inclus.
      </Text>}
      {monthly && <View style={{ gap: 2 }}>
        <Text style={d.label}>Mensualité indicative : {documentPriceLabel(monthly)}</Text>
        <Text style={d.small}>Sans apport · échéances définitives au devis.</Text>
      </View>}
      {!estimate.complete && <Text style={f.small}>{estimate.missingCodes.length} document(s) à chiffrer · total à confirmer au devis.</Text>}
    </> : <>
      <Text style={f.small}>{fetching && enabled ? 'Calcul de l’estimation…' : 'Estimation indisponible · devis à confirmer.'}</Text>
    </>}
      {rows.length > 0 && <View style={d.divider} />}
      {showAll && rows.map(line => <View key={line.code} style={d.line}>
        <Text style={d.lineLabel}>{line.label}</Text>
        <Text style={d.lineValue}>{documentPriceLabel(line.price)}</Text>
      </View>)}
      {rows.length > 2 && <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }}
        style={f.edit} onPress={() => setExpanded(!expanded)}>
        <Text style={f.editLabel}>{expanded ? 'Réduire les documents et prix' : `Voir mes ${rows.length} documents et prix`}</Text>
      </TouchableOpacity>}
      {expanded && <Text style={f.small}>Prix des documents hors frais de financement.</Text>}
  </View>;
  // In the local trial the estimate was just reviewed. Keep its amount visible beside the signature.
  const estimateLabel = estimate?.complete && estimate.knownDocuments
    ? `Estimation hors frais · ${documentPriceLabel(estimate.knownDocuments)}`
    : estimate ? 'Estimation partielle · à confirmer au devis'
    : fetching && enabled ? 'Calcul de l’estimation…' : 'Estimation indisponible · devis à confirmer.';
  return application
    ? <DocumentDraftReview application={application} profile={profile} estimateLabel={estimateLabel}>{prices}</DocumentDraftReview>
    : prices;
}
