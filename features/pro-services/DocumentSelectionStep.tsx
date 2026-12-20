import { suggestedPieces } from './documentDraft';
import { proAmount } from './model';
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
  const [showPieces, setShowPieces] = useState(false);
  const vehicleType = applicationVehicleType(c.form);
  const enabled = useDisplayReadsEnabled(active);
  const query = useGetDocumentPricesQuery(vehicleType, displayReadOptions(enabled && !offering.intake));
  const retry = useDisplayRefetch(enabled, `document-prices:${vehicleType ?? 'all'}`, query.refetch);
  const prices = enabled && !query.isError && !query.isFetching && query.currentData?.vehicleType === vehicleType &&
    Array.isArray(query.currentData?.items) ? query.currentData : undefined;
  // Clamp after a catalogue refresh; selections live in the parent, not the page.
  const pages = Math.max(1, Math.ceil(offering.documentOptions.length / PAGE_SIZE));
  const currentPage = navigation?.page ?? Math.min(page, pages - 1);
  const start = currentPage * PAGE_SIZE;
  const changePage = (next: number) => {
    if (!active || c.locked || next < 0 || next >= pages) return;
    if (navigation) return navigation.change(next);
    setPage(next);
    onPageChange?.();
  };
  const chosen = c.form.documents.filter(code => !c.fixedDocuments.includes(code));
  const added = chosen.length;
  const pieces = offering.intake
    ? [...new Set(offering.intake.prices.filter(row => row.vehicle === vehicleType && chosen.includes(row.code)).flatMap(row => row.pieces))]
    : suggestedPieces(chosen);
  const end = Math.min(start + PAGE_SIZE, offering.documentOptions.length);
  return <View style={{ gap: 10 }}>
    <View style={f.intro}>
      <Text style={f.title}>{c.additionsOnly ? 'Quels documents ajouter ?' : 'Choisissez vos documents'}</Text>
      <Text style={s.text}>{documentVehicleLabel(vehicleType) ?? 'Véhicule non précisé'} · {offering.intake ? 'prix publiés hors frais' : 'tarifs indicatifs hors financement'}</Text>
    </View>
    {/* Selection count and position share one line so the first documents stay visible. */}
    <View style={[f.pager, { marginTop: 0 }]}>
      <View style={f.counter}>
        <Text accessibilityLiveRegion="polite" style={f.counterText}>
          {c.additionsOnly ? `${c.fixedDocuments.length} au dossier · ${added} ajouté${added > 1 ? 's' : ''}` : c.form.documents.length
            ? `${c.form.documents.length} sélectionné${c.form.documents.length > 1 ? 's' : ''}` : 'Plusieurs choix possibles'}
        </Text>
      </View>
      {navigation && pages > 1 && <View style={s.row} accessible accessibilityLiveRegion="polite"
        accessibilityLabel={`Documents ${start + 1} à ${end} sur ${offering.documentOptions.length}, page ${currentPage + 1} sur ${pages}`}>
        <Text style={f.small}>{start + 1}–{end} sur {offering.documentOptions.length}</Text>
        <View style={f.dots}>
          {Array.from({ length: pages }, (_, index) => <View key={index} style={[f.dot, index === currentPage && f.dotActive]} />)}
        </View>
      </View>}
    </View>
    <View style={f.options}>
      {offering.documentOptions.slice(start, start + PAGE_SIZE).map((doc, index) => {
        const publishedPrices = offering.intake?.prices;
        const line = Array.isArray(publishedPrices)
          ? publishedPrices.find(row => row?.code === doc.code && row.vehicle === vehicleType) : undefined;
        const selected = c.form.documents.includes(doc.code);
        const fixed = c.fixedDocuments.includes(doc.code);
        const unavailable = !!offering.intake && !line && !selected;
        return <TouchableOpacity key={doc.code} accessibilityRole="checkbox" accessibilityLabel={doc.label}
          accessibilityState={{ checked: selected, disabled: c.locked || fixed || unavailable }} disabled={c.locked || fixed || unavailable}
          style={[f.option, index > 0 && f.optionDivider, selected && f.optionSelected]}
          onPress={() => c.change('documents', selected ? c.form.documents.filter(code => code !== doc.code) : [...c.form.documents, doc.code])}>
          <DocumentIllustration code={doc.code} size={40} />
          <View style={[s.flex, { gap: 2 }]}>
            <Text style={[f.optionLabel, { flex: 0 }, selected && f.selectedLabel]}>{doc.label}</Text>
            <Text style={fixed || unavailable || (!line && !!offering.intake) ? f.small : f.docPrice}>{fixed ? 'Déjà dans votre dossier' : offering.intake ? line ? proAmount(line.amountMinor, 'USD') : 'Non disponible pour ce véhicule' : query.isFetching && enabled
              ? 'Tarif en cours…' : documentPriceLabel(prices?.items.find(item => item.code === doc.code)?.price)}</Text>
          </View>
          <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={24} color={selected ? '#C34412' : '#8A99A2'} />
        </TouchableOpacity>;
      })}
    </View>
    {pages > 1 && <View style={s.row}>
      <View style={s.flex}><ServiceButton title="Précédents" secondary disabled={!active || c.locked || currentPage === 0} onPress={() => changePage(currentPage - 1)} /></View>
      <Text style={f.small}>{currentPage + 1} / {pages}</Text>
      <View style={s.flex}><ServiceButton title="Suivants" secondary disabled={!active || c.locked || currentPage === pages - 1} onPress={() => changePage(currentPage + 1)} /></View>
    </View>}
    {!offering.documentOptions.length && <Text style={s.text}>Aucun document disponible pour le moment.</Text>}
    {!offering.intake && query.isError && <ServiceButton title="Actualiser les tarifs" secondary disabled={!enabled || query.isFetching || c.locked} onPress={() => { void retry(); }} />}
    {!offering.intake && (!enabled || query.isError) && <Text style={f.small}>Tarifs indisponibles. Vous pouvez demander un devis.</Text>}
    {!!pieces.length && <View>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showPieces }}
        style={f.disclosure} onPress={() => setShowPieces(!showPieces)}>
        <Ionicons name="document-attach-outline" size={18} color="#B34117" />
        <Text style={[f.editLabel, s.flex]}>{offering.intake ? 'Pièces à joindre' : 'Justificatifs à prévoir (indicatif)'} · {pieces.length}</Text>
        <Ionicons name={showPieces ? 'chevron-up' : 'chevron-down'} size={18} color="#B34117" />
      </TouchableOpacity>
      {showPieces && <Text style={s.text}>{pieces.join(' · ')}</Text>}
    </View>}
    <Text style={f.small}>Illustrations indicatives, pas des modèles officiels.</Text>
  </View>;
}
