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

export function DocumentEstimateReview({ documents, fixedDocuments, additionsOnly, active, vehicleType, options = [] }: {
  documents: string[]; fixedDocuments: string[]; additionsOnly: boolean; active: boolean;
  vehicleType?: DocumentVehicleType;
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
  return <View style={f.reviewSection}>
    <View style={f.reviewHeader}>
      <Text style={[s.label, f.reviewHeading]}>{additionsOnly ? 'Estimation des ajouts' : 'Coût global estimé'}</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={failed ? 'Réessayer l’estimation' : 'Actualiser l’estimation'}
        accessibilityState={{ disabled: !enabled || fetching }} disabled={!enabled || fetching}
        style={[f.edit, { minWidth: 44, alignItems: 'center' }, (!enabled || fetching) && s.disabled]}
        onPress={retry}>
        <Ionicons name="refresh-outline" size={21} color="#B34117" />
      </TouchableOpacity>
    </View>
    {estimate ? <>
      <Text style={f.reviewValue}>{!estimate.complete && estimate.knownDocuments ? 'Sous-total connu : ' : ''}{documentPriceLabel(estimate.knownDocuments)}</Text>
      {estimate.complete && estimate.financedTotal && <Text style={f.small}>
        À crédit sur 12 mois : {documentPriceLabel(estimate.financedTotal)}, frais inclus.
      </Text>}
      {monthly && <Text style={s.label}>Mensualité indicative : {documentPriceLabel(monthly)}</Text>}
      {monthly && <Text style={f.small}>Sans apport · échéances définitives au devis.</Text>}
      {!estimate.complete && <Text style={f.small}>{estimate.missingCodes.length} document(s) à chiffrer · total à confirmer au devis.</Text>}
    </> : <>
      <Text style={f.small}>{fetching && enabled ? 'Calcul de l’estimation…' : 'Estimation indisponible · devis à confirmer.'}</Text>
    </>}
      {(expanded || rows.length <= 2 ? rows : []).map(line => <View key={line.code} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Text style={[s.text, { flexGrow: 1, flexShrink: 1, flexBasis: '55%' }]}>{line.label}</Text>
        <Text style={s.label}>{documentPriceLabel(line.price)}</Text>
      </View>)}
      {rows.length > 2 && <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }}
        style={f.edit} onPress={() => setExpanded(!expanded)}>
        <Text style={f.editLabel}>{expanded ? 'Réduire les documents et prix' : `Voir mes ${rows.length} documents et prix`}</Text>
      </TouchableOpacity>}
      {expanded && <Text style={f.small}>Prix des documents hors frais de financement.</Text>}
  </View>;
}
