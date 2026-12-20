import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useGetProCaseQuery, useAcceptProQuoteMutation, usePreviewDocumentContractMutation } from '@/store/api/proServicesApi';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { displayReadOptions, useDisplayReadsEnabled } from '@/hooks/useDisplayReads';
import { ServiceLayout, ServiceButton, s } from '@/features/pro-services/ServiceLayout';
import { DocumentSupportLink } from '@/features/pro-services/DocumentSupportLink';
import { contractFields } from '@/features/pro-services/contractFields';
import { readableContract } from '@/features/pro-services/documentIntake';
import { initialProfile, prepareProfile } from '@/features/pro-services/documentContract';
import { proError } from '@/features/pro-services/model';
import type { ContractProfile, DocumentContractPreview, ProCase } from '@/types/proServices';

const exit = () => router.canGoBack() ? router.back() : router.replace('/services');

export default function ContractScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const active = useDisplayReadsEnabled(useScreenIsActive());
  const query = useGetProCaseQuery(id, displayReadOptions(!!id && active, 30000));
  const item = query.currentData;
  if (!item || item.id !== id || !item.quote?.contractOffer || item.serviceCode !== 'documents')
    return <ServiceLayout title="Mon contrat">
      {query.isLoading ? <ActivityIndicator /> : <Text style={s.error}>Projet indisponible. Actualisez votre dossier.</Text>}
      <ServiceButton title="Retour au suivi" secondary onPress={exit} />
    </ServiceLayout>;
  return <ContractSteps key={`${id}:${item.quote.version}:${item.quote.contract?.digest ?? 'draft'}`}
    item={item} ready={active && !query.isError && !query.isFetching} unavailable={!active || query.isError}
    refresh={() => { if (active) void query.refetch(); }} />;
}

