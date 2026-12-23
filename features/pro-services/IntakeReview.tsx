import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, View } from 'react-native';
import type { ProOffering, ProApplication } from '@/types/proServices';
import { priceSelection } from './documentIntake';
import { d, flow } from './documentFlow.styles';
import { proAmount } from './model';

export function IntakeReview({ offering, application }: { offering: ProOffering; application: ProApplication }) {
  const policy = offering.intake!;
  const price = priceSelection(policy, application);
  if (!price) return <View style={d.notice} accessibilityRole="alert">
    <Ionicons name="alert-circle-outline" size={20} color="#B42318" />
    <Text style={d.error}>Modifiez les documents. Un tarif ou une pièce manque pour ce véhicule.</Text>
  </View>;
  const money = (n: number) => proAmount(n, 'USD');
  const min = Math.floor(price.total / 12), max = Math.ceil(price.total / 12);
  const monthly = `${money(min)}${min !== max ? ' à ' + money(max) : ''}`;
  const line = (key: string, label: React.ReactNode, value: string, strong = false) => <View key={key} style={d.line}>
    <Text style={[d.lineLabel, strong && d.label]}>{label}</Text>
    <Text style={d.lineValue}>{value}</Text>
  </View>;
  return <View style={{ gap: 12 }}>
    <View style={d.highlight} accessible
      accessibilityLabel={`Prix total ${money(price.total)}, frais et taxes inclus. Ou 12 mensualités de ${monthly}.`}>
      <Text style={d.eyebrow}>Prix total</Text>
      <Text style={d.amount}>{money(price.total)}</Text>
      <Text style={d.body}>Frais et taxes inclus · ou 12 mensualités de {monthly}</Text>
    </View>
    <View style={d.card}>
      <Text style={d.label}>Détail du prix</Text>
      {price.rows.map(row => line(row.code,
        offering.documentOptions.find(item => item.code === row.code)?.label ?? row.code, money(row.amountMinor)))}
      {line('fees', 'Frais de dossier, crédit et taxes', money(price.fees))}
      <View style={d.divider} />
      {line('total', 'Total', money(price.total), true)}
      {!!policy.repaymentInstructions && <Text style={d.small}>{policy.repaymentInstructions}</Text>}
    </View>
    <View style={d.card}>
      <View style={d.row}>
        <Ionicons name="document-attach-outline" size={20} color={flow.ink} />
        <Text style={[d.label, d.fill]}>Pièces à joindre · {price.pieces.length}</Text>
      </View>
      <Text style={d.small}>Vous les prendrez en photo en préparant le contrat, juste avant de signer.</Text>
      <View style={d.chips}>{price.pieces.map(piece => <View key={piece} style={d.tag}>
        <Text style={d.tagText}>{piece}</Text>
      </View>)}</View>
    </View>
    <View style={d.notice}>
      <Ionicons name="calendar-outline" size={20} color={flow.ink} />
      <Text style={[d.body, d.fill]}>Identité vérifiée requise. Après signature, Zwanga proposera un rendez-vous à {policy.city}. Apportez les originaux.</Text>
    </View>
  </View>;
}
