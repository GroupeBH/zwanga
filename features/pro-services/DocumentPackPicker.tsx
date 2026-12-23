import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useGetDocumentPacksQuery } from '@/store/api/proServicesApi';
import type { useProServiceForm } from './useProServiceForm';
import { packAmount } from './DocumentPackSummary';
import { ServiceButton, s } from './ServiceLayout';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { f } from './ServiceForm.styles';

export function DocumentPackPicker({ controller: c, active }: { controller: ReturnType<typeof useProServiceForm>; active: boolean }) {
  const enabled = useDisplayReadsEnabled(active && !c.additionsOnly);
  const query = useGetDocumentPacksQuery(undefined, displayReadOptions(enabled));
  if (c.additionsOnly) return null;
  return <View style={f.section}>
    <Text style={f.title}>De quoi avez-vous besoin ?</Text>
    <Text style={s.text}>Un pack complet ou les documents de votre choix.</Text>
    {query.isLoading && <ActivityIndicator accessibilityLabel="Chargement des packs" />}
    {query.isError ? <>
      <Text style={s.text}>Packs indisponibles. La sélection personnalisée reste accessible.</Text>
      <ServiceButton title="Réessayer les packs" secondary disabled={!enabled || query.isFetching || c.locked} onPress={() => { if (enabled) void query.refetch(); }} />
    </> : query.currentData?.items.map(pack => <TouchableOpacity key={pack.code} accessibilityRole="radio"
      accessibilityState={{ checked: c.form.documentPack?.code === pack.code, disabled: c.locked || !enabled }}
      disabled={c.locked || !enabled} onPress={() => { if (enabled) c.choosePack(pack); }} style={f.packOption}>
      <Ionicons name={c.form.documentPack?.code === pack.code ? 'radio-button-on' : 'radio-button-off'} size={24} color="#C34412" />
      <View style={s.flex}><Text style={s.label}>{pack.name}</Text><Text style={f.small}>{packAmount(pack.totalMinor)} · estimation sur 12 mois</Text></View>
    </TouchableOpacity>)}
    {query.isError && c.form.documentPackEstimate && <Text style={s.text}>Sélection conservée : {c.form.documentPackEstimate.name}.</Text>}
    <TouchableOpacity accessibilityRole="radio" accessibilityLabel="Choisir mes documents"
      accessibilityState={{ checked: c.documentChoice === 'custom', disabled: c.locked || !active }}
      disabled={c.locked || !active} onPress={() => { if (active) c.choosePack(); }} style={f.packOption}>
      <Ionicons name={c.documentChoice === 'custom' ? 'radio-button-on' : 'radio-button-off'} size={24} color="#C34412" />
      <View style={s.flex}><Text style={s.label}>Choisir mes documents</Text><Text style={f.small}>À l’unité · devis personnalisé</Text></View>
    </TouchableOpacity>
    <Text style={f.small}>Devis définitif à accepter avant tout engagement.</Text>
  </View>;
}
