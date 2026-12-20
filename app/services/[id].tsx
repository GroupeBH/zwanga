import { DocumentAppointment } from '@/features/pro-services/DocumentAppointment';
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams, type Href } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import {
  ServiceLayout,
  ServiceButton,
  s,
} from "@/features/pro-services/ServiceLayout";
import {
  documentStates,
  proAmount,
  proError,
  serviceNames,
  statusNames,
} from "@/features/pro-services/model";
import {
  useGetProCaseQuery,
  useAcceptProQuoteMutation,
  useCancelProCaseMutation,
  useGetProOfferingsQuery,
} from "@/store/api/proServicesApi";
import { useScreenIsActive } from "@/hooks/useAppIsActive";
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { DocumentCaseNews, RequestedDocuments } from '@/features/pro-services/DocumentCaseProgress';
import { DocumentCaseOverview } from '@/features/pro-services/DocumentCaseOverview';
import { DocumentPackSummary } from '@/features/pro-services/DocumentPackSummary';
import { applicationVehicleType, documentVehicleLabel } from '@/features/pro-services/documentVehicleTypes';
import { DocumentFinanceSummary } from '@/features/pro-services/DocumentFinanceSummary';
import { DocumentSupportLink } from '@/features/pro-services/DocumentSupportLink';
import { CaseDisclosure } from '@/features/pro-services/CaseDisclosure';
import { documentNews } from '@/features/pro-services/documentPresentation';
import type { ProCase } from '@/types/proServices';

function RequestDetails({ item }: { item: ProCase }) {
  return <>
    <Text style={s.text}>{item.application.fullName} · {item.application.phone}</Text>
    {!!applicationVehicleType(item.application) && <Text style={s.text}>
      Type de véhicule : {documentVehicleLabel(applicationVehicleType(item.application))}
    </Text>}
    {!!item.application.vehicleDescription && <Text style={s.text}>
      {item.application.vehicleDescription} {item.application.plate}
    </Text>}
    {!!item.application.description && <Text style={s.text}>{item.application.description}</Text>}
  </>;
}

// A contract still awaiting consent always stays open; an older one is folded away.
function CaseContract({ collapsed, version, children }: React.PropsWithChildren<{ collapsed: boolean; version: number }>) {
  return collapsed ? <CaseDisclosure title={`Devis · version ${version}`} icon="document-text-outline">{children}</CaseDisclosure>
    : <>{children}</>;
}

