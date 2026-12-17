import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { ProCase } from '@/types/proServices';
import { DocumentCostList } from './DocumentCostList';
import { estimatedMonthly } from './documentFinance';
import { documentPriceLabel } from './documentPricing';
import { applicationVehicleType } from './documentVehicleTypes';
import { s } from './ServiceLayout';
import { useDocumentEstimate } from './useDocumentEstimate';

/** Before any quote: one indicative price, then the documents it covers. */
export function DocumentCaseEstimate({ item, active, options }: {
  item: ProCase; active: boolean; options?: { code: string; label: string }[];
}) {
  const { selected, estimate, enabled, fetching, retry } = useDocumentEstimate({
    documents: item.application.documents, fixedDocuments: [], additionsOnly: false,
    active, vehicleType: applicationVehicleType(item.application),
  });
  const monthly = estimate ? estimatedMonthly(estimate) : null;
  return <View style={{ gap: 12 }}>
    {!!selected.length && <View style={e.card}>
      <Text style={s.eyebrow}>{estimate && !estimate.complete && estimate.knownDocuments ? 'Sous-total connu' : 'Prix estimé'}</Text>
      {estimate ? <>
        <Text style={e.amount}>{documentPriceLabel(estimate.knownDocuments)}</Text>
        {monthly && <Text style={s.label}>ou environ {documentPriceLabel(monthly)} par mois</Text>}
        {estimate.complete && estimate.financedTotal && <Text style={s.text}>
          Sur 12 mois : {documentPriceLabel(estimate.financedTotal)} au total, frais inclus.
        </Text>}
        {!estimate.complete && <Text style={s.text}>{estimate.missingCodes.length} document(s) à chiffrer · total à confirmer au devis.</Text>}
      </> : <>
        <Text style={s.text}>{fetching && enabled ? 'Calcul de l’estimation…' : 'Estimation indisponible · devis à confirmer.'}</Text>
        {enabled && !fetching && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Réessayer l’estimation"
          style={e.retry} onPress={retry}>
          <Text style={e.retryText}>Réessayer</Text>
        </TouchableOpacity>}
      </>}
      <Text style={e.note}>Indicatif, sans apport. Le prix et les échéances définitifs figureront dans le devis à accepter.</Text>
    </View>}
    <DocumentCostList codes={item.application.documents} options={options}
      prices={Object.fromEntries((estimate?.items ?? []).map(line => [line.code, documentPriceLabel(line.price)]))}
      footer={estimate?.items ? 'Prix des documents hors frais de financement.' : undefined} />
  </View>;
}

const e = StyleSheet.create({
  card: { padding: 16, gap: 5, borderRadius: 18, backgroundColor: '#FFF3EA' },
  amount: { fontSize: 30, fontWeight: '800', color: '#172D3B' },
  note: { color: '#596B76', fontSize: 12, lineHeight: 18, marginTop: 4 },
  retry: { minHeight: 44, justifyContent: 'center' },
  retryText: { color: '#B34117', fontSize: 15, fontWeight: '700' },
});
