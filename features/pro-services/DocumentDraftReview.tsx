import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { ContractProfile, ProApplication } from '@/types/proServices';
import { suggestedPieces } from './documentDraft';
import { documentVehicleLabel } from './documentVehicleTypes';
import { d } from './documentFlow.styles';

type Props = {
  application: ProApplication;
  children: React.ReactNode;
  profile?: ContractProfile;
  estimateLabel?: string;
};

export function DocumentDraftReview({ application, children, profile, estimateLabel }: Props) {
  const [expanded, setExpanded] = useState(false);
  const pieces = suggestedPieces(application.documents);
  const vehicle = [documentVehicleLabel(application.documentVehicleType),
    profile?.vehicle || application.vehicleDescription, profile?.plate || application.plate, profile?.usage]
    .filter((value, index, values) => value && values.indexOf(value) === index).join(' · ');
  return <View style={{ gap: 4 }}>
    {profile ? !expanded && <Text style={d.label}>{estimateLabel}</Text> : children}
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }}
      onPress={() => setExpanded(!expanded)} style={[d.row, { minHeight: 44 }]}>
      <Text style={[d.eyebrow, d.fill]}>{expanded ? 'Masquer le projet de contrat' : 'Projet de contrat · sans engagement'}</Text>
      <Text style={d.label}>{expanded ? '−' : '+'}</Text>
    </TouchableOpacity>
    {profile && <Text style={d.small}>Ce test ne donne aucun mandat à Zwanga et ne programme aucun rendez-vous.</Text>}
    {profile && expanded && children}
    {expanded && <View style={d.card}>
      <Text style={d.body}>{application.fullName} souhaite confier ces démarches à Zwanga.</Text>
      {!!vehicle && <Text style={d.label}>{vehicle}</Text>}
      {profile && <Text style={d.small}>{profile.identityType} · Châssis …{profile.chassis.slice(-4)} · {profile.language}</Text>}
      <Text style={d.small}>{profile ? 'Pièces du test' : 'À préparer (indicatif)'} · {pieces.join(' · ')}</Text>
      <Text style={d.label}>Remboursement</Text>
      <Text style={d.body}>Le devis précisera le montant final, les échéances et le mode de remboursement. Vous pourrez le vérifier avant de donner votre accord.</Text>
      {profile && <>
        <View style={d.divider} />
        <Text style={d.label}>Démarches confiées à Zwanga</Text>
        <Text style={d.body}>Une fois le mandat confirmé, Zwanga pourra déposer les dossiers sélectionnés, régler les frais officiels et retirer les documents en votre nom.</Text>
        <View style={d.divider} />
        <Text style={d.label}>Vos justificatifs</Text>
        <Text style={d.body}>Vous présenterez les originaux et, si nécessaire, le véhicule. Zwanga vous informera de l’avancement et vous remettra les documents contre reçu.</Text>
      </>}
      <View style={d.divider} />
      <Text style={d.label}>Confirmation du contrat</Text>
      <Text style={d.body}>Zwanga proposera un rendez-vous pour vérifier les originaux et confirmer le contrat avant les démarches. Vous pourrez demander un autre créneau.</Text>
    </View>}
  </View>;
}
