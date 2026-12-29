import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useGetDocumentIdentityQuery } from '@/store/api/proServicesApi';
import type { DocumentIdentity } from '@/types/proServices';
import { ServiceButton, s } from './ServiceLayout';
import { d, flow } from './documentFlow.styles';

const identityKey = 'callback-identity';
export function DocumentIdentityStep({ active, locked, account, caseId, files, onChange }: {
  active: boolean; locked: boolean; account?: string; caseId?: string;
  files: Map<string, string>; onChange: (identity?: DocumentIdentity) => void;
}) {
  const query = useGetDocumentIdentityQuery({ account, caseId }, { refetchOnMountOrArgChange: true });
  const source = !query.isError && !query.isFetching ? query.currentData?.source : undefined;
  const [uri, setUri] = useState(() => files.get(identityKey));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const picking = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; onChange(); };
  }, [onChange]);
  useEffect(() => {
    if (!active || busy || !source) onChange();
    else if (source === 'kyc') onChange({ source });
    else if (uri) onChange({ source: 'upload', uri });
    else if (source === 'existing') onChange({ source });
    else onChange();
  }, [active, busy, source, uri, onChange]);

  const pick = async (camera: boolean) => {
    if (!active || locked || picking.current || !source || source === 'kyc') return;
    picking.current = true;
    setBusy(true); setError(''); onChange();
    try {
      const picker = await import('expo-image-picker');
      if (camera && !(await picker.requestCameraPermissionsAsync()).granted) {
        if (alive.current) setError('Autorisez la caméra ou ouvrez la galerie.');
        return;
      }
      if (!alive.current) return;
      const result = await (camera ? picker.launchCameraAsync : picker.launchImageLibraryAsync)({ mediaTypes: 'images', quality: 1 });
      if (result.canceled || !alive.current) return;
      const { prepareDocumentPhoto, discardDocumentPhoto } = await import('./documentPhoto');
      const prepared = await prepareDocumentPhoto(result.assets[0].uri, undefined, () => alive.current);
      if (!alive.current) { if (prepared) void discardDocumentPhoto(prepared); return; }
      if (!prepared) throw new Error('image');
      const previous = files.get(identityKey);
      files.set(identityKey, prepared);
      setUri(prepared);
      if (previous && previous !== prepared) void discardDocumentPhoto(previous);
    } catch {
      if (alive.current) setError('Photo illisible ou trop lourde. Essayez une autre photo.');
    } finally {
      picking.current = false;
      if (alive.current) setBusy(false);
    }
  };

  if (query.isFetching || query.isLoading) return <View style={d.row}>
    <ActivityIndicator /><Text style={d.small}>Vérification de l’identité…</Text>
  </View>;
  if (!source) return <View style={d.field}>
    <Text accessibilityRole="alert" style={s.error}>Identité indisponible.</Text>
    <ServiceButton secondary title="Réessayer" disabled={!active || locked} onPress={() => void query.refetch()} />
  </View>;
  if (source === 'kyc') return <View style={[d.notice, d.row]}>
    <Ionicons name="shield-checkmark" size={22} color={flow.done} />
    <View style={d.flex}>
      <Text style={d.success}>Identité vérifiée</Text>
      <Text style={d.small}>Pièce et photo reprises du dossier si disponibles.</Text>
    </View>
  </View>;
  return <View style={d.field}>
    <Text style={d.label}>{uri || source === 'existing' ? 'Pièce d’identité jointe' : 'Votre pièce d’identité'}</Text>
    {!!uri && !busy && <Image source={{ uri }} accessibilityLabel="Aperçu de la pièce d’identité"
      resizeMethod="resize" resizeMode="contain" style={d.photo} />}
    {busy ? <View style={d.row}><ActivityIndicator /><Text style={d.small}>Préparation de la photo…</Text></View> :
      <View style={s.row}>
        <View style={s.flex}><ServiceButton secondary icon="camera-outline" title="Caméra"
          disabled={!active || locked} onPress={() => void pick(true)} /></View>
        <View style={s.flex}><ServiceButton secondary icon="images-outline" title="Galerie"
          disabled={!active || locked} onPress={() => void pick(false)} /></View>
      </View>}
    {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
  </View>;
}
