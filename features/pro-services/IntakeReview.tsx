import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { ProOffering, ProApplication } from '@/types/proServices';
import { priceSelection } from './documentIntake';
import { d, flow } from './documentFlow.styles';
import { proAmount } from './model';

export function IntakeReview({ offering, application, signing, indicative }: { offering: Pick<ProOffering, 'intake' | 'documentOptions'>; application: ProApplication; signing?: boolean; indicative?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const policy = offering.intake!;
  const price = priceSelection(policy, application, !indicative);
  if (!price) return <View style={d.notice} accessibilityRole="alert">
    <Ionicons name="alert-circle-outline" size={20} color="#B42318" />
    <Text style={d.error}>Vérifiez les tarifs des documents pour ce véhicule.</Text>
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
      accessibilityLabel={`${indicative ? 'Estimation' : 'Total'} ${money(price.total)}, frais et taxes inclus. 12 mensualités de ${monthly}.`}>
      <Text style={d.eyebrow}>{indicative ? 'Coût global estimé' : 'Prix total'}</Text>
      <Text style={d.amount}>{money(price.total)}</Text>
      <Text style={d.body}>12 mensualités de {monthly} · frais et taxes inclus</Text>
    </View>
    {indicative && <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }}
      onPress={() => setExpanded(!expanded)} style={[d.row, { minHeight: 44 }]}>
      <Text style={[d.progressStep, d.fill]}>{expanded ? 'Masquer le détail' : 'Voir les documents et les frais'}</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} color={flow.accentText} size={18} />
    </TouchableOpacity>}
    {(!indicative || expanded) && <View style={d.card}>
      <Text style={d.label}>Détail du prix</Text>
      {price.rows.map(row => line(row.code,
        offering.documentOptions.find(item => item.code === row.code)?.label ?? row.code, money(row.amountMinor)))}
      {line('fees', 'Frais de dossier, crédit et taxes', money(price.fees))}
      <View style={d.divider} />
      {line('total', 'Total', money(price.total), true)}
      {!!policy.repaymentInstructions && <Text style={d.small}>{policy.repaymentInstructions}</Text>}
    </View>}
    {!indicative && !signing && <View style={d.card}>
      <View style={d.row}>
        <Ionicons name="document-attach-outline" size={20} color={flow.ink} />
        <Text style={[d.label, d.fill]}>Pièces à joindre · {price.pieces.length}</Text>
      </View>
      <Text style={d.small}>Vous les prendrez en photo en préparant le contrat, juste avant de signer.</Text>
      <View style={d.chips}>{price.pieces.map(piece => <View key={piece} style={d.tag}>
        <Text style={d.tagText}>{piece}</Text>
      </View>)}</View>
    </View>}
    {!indicative && <View style={d.notice}>
      <Ionicons name="calendar-outline" size={20} color={flow.ink} />
      <Text style={[d.body, d.fill]}>Identité vérifiée requise. Après signature, Zwanga proposera un rendez-vous à {policy.city}. Apportez les originaux.</Text>
    </View>}
  </View>;
}