export function ContractSteps({ item, ready, unavailable, refresh }: {
  item: ProCase; ready: boolean; unavailable: boolean; refresh: () => void;
}) {
  const quote = item.quote!, stored = quote.contract;
  const [draft, setDraft] = useState(() => initialProfile(item.application));
  const [step, setStep] = useState(stored ? 2 : 0);
  const [review, setReview] = useState<{ preview: DocumentContractPreview; profile: ContractProfile }>();
  const [identity, setIdentity] = useState(false), [mandate, setMandate] = useState(false);
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const [preview] = usePreviewDocumentContractMutation(), [accept] = useAcceptProQuoteMutation();
  const scroll = useRef<ScrollView>(null);
  const mounted = useRef(true), lock = useRef(false);
  const eligible = stored == null && !done && item.canAccept && item.status === 'quoted' && Date.parse(quote.validUntil) > Date.now();
  const current = useRef({ ready, draft, step, review, identity, mandate });
  current.current = { ready: ready && eligible, draft, step, review, identity, mandate };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { Keyboard.dismiss(); scroll.current?.scrollTo({ y: 0, animated: false }); }, [step, done]);
  const document = stored ?? review?.preview;
  const advance = async () => {
    const latest = current.current;
    if (!mounted.current || lock.current || !eligible || !latest.ready || latest.draft !== draft || latest.step !== step ||
        latest.review !== review || Date.parse(quote.validUntil) <= Date.now()) return;
    setMessage('');
    const result = prepareProfile(draft, step === 0);
    if (!result.profile) { setMessage(result.error); return; }
    if (step === 0) { setStep(1); return; }
    if (step === 2 && (!readableContract(review?.preview) || !latest.identity || !latest.mandate)) return;
    lock.current = true; setBusy(true);
    let completed = false;
    const key = { id: item.id, quoteVersion: quote.version };
    try {
      if (step === 1) {
        const response = await preview({ ...key, profile: result.profile }).unwrap();
        if (!mounted.current) return;
        if (!readableContract(response)) {
          setMessage('Projet incomplet. Actualisez le dossier.'); return;
        }
        setReview({ profile: result.profile, preview: response });
        setIdentity(false); setMandate(false); setStep(2);
      } else if (review) {
        await accept({ ...key, consent: true, agreement: { digest: review.preview.digest,
          profile: review.profile, informationConfirmed: true, mandateReviewed: true } }).unwrap();
        completed = true;
        if (mounted.current) setDone(true);
      }
    } catch (error) {
      if (mounted.current) { setMessage(proError(error)); refresh(); }
    } finally {
      if (mounted.current) { lock.current = completed; setBusy(false); }
    }
  };
  const back = () => {
    if (stored || done || !eligible || !step) return exit();
    if (lock.current) return;
    setReview(undefined); setMessage(''); setIdentity(false); setMandate(false); setStep(step - 1);
  };
  const check = (checked: boolean, onChange: (value: boolean) => void, label: string) =>
    <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked, disabled: busy }} disabled={busy}
      style={s.option} onPress={() => onChange(!checked)}>
      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={24} color="#B33D10" />
      <Text style={[s.text, s.flex]}>{label}</Text>
    </TouchableOpacity>;
  const validationError = !!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>;
  if (document != null && !readableContract(document)) {
    return <ServiceLayout title="Mon contrat" onBack={exit}>
      <Text accessibilityRole="alert" style={s.error}>Contrat incomplet. Actualisez votre dossier.</Text>
      <ServiceButton title="Actualiser le dossier" onPress={refresh} />
      <ServiceButton title="Retour au suivi" secondary onPress={exit} />
    </ServiceLayout>;
  }
  return <ServiceLayout title="Mon contrat" compact onBack={back} scrollRef={scroll} headerActions={<DocumentSupportLink compact />}
    footer={eligible && step < 2 ? <>
      {validationError}
      <ServiceButton title={step === 0 ? 'Continuer' : 'Voir le projet de contrat'}
        disabled={!ready} busy={busy} onPress={advance} />
    </> : undefined}>
    {unavailable && !stored && !done && <>
      <Text accessibilityRole="alert" style={s.error}>Connexion requise pour valider.</Text>
      <ServiceButton title="Actualiser le dossier" secondary onPress={refresh} />
    </>}
    {done ? <><Text style={s.heading}>Accord de principe enregistré</Text>
      <Text style={s.text}>Contactez Zwanga pour signer les deux exemplaires papier.</Text>
      <ServiceButton title="Retour au suivi" onPress={exit} /></> :
    !eligible && !stored ? <><Text style={s.text}>Ce projet n’est plus disponible. Consultez votre dossier.</Text>
      <ServiceButton title="Retour au suivi" onPress={exit} /></> : <>
      {!stored && <Text style={s.eyebrow}>Étape {step + 1} sur 3 · {['Identité', 'Véhicule', 'Relecture'][step]}</Text>}
      {contractFields(item.application, step, busy, draft, setDraft, setMessage)}
      {document && <>
        <View style={s.notice}>
          <Text style={s.label}>{stored?.verified ? 'Signatures vérifiées' : stored ? item.awaitingSignatures ? quote.intake ? 'Signé · à entériner' : 'À signer sur papier' : 'Ancien projet' : 'Projet à vérifier'}</Text>
          <Text selectable style={s.text}>{quote.intake ? 'Contrat' : 'Devis'} n° {quote.version} · Réf. {document.digest.slice(-8)}</Text>
          {quote.intake && <Text style={s.text}>Signé par {quote.intake.signedName} · {quote.intake.mention}</Text>}
          {stored && <Text style={s.text}>{quote.intake ? 'Signé le' : 'Accord du'} {new Date(stored.approvedAt).toLocaleString('fr-FR')}</Text>}
          {item.awaitingSignatures && <Text style={s.text}>Vérifiez la référence sur les deux exemplaires avant de signer. Gardez votre original.</Text>}
        </View>
        {document.sections.map(({ title, body }, index) => <View key={index} style={{ gap: 6 }}>
          <Text style={s.label} accessibilityRole="header">{title}</Text>
          <Text style={s.text} selectable>{body.trimEnd()}</Text>
        </View>)}
        {!stored && <>
          <Text style={s.label}>Mon accord de principe</Text>
          <Text style={s.text}>Il reste à signer sur papier avec Zwanga. Aucun paiement ne sera lancé ici.</Text>
          {check(identity, setIdentity, 'Je confirme mon identité, mon véhicule et la liste des documents.')}
          {check(mandate, setMandate, 'J’ai lu et j’approuve le mandat, le prix, les échéances et les conditions du projet.')}
        </>}
      </>}
      {step === 2 && validationError}
      {!stored && step === 2 && <ServiceButton title="Donner mon accord de principe"
        disabled={!ready || !identity || !mandate || !review} busy={busy} onPress={advance} />}
      {(stored || step === 2) && <ServiceButton title={stored ? 'Retour au suivi' : 'Corriger mes informations'} secondary disabled={busy} onPress={back} />}
    </>}
  </ServiceLayout>;
}
