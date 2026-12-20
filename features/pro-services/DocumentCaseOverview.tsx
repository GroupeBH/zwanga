import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { ProCase } from '@/types/proServices';
import { DocumentCaseProgress } from './DocumentCaseProgress';

export function DocumentCaseOverview({ item, canAct, onEdit }: {
  item: ProCase; canAct: boolean; onEdit: () => void;
}) {
  const editLabel = item.editMode === 'renewal' ? 'Renouveler mes documents' : item.editMode === 'add_documents' ? 'Ajouter un document'
    : item.status === 'needs_info' ? 'Compléter ma demande' : 'Modifier ma demande';
  return <View style={v.overview} testID="document-case-overview">
    <DocumentCaseProgress item={item} action={item.canEdit && <TouchableOpacity
      accessibilityRole="button" accessibilityLabel={editLabel}
      accessibilityState={{ disabled: !canAct }} disabled={!canAct}
      style={[v.edit, !canAct && v.disabled]} onPress={() => { if (canAct) onEdit(); }}>
      <Ionicons name="create-outline" size={17} color="#B33D10" />
      <Text style={v.editText}>{item.editMode === 'renewal' ? 'Renouveler' : item.editMode === 'add_documents' ? 'Ajouter' : item.status === 'needs_info' ? 'Compléter' : 'Modifier'}</Text>
    </TouchableOpacity>} />
    {!!item.customerMessage && !(item.status === 'cancelled' && item.customerMessage === 'Annulée par le demandeur.') && <View style={v.message}>
      <Text style={v.caption}>Message de l’équipe</Text>
      <Text selectable style={v.body}>{item.customerMessage}</Text>
    </View>}
  </View>;
}

const v = StyleSheet.create({
  overview: { gap: 4 },
  edit: { minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  editText: { color: '#B33D10', fontSize: 14, fontWeight: '600', flexShrink: 1 },
  disabled: { opacity: 0.5 },
  body: { color: '#455B68', fontSize: 14, lineHeight: 20 },
  caption: { color: '#596B76', fontSize: 12, lineHeight: 18 },
  message: { gap: 3, marginTop: 8, padding: 12, borderRadius: 12, backgroundColor: '#F0F5F7' },
});
