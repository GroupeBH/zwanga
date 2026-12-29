import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, Keyboard, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { router, type Href } from 'expo-router';
import { usePreviewIntakeMutation, useSignIntakeMutation } from '@/store/api/proServicesApi';
import type { ProOffering, IntakeRevision, IntakeOptions, ProApplication, DocumentContractPreview, ContractProfile } from '@/types/proServices';
import { ServiceButton, ServiceLayout, s } from './ServiceLayout';
import { contractFields } from './contractFields';
import { initialProfile, prepareProfile, vehicleError } from './documentContract';
import { matchesSigner, priceSelection, readableContract } from './documentIntake';
import { DocumentSupportLink } from './DocumentSupportLink';
import { canTryDocumentSignature, exampleProfile, suggestedPieces } from './documentDraft';
import { DocumentEstimateReview } from './DocumentEstimateReview';
import { d, flow } from './documentFlow.styles';
import { DocumentFlowProgress } from './DocumentFlowProgress';
import { proError } from './model';
import { discardDocumentPhoto as discard, prepareDocumentPhoto } from './documentPhoto';

import { IntakeReview } from './IntakeReview';
import type { useDocumentAutosave } from './useDocumentAutosave';

type Trial = { options: ProOffering['documentOptions']; additionsOnly: boolean; onComplete: () => void };
type Props = { application: ProApplication; active: boolean; onBack: () => void;
  steps: string[]; options?: ProOffering['documentOptions']; contact?: (busy: boolean) => React.ReactNode;
  autosave?: ReturnType<typeof useDocumentAutosave>; invalidContact?: boolean; consent?: boolean; open?: boolean;
} & (
  | { policy: IntakeOptions; revision?: IntakeRevision; onSaved: (id: string) => void; trial?: never }
  | { trial: Trial; policy?: never; revision?: never; onSaved?: never }
);
type Draft = { revision?: IntakeRevision; submissionKey: string; application: ProApplication; profile: ContractProfile; version: string; contactConsent: true };

