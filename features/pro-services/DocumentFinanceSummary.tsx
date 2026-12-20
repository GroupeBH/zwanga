import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { ProCase } from '@/types/proServices';
import { documentFinanceState, scheduleLabel } from './documentFinance';
import { DocumentCaseEstimate } from './DocumentCaseEstimate';
import { DocumentCostList } from './DocumentCostList';
import { proAmount } from './model';
import { s } from './ServiceLayout';

export function DocumentFinanceSummary({ item, active, options = [], children }: {
  children?: React.ReactNode;
  item: ProCase; active: boolean; options?: { code: string; label: string }[];
}) {
  const [schedule, setSchedule] = useState(false);
  const [history, setHistory] = useState(false);
  const quote = item.quote;
  const state = documentFinanceState(item);
  const amount = (value: number) => proAmount(value, quote?.currency);
  const payments = (item.ledger ?? []).filter(entry => entry.kind === 'deposit' || entry.kind === 'repayment');
  if (!quote) return ['cancelled', 'rejected'].includes(item.status) ? <View style={{ gap: 8 }}>
    <Text style={s.label}>Demande close · aucun devis accepté</Text>
    <DocumentCostList codes={item.application.documents} options={options} />
  </View> : <DocumentCaseEstimate item={item} active={active} options={options} />;
  const lines = quote.costBreakdown?.documents ?? [];
  const archived = item.status === 'cancelled' && !item.acceptedAt && !item.ledger?.length;
  const costs = <DocumentCostList codes={lines.length ? lines.map(line => line.code) : item.application.documents} options={options}
    prices={Object.fromEntries(lines.map(line => [line.code, amount(line.amountMinor)]))}
    footer={lines.length ? `Frais inclus dans le total : ${amount(quote.costBreakdown!.feesMinor)}`
      : archived ? 'Le prix par document ne figurait pas dans ce devis.'
      : 'Ce devis ne détaille pas les prix par document. Le total et l’échéancier restent ceux du contrat ; demandez le détail au support.'} />;
  if (archived) return <View style={{ gap: 8 }}>
    <Text style={s.label}>{quote.contract ? 'Contrat archivé' : 'Devis archivé'} · {amount(quote.totalMinor)}</Text>
    <Text style={s.text}>Aucun paiement attendu pour cette demande annulée.</Text>
    {children}
    {costs}
  </View>;
  return <View style={{ gap: 12 }}>
    <View style={f.hero}>
      <Text style={s.eyebrow}>{item.acceptedAt ? 'Votre financement' : quote.intake ?
        state.kind === 'obsolete' ? 'Dossier clos' : state.kind === 'expired' ? 'Délai dépassé' : 'Montant du contrat signé' : state.kind === 'obsolete' ? 'Ancien devis · à remplacer' : state.kind === 'expired' ? 'Devis expiré · à renouveler' : quote.contractOffer ? 'Votre devis' : 'Devis à accepter'}</Text>
      <Text style={s.label}>{state.kind === 'deposit' ? 'Apport restant à verser' : state.kind === 'repaying' && state.next ?
        state.overdue ? 'Échéance à régulariser' : 'Prochaine échéance' : state.kind === 'settled' ? 'Entièrement réglé' : 'Coût total des documents et frais'}</Text>
      <Text style={f.amount}>{amount(state.kind === 'deposit' ? state.amount : state.kind === 'repaying' && state.next ? state.next.remainingMinor : state.kind === 'settled' ? 0 : quote.totalMinor)}</Text>
      {state.kind === 'repaying' && state.next && <Text style={s.text}>Au {new Date(state.next.dueDate).toLocaleDateString('fr-FR')} · reste de cette échéance</Text>}
      {state.kind === 'awaiting_funding' && <Text style={s.text}>{quote.intake ? 'Contrat entériné' : 'Devis accepté'} · avance au prestataire en attente. Le remboursement n’a pas encore commencé.</Text>}
      {state.kind === 'deposit' && <Text style={s.text}>Avant le financement. Apport prévu : {amount(quote.depositMinor)}.</Text>}
      {!item.acceptedAt && quote.intake && <Text style={s.text}>{state.kind === 'proposed' ?
        `À entériner au plus tard le ${new Date(quote.validUntil).toLocaleDateString('fr-FR', { timeZone: 'Africa/Kinshasa' })}. Aucun financement avant validation.` :
        'Ce contrat ne peut plus être entériné. Contactez Zwanga pour la suite.'}</Text>}
      {!item.acceptedAt && !quote.intake && <Text style={s.text}>{quote.contractOffer ? 'Aucun financement avant vérification des signatures.' : 'Aucun engagement avant votre acceptation.'} {state.kind === 'proposed' ? `Valable jusqu’au ${new Date(quote.validUntil).toLocaleDateString('fr-FR')}.` : 'Demandez un devis à jour à Zwanga.'}</Text>}
      {!!item.acceptedAt && <Text style={s.text}>Total convenu : {amount(quote.totalMinor)}{state.kind === 'repaying' ? ` · Solde financé restant : ${amount(item.finances.balanceMinor)}` : ''}</Text>}
    </View>
    {children}
    <View style={f.section}>
      <Text style={s.label}>Remboursement · {quote.intake ? '12 mensualités' : scheduleLabel(quote.installments)}</Text>
      {!!quote.installments.length && <Text style={s.text}>{quote.installments.every(line => line.amountMinor === quote.installments[0].amountMinor)
        ? `${amount(quote.installments[0].amountMinor)} par échéance` : `De ${amount(Math.min(...quote.installments.map(line => line.amountMinor)))} à ${amount(Math.max(...quote.installments.map(line => line.amountMinor)))} par échéance`}</Text>}
      <Text style={s.text}>Apport prévu : {amount(quote.depositMinor)} · reste échelonné : {amount(quote.totalMinor - quote.depositMinor)}</Text>
      <Text style={s.label}>Comment rembourser</Text>
      <Text selectable style={s.text}>{quote.repaymentInstructions?.trim() || 'Le mode de versement n’est pas précisé dans ce devis. Contactez Zwanga pour obtenir les consignes avant de payer.'}</Text>
      <Text style={s.text}>Versements validés par Zwanga. Aucun prélèvement automatique sur vos revenus.</Text>
      {!!quote.installments.length && <Disclosure expanded={schedule} title={schedule ? 'Masquer l’échéancier' : 'Voir toutes les échéances'} onPress={() => setSchedule(!schedule)} />}
      {schedule && quote.installments.map((line, index) => {
        const remaining = item.finances.installments.find(entry => entry.dueDate === line.dueDate)?.remainingMinor;
        return <View key={`${line.dueDate}:${index}`} style={f.row}>
          <Text style={[s.text, f.name]}>{new Date(line.dueDate).toLocaleDateString('fr-FR')}</Text>
          <Text style={s.text}>{amount(line.amountMinor)}{item.acceptedAt && remaining !== undefined ? remaining === 0 ? ' · réglée' : ` · reste ${amount(remaining)}` : ''}</Text>
        </View>;
      })}
    </View>
    {!!item.acceptedAt && <View style={f.section}>
      <Text style={s.label}>Versements enregistrés</Text>
      <Text style={s.text}>Apport : {amount(item.finances.depositPaidMinor)} · remboursé : {amount(item.finances.repaidMinor)}</Text>
      {!!payments.length && <Disclosure expanded={history} title={history ? 'Masquer les versements' : `Voir les ${payments.length} versements`} onPress={() => setHistory(!history)} />}
      {history && payments.map(entry => <Text key={entry.id} style={s.text}>
        {new Date(entry.createdAt).toLocaleDateString('fr-FR')} · {entry.kind === 'deposit' ? 'Apport' : 'Remboursement'} · {proAmount(entry.amountMinor, entry.currency)}
      </Text>)}
    </View>}
    {costs}
  </View>;
}

function Disclosure({ expanded, title, onPress }: { expanded: boolean; title: string; onPress: () => void }) {
  return <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={onPress}
    style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[s.text, { color: '#B34117' }]}>{title}</Text></TouchableOpacity>;
}
const f = StyleSheet.create({
  hero: { padding: 16, gap: 5, borderRadius: 18, backgroundColor: '#FFF3EA' },
  amount: { fontSize: 28, fontWeight: '800', color: '#172D3B', flexShrink: 1 },
  section: { gap: 7, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#E3E8EC' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 },
  name: { flexGrow: 1, flexShrink: 1, flexBasis: '55%' },
});
