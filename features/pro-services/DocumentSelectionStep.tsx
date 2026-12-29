import { proAmount } from './model';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import type { ProOffering } from '@/types/proServices';
import type { useProServiceForm } from './useProServiceForm';
import { DocumentIllustration } from './DocumentIllustration';
import { useGetDocumentPricesQuery } from '@/store/api/proServicesApi';
import { displayReadOptions, useDisplayReadsEnabled, useDisplayRefetch } from '@/hooks/useDisplayReads';
import { documentPriceLabel } from './documentPricing';
import { applicationVehicleType, documentVehicleLabel } from './documentVehicleTypes';
import { ServiceButton, s } from './ServiceLayout';
import { f } from './ServiceForm.styles';
import { flow } from './documentFlow.styles';
import { documentPresentation } from './documentPresentation';

const filters = ['Tous', 'Véhicule', 'Conducteur'] as const;
export function DocumentSelectionStep({ controller: c, offering, active = true, forSignature = false }: {
  forSignature?: boolean;
  controller: ReturnType<typeof useProServiceForm>; offering: ProOffering; active?: boolean;
}) {
  const { width, fontScale } = useWindowDimensions();
  const columns = width / fontScale < 340 ? 1 : width / fontScale >= 670 ? 3 : 2;
  const [filter, setFilter] = useState<typeof filters[number]>('Tous');
  const [showPieces, setShowPieces] = useState(false);
  const vehicleType = applicationVehicleType(c.form);
  const enabled = useDisplayReadsEnabled(active);
  const query = useGetDocumentPricesQuery(vehicleType, displayReadOptions(enabled && !offering.intake));
  const retry = useDisplayRefetch(enabled, `document-prices:${vehicleType ?? 'all'}`, query.refetch);
  const prices = enabled && !query.isError && !query.isFetching && query.currentData?.vehicleType === vehicleType &&
    Array.isArray(query.currentData?.items) ? query.currentData : undefined;
  const chosen = c.form.documents.filter(code => !c.fixedDocuments.includes(code));

  const pieces = forSignature && offering.intake
    ? [...new Set(offering.intake.prices.filter(row => row.vehicle === vehicleType && chosen.includes(row.code)).flatMap(row => row.pieces))]
    : [];
  const category = (code: string) => documentPresentation(code).kind === 'licence' ? 'Conducteur' : 'Véhicule';
  const visible = offering.documentOptions.filter(doc => filter === 'Tous' || category(doc.code) === filter);
  const missing = chosen.filter(code => !offering.documentOptions.some(doc => doc.code === code));
  return <View style={{ gap: 10 }}>
    <View style={f.intro}>
      <Text style={f.title}>{c.additionsOnly ? 'Quels documents ajouter ?' : 'Choisissez vos documents'}</Text>
      <Text style={s.text}>{documentVehicleLabel(vehicleType) ?? 'Véhicule non précisé'} · {offering.intake ? 'prix publiés hors frais' : 'tarifs indicatifs hors financement'}</Text>
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 }}>
      {filters.map(label => {
        const count = offering.documentOptions.filter(doc => label === 'Tous' || category(doc.code) === label).length;
        if (!count) return null;
        return <TouchableOpacity key={label} accessibilityRole="tab" accessibilityState={{ selected: filter === label }}
          disabled={!active || c.locked} onPress={() => setFilter(label)}
          style={{ minHeight: 44, justifyContent: 'center', borderBottomWidth: 2,
            borderBottomColor: filter === label ? flow.accent : 'transparent' }}>
          <Text style={[f.docPrice, { color: filter === label ? flow.accentText : flow.muted }]}>{label} · {count}</Text>
        </TouchableOpacity>;
      })}
    </View>
    {!!pieces.length && <View>
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showPieces }}
        style={f.disclosure} onPress={() => setShowPieces(!showPieces)}>
        <Ionicons name="document-attach-outline" size={18} color="#B34117" />
        <Text style={[f.editLabel, s.flex]}>Pièces à joindre · {pieces.length}</Text>
        <Ionicons name={showPieces ? 'chevron-up' : 'chevron-down'} size={18} color="#B34117" />
      </TouchableOpacity>
      {showPieces && <Text style={s.text}>{pieces.join(' · ')}</Text>}
    </View>}
    {missing.map(code => <ServiceButton secondary key={code} title={`Retirer le document indisponible · ${code}`}
      disabled={!active || c.locked} onPress={() => c.change('documents', c.form.documents.filter(id => id !== code))} />)}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 10, justifyContent: 'space-between' }}>
      {visible.map(doc => {
        const publishedPrices = offering.intake?.prices;
        const line = Array.isArray(publishedPrices)
          ? publishedPrices.find(row => row?.code === doc.code && row.vehicle === vehicleType) : undefined;
        const selected = c.form.documents.includes(doc.code);
        const fixed = c.fixedDocuments.includes(doc.code);
        const unavailable = !!offering.intake && !line && !selected;
        const disabled = !active || c.locked || fixed || unavailable;
        const label = fixed ? 'Déjà au dossier' : offering.intake ? line ? proAmount(line.amountMinor, 'USD')
          : 'Tarif indisponible' : query.isFetching && enabled ? 'Tarif en cours…'
          : documentPriceLabel(prices?.items.find(item => item.code === doc.code)?.price);
        return <TouchableOpacity key={doc.code} accessibilityRole="checkbox" accessibilityLabel={doc.label}
          accessibilityValue={{ text: label }} accessibilityState={{ checked: selected, disabled }} disabled={disabled}
          style={{ width: columns === 1 ? '100%' : columns === 2 ? '48%' : '32%', padding: 11, gap: 5,
            borderRadius: 14, borderWidth: 1, borderColor: selected ? flow.accent : flow.line,
            backgroundColor: selected ? flow.tint : unavailable ? '#F5F7F8' : '#fff' }}
          onPress={() => { if (!disabled) c.change('documents', selected ? c.form.documents.filter(code => code !== doc.code) : [...c.form.documents, doc.code]); }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <DocumentIllustration code={doc.code} size={42} />
            <Ionicons name={fixed ? 'lock-closed-outline' : selected ? 'checkbox' : 'square-outline'} size={23} color={selected ? flow.accentText : flow.muted} />
          </View>
          <Text style={[f.optionLabel, { flex: 0 }, selected && f.selectedLabel]}>{doc.label}</Text>
          <Text style={[fixed || unavailable ? f.small : f.docPrice, { marginTop: 'auto' }]}>{label}</Text>
        </TouchableOpacity>;
      })}
    </View>
    {!offering.documentOptions.length && <Text style={s.text}>Aucun document disponible pour le moment.</Text>}
    {!offering.intake && query.isError && <ServiceButton title="Actualiser les tarifs" secondary disabled={!enabled || query.isFetching || c.locked} onPress={() => { void retry(); }} />}
    {!offering.intake && (!enabled || query.isError) && <Text style={f.small}>Tarifs indisponibles. Vous pouvez demander un devis.</Text>}
    <Text style={f.small}>Illustrations indicatives, pas des modèles officiels.</Text>
  </View>;
}
