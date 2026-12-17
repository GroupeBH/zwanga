import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { ProOffering } from '@/types/proServices';
import type { useProServiceForm } from './useProServiceForm';
import { DocumentIllustration } from './DocumentIllustration';
import { useGetDocumentPricesQuery } from '@/store/api/proServicesApi';
import { displayReadOptions, useDisplayReadsEnabled, useDisplayRefetch } from '@/hooks/useDisplayReads';
import { documentPriceLabel } from './documentPricing';
import { applicationVehicleType, documentVehicleLabel } from './documentVehicleTypes';
import { ServiceButton, s } from './ServiceLayout';
import { f } from './ServiceForm.styles';
import { DOCUMENT_PAGE_SIZE, type useDocumentPages } from './useDocumentPages';

const PAGE_SIZE = DOCUMENT_PAGE_SIZE;
export function DocumentSelectionStep({ controller: c, offering, onPageChange, active = true, navigation }: {
  controller: ReturnType<typeof useProServiceForm>; offering: ProOffering; onPageChange?: () => void; active?: boolean;
  navigation?: ReturnType<typeof useDocumentPages>;
}) {
  const [page, setPage] = useState(0);
  const vehicleType = applicationVehicleType(c.form);
  const enabled = useDisplayReadsEnabled(active);
  const query = useGetDocumentPricesQuery(vehicleType, displayReadOptions(enabled));
  const retry = useDisplayRefetch(enabled, `document-prices:${vehicleType ?? 'all'}`, query.refetch);
  const prices = enabled && !query.isError && !query.isFetching && query.currentData?.vehicleType === vehicleType &&
    Array.isArray(query.currentData?.items) ? query.currentData : undefined;
  // Clamp after a catalogue refresh; selections live in the parent, not the page.
  const pages = Math.max(1, Math.ceil(offering.documentOptions.length / PAGE_SIZE));
  const currentPage = navigation?.page ?? Math.min(page, pages - 1);
  const start = currentPage * PAGE_SIZE;
  const changePage = (next: number) => {
    if (c.locked || next < 0 || next >= pages) return;
    setPage(next);
    onPageChange?.();
  };
  return <View style={f.section}>
    <View style={f.intro}>
      <Text style={f.title}>{c.additionsOnly ? 'Quels documents ajouter ?' : 'Choisissez vos documents'}</Text>
      <Text accessibilityLiveRegion="polite" style={s.text}>
        {c.additionsOnly ? `${c.fixedDocuments.length} déjà au dossier · ${c.form.documents.filter(code => !c.fixedDocuments.includes(code)).length} ajouté(s)` :
          `${c.form.documents.length} sélectionné${c.form.documents.length > 1 ? 's' : ''} · plusieurs choix possibles`}
      </Text>
      <Text style={f.small}>{documentVehicleLabel(vehicleType) ?? 'Véhicule non précisé'} · tarifs indicatifs hors financement.</Text>
      {navigation && offering.documentOptions.length > 0 && <Text accessibilityLiveRegion="polite" style={s.label}>
        Documents {start + 1}–{Math.min(start + PAGE_SIZE, offering.documentOptions.length)} sur {offering.documentOptions.length} · page {currentPage + 1}/{pages}
      </Text>}
    </View>
    <View style={f.options}>
      {offering.documentOptions.slice(start, start + PAGE_SIZE).map((doc, index) => {
        const selected = c.form.documents.includes(doc.code);
        const fixed = c.fixedDocuments.includes(doc.code);
        return <TouchableOpacity key={doc.code} accessibilityRole="checkbox" accessibilityLabel={doc.label}
          accessibilityState={{ checked: selected, disabled: c.locked || fixed }} disabled={c.locked || fixed}
          style={[f.option, index > 0 && f.optionDivider, selected && f.optionSelected]}
          onPress={() => c.change('documents', selected ? c.form.documents.filter(code => code !== doc.code) : [...c.form.documents, doc.code])}>
          <DocumentIllustration code={doc.code} size={48} />
          <View style={s.flex}>
            <Text style={[f.optionLabel, { flex: 0 }, selected && f.selectedLabel]}>{doc.label}</Text>
            <Text style={f.small}>{fixed ? 'Déjà dans votre dossier' : query.isFetching && enabled
              ? 'Tarif en cours…' : documentPriceLabel(prices?.items.find(item => item.code === doc.code)?.price)}</Text>
          </View>
          <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={24} color={selected ? '#C34412' : '#8A99A2'} />
        </TouchableOpacity>;
      })}
    </View>
    {!navigation && pages > 1 && <View style={f.field}>
      <Text accessibilityLiveRegion="polite" style={f.small}>Documents {start + 1}–{Math.min(start + PAGE_SIZE, offering.documentOptions.length)} sur {offering.documentOptions.length}</Text>
      <View style={s.row}>
        <View style={s.flex}><ServiceButton title="Précédents" secondary disabled={c.locked || currentPage === 0} onPress={() => changePage(currentPage - 1)} /></View>
        <View style={s.flex}><ServiceButton title="Suivants" secondary disabled={c.locked || currentPage === pages - 1} onPress={() => changePage(currentPage + 1)} /></View>
      </View>
    </View>}
    {!offering.documentOptions.length && <Text style={s.text}>Aucun document disponible pour le moment.</Text>}
    {query.isError && <ServiceButton title="Actualiser les tarifs" secondary disabled={!enabled || query.isFetching || c.locked} onPress={() => { void retry(); }} />}
    {(!enabled || query.isError) && <Text style={f.small}>Tarifs indisponibles. Vous pouvez demander un devis.</Text>}
    <Text style={f.small}>Illustrations indicatives, pas des modèles officiels.</Text>
  </View>;
}