export function SignedDocumentRequest({ revision, application, policy, active, onSaved, onBack, trial,
  steps, options, contact, autosave, invalidContact, consent, open }: Props) {
  const [key] = useState(() => randomUUID());
  const [draft, setDraft] = useState(() => trial && canTryDocumentSignature()
    ? exampleProfile(application) : autosave?.profile ?? initialProfile(application));
  const saveProfile = autosave?.setProfile;
  useEffect(() => { if (!trial) saveProfile?.(draft); }, [draft, saveProfile, trial]);
  const [expanded, setExpanded] = useState<number | null>(() => !prepareProfile(draft, true).profile ? 0 : vehicleError(draft) ? 1 : null);
  const [photos, setPhotos] = useState(() => new Map(autosave?.files.current));
  const [expandedPhoto, setExpandedPhoto] = useState<string>();
  const localFiles = useRef(new Map<string, string>());
  const generated = autosave?.files ?? localFiles;
  const [preview, setPreview] = useState<{ text: DocumentContractPreview; draft: Draft }>();
  const [name, setName] = useState(''), [mention, setMention] = useState('');
  const [step, setStep] = useState(2);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [changedId, setChangedId] = useState<string>();
  const [read] = usePreviewIntakeMutation(), [submit] = useSignIntakeMutation();
  const scroll = useRef<ScrollView>(null);
  const alive = useRef(true), lock = useRef(false), current = useRef({ active, step, preview, name, mention });
  const pending = useRef<string | null>(null);
  current.current = { active, step, preview, name, mention };
  const labels = trial ? suggestedPieces(application.documents) : priceSelection(policy, application)?.pieces ?? [];
  const complete = labels.length > 0 && labels.every(label => !!photos.get(label));
  const identityOk = !!prepareProfile(draft, true).profile;
  const vehicleOk = !vehicleError(draft);
  const contactOk = !!trial || (!!open && !!consent && !invalidContact);
  const ready = complete && identityOk && vehicleOk && contactOk;
  const valid = matchesSigner(name, application.fullName, mention);
  // Field-level hints reuse the exact server rule instead of a looser local copy.
  const nameOk = matchesSigner(name, application.fullName, 'Lu et approuvé');
  const mentionOk = matchesSigner(application.fullName, application.fullName, mention);
  const added = labels.filter(label => photos.get(label)).length;
  const reopen = () => {
    if (changedId && current.current.active && !lock.current)
      router.replace(`/services/${encodeURIComponent(changedId)}` as Href);
  };
  const back = () => {
    if (lock.current || pending.current) return;
    if (changedId) return reopen();
    if (step === 2) { onBack(); return; }
    setStep(2); setMessage(''); setName(''); setMention(''); setPreview(undefined);
  };
  useEffect(() => {
    const files = localFiles.current;
    alive.current = true;
    return () => {
      alive.current = false;
      files.forEach(uri => void discard(uri));
      files.clear();
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  });
  useEffect(() => { Keyboard.dismiss(); scroll.current?.scrollTo({ y: 0, animated: false }); }, [step]);
  const pick = async (label: string, camera: boolean) => {
    if (lock.current || !current.current.active || current.current.step !== 2 || (trial && !canTryDocumentSignature())) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      const picker = await import('expo-image-picker');
      if (camera && !(await picker.requestCameraPermissionsAsync()).granted) {
        setMessage('Autorisez la caméra ou choisissez une photo.'); return;
      }
      // At quality 1 the Android picker copies the source without first recompressing a full bitmap.
      if (!alive.current) return;
      const result = await (camera ? picker.launchCameraAsync : picker.launchImageLibraryAsync)({ mediaTypes: 'images', quality: 1 });
      if (result.canceled || !alive.current) return;
      const uri = await prepareDocumentPhoto(result.assets[0].uri, undefined, () => alive.current);
      if (!alive.current) { if (uri) void discard(uri); return; }
      if (!uri) { setMessage('Photo trop lourde. Choisissez une autre photo pour cette pièce.'); return; }
      const previous = generated.current.get(label);
      generated.current.set(label, uri);
      setPhotos(new Map(generated.current));
      setExpandedPhoto(undefined);
      if (previous && previous !== uri) void discard(previous);
    } catch { if (alive.current) setMessage('Photo illisible. Choisissez une autre image.'); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  };
  const advance = async () => {
    const latest = current.current;
    if (!alive.current || lock.current || !latest.active || latest.step !== step || latest.preview !== preview ||
        latest.name !== name || latest.mention !== mention) return;
    setMessage('');
    const result = prepareProfile(draft);
    if (!result.profile) { setMessage(result.error); return; }
    if (!ready || (step === 3 && !valid)) return;
    // The local exercise has no server preview, digest, consent, payload or mutation.
    if (trial) {
      if (!canTryDocumentSignature()) return;
      if (step === 2) setStep(3);
      else if (step === 3) {
        lock.current = true;
        trial.onComplete();
      }
      return;
    }
    if (!policy || (step === 3 && !readableContract(preview?.text))) return;
    lock.current = true; setBusy(true);
    let succeeded = false;
    try {
      if (step === 2) {
        const body: Draft = { ...(revision && { revision }), submissionKey: key,
          application: revision?.mode === 'add_documents' ? application :
            { ...application, vehicleDescription: result.profile.vehicle, plate: result.profile.plate }, profile: result.profile, version: policy.version, contactConsent: true };
        const text = await read(body).unwrap();
        if (!alive.current) return;
        if (!readableContract(text) || JSON.stringify(labels) !== JSON.stringify(text.requiredPieces)) {
          setMessage('Les exigences ont changé. Revenez à votre sélection.'); return;
        }
        setPreview({ text, draft: body }); setStep(3);
      } else if (preview) {
        pending.current ??= JSON.stringify({ ...preview.draft, labels, digest: preview.text.digest,
          signedName: name.trim(), mention: mention.trim(), mandateReviewed: true, informationConfirmed: true });
        const data = new FormData();
        data.append('data', pending.current);
        labels.forEach((label, i) => data.append('files', { uri: photos.get(label), type: 'image/jpeg', name: 'piece-' + i + '.jpg' } as any));
        const saved = await submit(data).unwrap();
        succeeded = true;
        if (alive.current) onSaved(saved.id);
      }
    } catch (error) {
      if (!alive.current) return;
      const { status, data } = (error ?? {}) as { status?: number; data?: { code?: string; existingCaseId?: string } };
      if (!uncertain && typeof status === 'number' && status >= 400 && status < 500) pending.current = null;
      if (!pending.current && revision && status === 409) {
        if (data?.code === 'DOCUMENT_REQUEST_CHANGED' || data?.code === 'DOCUMENT_PRICES_CHANGED')
          setChangedId(revision.id);
        if (data?.code === 'DOCUMENT_REQUEST_ALREADY_EXISTS' && data.existingCaseId)
          setChangedId(data.existingCaseId);
      }
      setUncertain(!!pending.current);
      setMessage(pending.current ? 'Envoi à vérifier. Réessayez avec cette même demande ou consultez vos dossiers.' : proError(error));
    } finally {
      lock.current = succeeded;
      if (alive.current) setBusy(false);
    }
  };
  if (trial && !canTryDocumentSignature()) return <ServiceLayout title="Essai indisponible" onBack={onBack}>
    <Text style={s.text}>La signature de test nécessite un environnement local.</Text>
  </ServiceLayout>;
  if (changedId) return <ServiceLayout title="Modification non envoyée" onBack={reopen}>
    <Text accessibilityRole="alert" style={s.text}>{message}</Text>
    <ServiceButton title="Voir le dossier à jour" disabled={!active} onPress={reopen} />
  </ServiceLayout>;
  const total = labels.length + 2;
  const done = added + Number(identityOk) + Number(vehicleOk);
  const issue = !trial && !open ? 'Demandes temporairement indisponibles.' : invalidContact ? 'Vérifiez vos coordonnées.'
    : !identityOk ? (expanded === 0 && draft.birthDate ? prepareProfile(draft, true).error : 'Complétez votre identité.')
    : !vehicleOk ? (expanded === 1 && draft.vehicle ? vehicleError(draft) : 'Complétez le véhicule.')
    : !complete ? `${added} / ${labels.length} pièces jointes` : !contactOk ? 'Autorisez le contact pour continuer.' : '';
  return <ServiceLayout title={trial ? 'Contrat · test local' : revision?.mode === 'full' ? 'Modifier ma demande' : 'Ma demande'} compact scrollRef={scroll} allowBackGesture={false}
    headerActions={<DocumentSupportLink compact />} onBack={back} footer={step === 2 ? <>
      {!!(message || issue) && <Text accessibilityLiveRegion="polite" style={message ? s.error : d.small}>{message || issue}</Text>}
      <ServiceButton title={trial ? 'Lire le projet de contrat' : 'Lire mon contrat'} onPress={advance}
        icon="document-text-outline" disabled={!active || !ready} busy={busy} />
    </> : undefined}>
    <DocumentFlowProgress steps={steps} step={steps.length - (step === 2 ? 2 : 1)} />
    {step === 2 && <>
      <View style={d.field}>
        <View style={d.line}>
          <Text accessibilityRole="header" style={d.title}>Mon dossier</Text>
          <Text style={d.success}>{done} / {total}</Text>
        </View>
        <View style={d.meter}><View style={[d.meterFill, { width: `${Math.round(done * 100 / total)}%` }]} /></View>
        {trial ? <Text style={d.small}>Essai local · utilisez des données et images fictives.</Text>
          : autosave?.failed ? <Text style={d.error}>Brouillon indisponible sur cet appareil.</Text>
          : <Text style={d.small}>Brouillon sur cet appareil. Les photos restent dans le formulaire ouvert.</Text>}
      </View>
      {contact?.(busy)}
      {['Identité', 'Véhicule'].map((title, index) => {
        const ok = index === 0 ? identityOk : vehicleOk;
        const visible = expanded === index;
        return <View key={title} style={d.field}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: visible }}
            disabled={!active || busy} style={[d.row, { minHeight: 48 }]}
            onPress={() => { setMessage(''); setExpanded(visible ? null : index); }}>
            <Ionicons name={ok ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={ok ? flow.done : flow.muted} />
            <View style={d.flex}>
              <Text style={d.label}>{title}</Text>
              <Text numberOfLines={2} style={d.small}>{index === 0 ? application.fullName :
                [draft.vehicle, draft.plate].filter(Boolean).join(' · ') || 'À renseigner'}</Text>
            </View>
            <Text style={ok ? d.success : d.progressStep}>{ok ? 'Complet' : 'À compléter'}</Text>
            <Ionicons name={visible ? 'chevron-up' : 'chevron-down'} size={18} color={flow.ink} />
          </TouchableOpacity>
          {visible && contractFields(application, index, busy || !active, draft, setDraft, setMessage,
            trial?.additionsOnly ?? (revision?.mode === 'add_documents'), !!trial, true)}
        </View>;
      })}
      <View style={d.field}>
        <Text style={d.label}>Justificatifs · {added} / {labels.length}</Text>
        <Text style={d.small}>Une photo nette par pièce · 2 Mo max.</Text>
      </View>
      {labels.map(label => {
        const uri = photos.get(label);
        return <View key={label} style={[d.card, !!uri && d.cardDone]}>
          <View style={d.row} accessible accessibilityLabel={`${label} : ${uri ? 'photo ajoutée' : 'photo à ajouter'}`}>
            <Ionicons name={uri ? 'checkmark-circle' : 'camera-outline'} size={22} color={uri ? flow.done : flow.muted} />
            <Text style={[d.label, d.fill]}>{label}</Text>
            <Text style={[d.status, { color: uri ? flow.done : flow.muted }]}>{uri ? 'Ajoutée' : 'À ajouter'}</Text>
          </View>
          {!!uri && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Modifier la photo · ${label}`}
            accessibilityState={{ expanded: expandedPhoto === label }} disabled={!active || busy}
            style={expandedPhoto === label ? d.field : d.row} onPress={() => setExpandedPhoto(expandedPhoto === label ? undefined : label)}>
            <Image source={{ uri }} resizeMethod="resize" resizeMode="contain" style={expandedPhoto === label ? d.photo : { width: 52, height: 52 }} />
            <Text style={[d.progressStep, { flexShrink: 1 }]}>{expandedPhoto === label ? 'Réduire' : 'Voir ou modifier'}</Text>
          </TouchableOpacity>}
          {(!uri || expandedPhoto === label) && <View style={s.row}>
            <View style={s.flex}><ServiceButton secondary icon="camera-outline" title="Caméra" disabled={!active || busy} onPress={() => void pick(label,true)} /></View>
            <View style={s.flex}><ServiceButton secondary icon="images-outline" title="Galerie" disabled={!active || busy} onPress={() => void pick(label,false)} /></View>
          </View>}
        </View>;
      })}
    </>}
    {step === 3 && <Text accessibilityRole="header" style={d.title}>
      {trial ? 'Signature de test · sans engagement' : 'Vérifier et signer'}</Text>}
    {trial && step === 3 &&
      <DocumentEstimateReview application={application} options={trial.options} profile={draft} active={active}
        documents={application.documents} vehicleType={application.documentVehicleType} fixedDocuments={[]} additionsOnly={trial.additionsOnly} />}
    {preview && step === 3 && <>
      {policy && <IntakeReview signing offering={{ intake: policy, documentOptions: options ?? [] }} application={preview.draft.application} />}
      <Text style={d.small}>Texte complet de votre contrat. Prenez le temps de le lire avant de signer.</Text>
      <View style={d.paper}>
        {preview.text.sections.map(({title,body},index) => <View key={index} style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={d.label}>{title}</Text><Text selectable style={d.body}>{body.trimEnd()}</Text>
        </View>)}
      </View>
    </>}
    {(trial || preview) && step === 3 && <View style={d.card}>
      {preview && <>
        <View style={d.row}>
          <Ionicons name="create-outline" size={20} color={flow.ink} />
          <Text style={[d.label, d.fill]}>Ma signature · réf. {preview.text.digest.slice(-8)}</Text>
        </View>
        <Text style={d.body}>Je confirme mes informations et mes pièces. J’accepte le mandat, les conditions, le prix et les échéances. Zwanga vérifiera les originaux au rendez-vous avant tout financement.</Text>
      </>}
      <View style={d.field}>
        <Text style={d.label}>Recopiez votre nom complet</Text>
        <Text selectable style={d.small}>{application.fullName}</Text>
        <TextInput accessibilityLabel="Nom complet du signataire" editable={!busy && !uncertain} value={name} onChangeText={setName}
          placeholder={application.fullName} placeholderTextColor={flow.placeholder} maxLength={180} autoCorrect={false} autoCapitalize="words"
          style={[d.input, nameOk && d.inputValid]} />
      </View>
      <View style={d.field}>
        <Text style={d.label}>Recopiez « Lu et approuvé »</Text>
        <TextInput accessibilityLabel="Mention Lu et approuvé" editable={!busy && !uncertain} value={mention} onChangeText={setMention}
          autoCorrect={false} style={[d.input, mentionOk && d.inputValid]} />
      </View>
      {!!mention && !valid && <Text accessibilityRole="alert" style={d.error}>{!nameOk
        ? 'Le nom doit être identique à celui de la demande.' : 'Recopiez exactement la mention « Lu et approuvé ».'}</Text>}
      {valid && !message && <Text style={d.success}>Nom et mention conformes. Vous pouvez signer.</Text>}
      {!!message && <Text accessibilityRole="alert" style={s.error}>{message}</Text>}
      <ServiceButton icon={uncertain ? 'refresh-outline' : 'create-outline'} title={trial ? 'Simuler la signature' : uncertain ? 'Vérifier mon envoi' : revision?.mode === 'full' ? 'Signer la modification' : 'Signer et envoyer ma demande'} onPress={advance}
        disabled={!active || !valid || !ready} busy={busy} />
      <ServiceButton secondary title={uncertain ? 'Mes dossiers' : 'Vérifier les pièces'} disabled={busy}
        onPress={uncertain ? () => router.replace('/services/history' as Href) : back} />
    </View>}
  </ServiceLayout>;
}
