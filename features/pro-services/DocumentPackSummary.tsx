import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { DocumentPackEstimate } from '@/types/documentPacks';
import { s } from './ServiceLayout';

export const packAmount = (value: number) => `${(value / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
export function DocumentPackSummary({ pack, historical = false }: { pack: DocumentPackEstimate; historical?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={s.notice}>
    <Text style={s.eyebrow}>{historical ? 'Estimation initiale' : 'Estimation'} · pack {pack.name}</Text>
    <Text style={s.title}>{packAmount(pack.totalMinor)}</Text>
    <Text style={s.label}>Sur 12 mois · sans acompte dans cette simulation</Text>
    <Text style={s.text}>11 × {packAmount(pack.installments[0])}, puis {packAmount(pack.installments[11])}.</Text>
    <Text style={s.text}>{historical
      ? 'Référence de votre demande, pas une échéance à payer. Consultez le devis et l’échéancier de votre dossier.'
      : 'Tarifs à confirmer. Vous accepterez un devis définitif et un contrat avant tout engagement.'}</Text>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={s.option}>
      <Text style={s.label}>{expanded ? 'Masquer le détail −' : 'Documents et calcul du prix +'}</Text>
    </TouchableOpacity>
    {expanded && <View style={{ gap: 8 }}>
      {pack.documents.map((doc, index) => <View key={`${doc.code}-${index}`}>
        <Text style={s.label}>{doc.label}</Text><Text style={s.text}>{doc.note}</Text>
      </View>)}
      <Text style={s.text}>Documents et frais de base : {packAmount(pack.capitalMinor)}</Text>
      <Text style={s.text}>Dossier ({pack.dossierRateBps / 100} %) : {packAmount(pack.dossierFeeMinor)}</Text>
      <Text style={s.text}>Crédit forfaitaire sur 12 mois ({pack.creditRateBps / 100} %) : {packAmount(pack.creditFeeMinor)}</Text>
      <Text style={s.text}>TVA simulée sur les frais ({pack.taxRateBps / 100} %) : {packAmount(pack.taxMinor)}</Text>
      {!!pack.roundingMinor && <Text style={s.text}>Ajustement d’arrondi : {packAmount(pack.roundingMinor)}</Text>}
      <Text style={s.text}>Conversion indicative : 1 USD = {(pack.exchangeRateMinor / 100).toLocaleString('fr-FR')} FC. Fiscalité et tarifs à confirmer au devis. Le taux de crédit est forfaitaire, pas un taux annuel effectif.</Text>
      <Text style={s.text}>Les dates seront précisées dans le devis. Attestation de perte, renouvellements seuls et besoins particuliers : demande personnalisée.</Text>
    </View>}
  </View>;
}