export default function ServiceCaseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const active = useScreenIsActive();
  const enabled = useDisplayReadsEnabled(active);
  // Only the visible, connected tracking screen refreshes. Nothing polls globally.
  const result = useGetProCaseQuery(id, displayReadOptions(!!id && enabled, 30000));
  const catalogue = useGetProOfferingsQuery(undefined, { skip: !enabled });
  const [accept, accepting] = useAcceptProQuoteMutation();
  const [cancel, cancelling] = useCancelProCaseMutation();
  const [consent, setConsent] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState("");
  const item = result.currentData?.id === id ? result.currentData : undefined,
    quote = item?.quote;
  const busy = accepting.isLoading || cancelling.isLoading;
  const actionInFlight = useRef(false);
  const completedAction = useRef("");
  const mounted = useRef(true);
  const canAct = !!item && item.id === id && enabled && !result.isError &&
    !result.isLoading && !result.isFetching && !busy;
  const current = useRef({ id, version: quote?.version, canAct });
  current.current = { id, version: quote?.version, canAct };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    setConsent(false);
    setConfirmCancel(false);
  }, [id, quote?.version]);
  const action = async (kind: "accept" | "cancel") => {
    const key = `${id}:${quote?.version}:${kind}`;
    const isCurrent = () => mounted.current && current.current.id === id && current.current.version === quote?.version;
    if (!canAct || !current.current.canAct || !isCurrent() || actionInFlight.current ||
      completedAction.current === key || !item) return;
    if (kind === "accept" && (!quote || !consent || quote.contractOffer)) return;
    actionInFlight.current = true;
    setError("");
    try {
      if (kind === "accept" && quote && consent)
        await accept({
          id,
          quoteVersion: quote.version,
          consent: true,
        }).unwrap();
      else if (kind === "cancel") await cancel(id).unwrap();
      completedAction.current = key;
      if (isCurrent()) {
        setConsent(false);
        setConfirmCancel(false);
      }
    } catch (reason) {
      if (isCurrent()) setError(proError(reason));
    } finally {
      actionInFlight.current = false;
    }
  };
  return (
    <ServiceLayout title={item?.serviceCode === 'documents' ? 'Suivi de ma demande' : 'Mon dossier'} headerActions={
      <View style={s.row}>
      <DocumentSupportLink compact />
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Actualiser le dossier"
        accessibilityState={{ disabled: !enabled || result.isFetching, busy: result.isFetching }}
        disabled={!enabled || result.isFetching} style={s.back} onPress={() => { if (enabled) void result.refetch(); }}>
        {result.isFetching ? <ActivityIndicator /> : <Ionicons name="refresh-outline" size={23} color="#172D3B" />}
      </TouchableOpacity>
      </View>
    }>
      {result.isLoading && <ActivityIndicator />}
      {result.isError && <Text style={s.error}>{proError(result.error)}</Text>}
      {active && !enabled && <Text style={s.text}>Hors connexion · dernier état connu. Les actions reprendront à la reconnexion.</Text>}
      {item && (
        <>
          {item.serviceCode === 'documents' ? <DocumentCaseOverview key={item.id} item={item} canAct={canAct}
            onEdit={() => { if (current.current.canAct && current.current.id === item.id) router.push(`/services/edit?id=${item.id}` as Href); }} /> : <>
            <Text style={s.eyebrow}>{statusNames[item.status]}</Text>
            <Text style={s.title}>{serviceNames[item.serviceCode]}</Text>
          <Text selectable style={s.badge}>Référence : {item.id}</Text>
          {item.canEdit && <ServiceButton title={item.editMode === 'add_documents' ? 'Ajouter un document' : item.status === 'needs_info' ? 'Compléter ma demande' : 'Modifier ma demande'} secondary
            disabled={!canAct}
            onPress={() => router.push(`/services/edit?id=${item.id}` as Href)} />}
          {!!item.customerMessage && (
            <View style={s.notice}>
              <Text style={s.label}>Message de l’équipe</Text>
              <Text style={s.text}>{item.customerMessage}</Text>
            </View>
          )}
          </>}
          {item.serviceCode === 'documents' && item.status === 'cancelled' && (item.currentDocumentId || item.canCreateNew) && (
            <ServiceButton title={item.currentDocumentId ? 'Voir le dossier en cours' : 'Créer une nouvelle demande'}
              disabled={!canAct} onPress={() => {
                if (!canAct || !current.current.canAct || current.current.id !== item.id) return;
                router.push((item.currentDocumentId ? `/services/${item.currentDocumentId}` : '/services/new?service=documents') as Href);
              }} />
          )}
          {item.serviceCode === 'documents' && <DocumentFinanceSummary key={`${item.id}:${quote?.version ?? 0}`} item={item} active={enabled}
            options={catalogue.data?.find(service => service.code === 'documents')?.documentOptions}>
            {quote?.contractOffer && <View style={{ gap: 8 }}>
              {item.status !== 'cancelled' && <Text style={s.text}>{quote.contract?.verified
                ? `Signatures vérifiées · signé le ${quote.contract.verified.signedOn.split('-').reverse().join('/')}`
                : item.blockedByCommitment ? 'Votre signature est enregistrée. La validation reste en attente.'
                : quote.intake && item.awaitingSignatures ? quote.intake.appointment ? 'Contrat signé · rendez-vous avec Zwanga' : 'Contrat signé. Zwanga vous proposera un rendez-vous à ' + quote.contractOffer.city + '.'
                : item.awaitingSignatures ? `Accord enregistré. Signez les deux exemplaires avec Zwanga à ${quote.contractOffer.city}.`
                : item.canAccept ? 'Vérifiez vos informations et les montants avant de donner votre accord de principe.'
                : 'Projet indisponible. Contactez l’équipe pour la suite.'}</Text>}
              {quote.intake && <DocumentAppointment key={quote.intake.appointment?.id} item={item} active={canAct} />}
              {(item.canAccept || quote.contract) && <ServiceButton secondary={!!quote.contract} disabled={!canAct}
                title={quote.contract ? 'Relire mon contrat' : 'Préparer mon contrat'}
                onPress={() => { if (current.current.canAct && current.current.id === id)
                  router.push(`/services/document-contract?id=${encodeURIComponent(id)}` as Href); }} />}
            </View>}
          </DocumentFinanceSummary>}
          {item.application.relatedDocumentCaseId && <ServiceButton secondary title="Voir le dossier initial"
            disabled={!canAct} onPress={() => {
              if (current.current.canAct) router.push(`/services/${item.application.relatedDocumentCaseId}` as Href);
            }} />}
          {item.serviceCode !== 'documents' && <View style={s.section}>
            <Text style={s.label}>Votre demande</Text>
            <RequestDetails item={item} />
            <RequestedDocuments codes={item.application.documents}
              options={catalogue.data?.find(service => service.code === item.serviceCode)?.documentOptions} />
          </View>}
          {quote && !quote.contractOffer ? (
            <>
              <CaseContract collapsed={item.serviceCode === 'documents' && item.status !== 'quoted'} version={quote.version}>
              <View style={s.section}>
                {(item.serviceCode !== 'documents' || item.status === 'quoted') && <Text style={s.heading}>Devis · version {quote.version}</Text>}
                {!item.acceptedAt && item.status !== 'quoted' && <Text style={s.error}>Ancien devis : une nouvelle proposition est nécessaire après modification du dossier.</Text>}
                <Text style={s.text}>{quote.description}</Text>
                <Text style={s.text}>Prestataire : {quote.providerName}</Text>
                {item.serviceCode !== 'documents' && <><Text style={s.label}>
                  Total : {proAmount(quote.totalMinor, quote.currency)}
                </Text>
                <Text style={s.text}>
                  Apport : {proAmount(quote.depositMinor, quote.currency)}
                </Text>
                <Text style={s.text}>
                  Avance prévue :{" "}
                  {proAmount(
                    quote.totalMinor - quote.depositMinor,
                    quote.currency,
                  )}
                </Text>
                <Text style={s.text}>
                  Valable jusqu’au{" "}
                  {new Date(quote.validUntil).toLocaleDateString("fr-FR")}
                </Text>
                {quote.installments.map((line, i) => (
                  <Text key={i} style={s.text}>
                    {new Date(line.dueDate).toLocaleDateString("fr-FR")} —{" "}
                    {proAmount(line.amountMinor, quote.currency)}
                  </Text>
                ))}</>}
              </View>
              {!!quote.retainedDocuments.length && (
                <View style={s.notice}>
                  <Text style={s.label}>Originaux prévus au contrat</Text>
                  {quote.retainedDocuments.map((doc) => (
                    <Text key={doc.code} style={s.text}>
                      {doc.label}
                    </Text>
                  ))}
                  <Text style={s.text}>
                    La remise se fera contre reçu. La garde ne remplace pas une
                    garantie juridiquement constituée.
                  </Text>
                </View>
              )}
              {quote.terms && (
                <View style={s.terms}>
                  <Text style={s.label}>
                    Conditions · {quote.terms.version}
                  </Text>
                  <Text selectable style={s.text}>
                    {quote.terms.text}
                  </Text>
                </View>
              )}
              </CaseContract>
              {item.status === "quoted" &&
                (item.canAccept ? (
                  <>
                    <TouchableOpacity
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: consent }}
                      style={s.option}
                      disabled={!canAct}
                      onPress={() => setConsent(!consent)}
                    >
                      <Ionicons
                        name={consent ? "checkbox" : "square-outline"}
                        size={24}
                        color="#D84D16"
                      />
                      <Text style={[s.text, s.flex]}>
                        J’ai lu et j’accepte ce devis, son échéancier et ses
                        conditions, y compris les originaux expressément
                        indiqués.
                      </Text>
                    </TouchableOpacity>
                    <ServiceButton
                      title="Accepter ce devis"
                      busy={accepting.isLoading}
                      disabled={!consent || !canAct}
                      onPress={() => action("accept")}
                    />
                  </>
                ) : (
                  <View style={s.notice}>
                    <Text style={s.label}>Acceptation indisponible</Text>
                    <Text style={s.text}>
                      Le contrat validé ou un devis à jour est nécessaire. Aucun
                      engagement financier n’a été créé.
                    </Text>
                  </View>
                ))}
            </>
          ) : item.serviceCode !== 'documents' && ['submitted', 'reviewing'].includes(item.status) ? (
            <Text style={s.text}>
              L’équipe étudie votre dossier. Vous recevrez un devis ici avant
              tout engagement.
            </Text>
          ) : null}
          {item.serviceCode === 'documents' && <CaseDisclosure title="Mes informations" icon="person-outline">
            <RequestDetails item={item} />
            <Text selectable style={s.text}>Référence : {item.id}</Text>
            {Number.isFinite(Date.parse(item.updatedAt)) && <Text style={s.text}>
              Mis à jour le {new Date(item.updatedAt).toLocaleString('fr-FR')}
            </Text>}
            {item.application.documentPackEstimate && <DocumentPackSummary pack={item.application.documentPackEstimate} historical />}
          </CaseDisclosure>}
          {item.serviceCode === 'documents' && documentNews(item.events).length > 0 && <CaseDisclosure title="Dernières nouvelles" icon="time-outline">
            <DocumentCaseNews events={item.events} />
          </CaseDisclosure>}
          {item.acceptedAt && item.serviceCode !== 'documents' && (
            <View style={s.section}>
              <Text style={s.heading}>Financement</Text>
              <Text style={s.text}>
                Apport enregistré :{" "}
                {proAmount(item.finances.depositPaidMinor, quote?.currency)}
              </Text>
              <Text style={s.text}>
                Avance versée au prestataire :{" "}
                {proAmount(item.finances.fundedMinor, quote?.currency)}
              </Text>
              <Text style={s.text}>
                Remboursé :{" "}
                {proAmount(item.finances.repaidMinor, quote?.currency)}
              </Text>
              <Text style={s.label}>
                Solde dû :{" "}
                {proAmount(item.finances.balanceMinor, quote?.currency)}
              </Text>
              {!item.finances.fundedMinor && (
                <Text style={s.text}>
                  L’avance n’est pas encore enregistrée comme versée.
                </Text>
              )}
              <Text style={s.text}>
                Les versements sont vérifiés par l’équipe. Ce suivi ne déclenche
                aucun prélèvement sur vos revenus.
              </Text>
            </View>
          )}
          {!!item.documents.length && (
            <View style={s.section}>
              <Text style={s.heading}>Vos originaux</Text>
              {item.documents.map((doc) => (
                <View key={doc.id} style={{ gap: 4 }}>
                  <Text style={s.label}>{doc.label}</Text>
                  <Text style={s.text}>{documentStates[doc.status]}</Text>
                  {!!doc.receipt && (
                    <Text style={s.text}>Reçu de garde : {doc.receipt}</Text>
                  )}
                  {!!doc.returnReceipt && (
                    <Text style={s.text}>
                      Reçu de restitution : {doc.returnReceipt}
                    </Text>
                  )}
                </View>
              ))}
            </View>
          )}
          {!!error && (
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          )}
          {["submitted", "reviewing", "needs_info", "quoted"].includes(
            item.status,
          ) && (
            <>
              {confirmCancel && (
                <Text style={s.error}>
                  Voulez-vous annuler cette demande ? Aucun financement n’a
                  encore été engagé.
                </Text>
              )}
              <ServiceButton
                secondary
                title={
                  confirmCancel
                    ? "Confirmer l’annulation"
                    : "Annuler ma demande"
                }
                busy={cancelling.isLoading}
                disabled={!canAct}
                onPress={() =>
                  confirmCancel ? action("cancel") : setConfirmCancel(true)
                }
              />
              {confirmCancel && (
                <ServiceButton
                  secondary
                  title="Conserver ma demande"
                  onPress={() => setConfirmCancel(false)}
                />
              )}
            </>
          )}
        </>
      )}
    </ServiceLayout>
  );
}
