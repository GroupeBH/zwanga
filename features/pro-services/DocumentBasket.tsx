import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { ProApplication, ProOffering } from '@/types/proServices';
import { applicationVehicleType } from './documentVehicleTypes';
import { documentPriceLabel } from './documentPricing';
import { estimatedMonthly } from './documentFinance';
import { priceSelection } from './documentIntake';
import { useDocumentEstimate } from './useDocumentEstimate';
import { proAmount } from './model';
import { d } from './documentFlow.styles';

export function DocumentBasket({ application, policy, active, indicative = false }: {
  indicative?: boolean;
  application: ProApplication; policy?: ProOffering['intake']; active: boolean;
}) {
  if (!application.documents.length) return null;
  if (!policy) return <Indicative application={application} active={active} />;
  const price = priceSelection(policy, application, !indicative);
  if (!price) return <Text accessibilityRole="alert" style={d.error}>{indicative ? 'Vérifiez les tarifs de votre sélection.' : 'Vérifiez les tarifs et le nombre de pièces de votre sélection.'}</Text>;
  const monthly = documentPriceLabel({ minMinor: Math.floor(price.total / 12), maxMinor: Math.ceil(price.total / 12) });
  return <Summary total={proAmount(price.total, 'USD')} monthly={monthly} indicative={indicative} />;
}

function Indicative({ application, active }: { application: ProApplication; active: boolean }) {
  const scope = JSON.stringify([applicationVehicleType(application), application.documents]);
  const [settled, setSettled] = useState('');
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setSettled(scope), 300);
    return () => clearTimeout(timer);
  }, [scope, active]);
  const { estimate, fetching } = useDocumentEstimate({ documents: application.documents, fixedDocuments: [],
    additionsOnly: false, active: active && scope === settled, vehicleType: applicationVehicleType(application) });
  const monthly = estimate && estimatedMonthly(estimate);
  if (monthly && estimate?.financedTotal) return <Summary total={documentPriceLabel(estimate.financedTotal)}
    monthly={documentPriceLabel(monthly)} indicative />;
  return <Text style={d.small} accessibilityLiveRegion="polite">
    {active && (scope !== settled || fetching) ? 'Calcul de l’estimation…'
      : estimate?.knownDocuments ? `Hors frais · ${documentPriceLabel(estimate.knownDocuments)} · total sur devis`
      : 'Montant à confirmer sur devis'}
  </Text>;
}

function Summary({ total, monthly, indicative }: { total: string; monthly: string; indicative?: boolean }) {
  return <View accessible accessibilityLiveRegion="polite" style={d.progressHead}>
    <Text style={d.label}>{indicative ? 'Estimation' : 'Total'} · {total}</Text>
    <Text style={d.progressStep}>{monthly} / mois × 12</Text>
  </View>;
}
