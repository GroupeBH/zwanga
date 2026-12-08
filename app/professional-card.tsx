import React, { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Image, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { useAppSelector } from '@/store/hooks';
import { selectUser } from '@/store/selectors';
import { isDriverAccount } from '@/utils/accountRole';
import { API_BASE_URL } from '@/config/env';
import { Colors } from '@/constants/styles';
import { useGetProfessionalCardQuery } from '@/store/api/professionalCardApi';
import { professionalCardLink, professionalCardState } from '@/features/professional-card/professionalCardModel';

function Card({ userId }: { userId: string }) {
  const focused = useIsFocused(), online = useAppSelector(state => state.zwangaApi.config.online), { width } = useWindowDimensions();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [photoFailed, setPhotoFailed] = useState<string | null>(null), [feedback, setFeedback] = useState('');
  useEffect(() => { const listener = AppState.addEventListener('change', value => setForeground(value === 'active')); return () => listener.remove(); }, []);
  const readable = focused && foreground && online;
  const query = useGetProfessionalCardQuery(userId, { skip: !readable, pollingInterval: readable ? 30000 : 0, refetchOnMountOrArgChange: true, refetchOnReconnect: true });
  const card = query.currentData;
  const state = professionalCardState(card, readable && !query.isError && !query.isFetching && !query.isUninitialized);
  const link = state.active ? professionalCardLink(API_BASE_URL, card?.cardId ?? null) : null;
  const share = async () => { if (!link) return; try { await Share.share({ title: 'Chauffeur · Zwanga', message: `Ma carte professionnelle Zwanga : ${link}` }); } catch { setFeedback('Partage indisponible. Réessayez.'); } };
  return <ScrollView contentContainerStyle={styles.content}>
    <View style={styles.card} accessibilityLabel="Carte professionnelle de chauffeur">
      <View style={styles.brand}><Text style={styles.brandName}>Zwanga</Text><Text style={styles.job}>Chauffeur</Text></View>
      <View style={styles.identity}>
        {card?.photoUrl && photoFailed !== card.photoUrl ? <Image source={{ uri: card.photoUrl }} style={styles.photo} accessibilityLabel="Photo du chauffeur" onError={() => setPhotoFailed(card.photoUrl)} /> : <View style={[styles.photo, styles.placeholder]}><Ionicons name="person-outline" size={44} color={Colors.gray[500]} /></View>}
        <Text style={styles.name}>{`${card?.firstName ?? ''} ${card?.lastName ?? ''}`.trim() || 'Votre nom'}</Text>
        <Text style={styles.label}>{state.label}</Text>
        {query.isFetching && <ActivityIndicator color={Colors.primary} accessibilityLabel="Actualisation de la carte" />}
        {link && <View style={styles.qr} accessibilityRole="image" accessibilityLabel="QR de vérification de la carte"><QRCode value={link} size={Math.max(90, Math.min(220, width - 132))} quietZone={12} /></View>}
        <Text style={styles.hint}>{state.hint}</Text>
      </View>
    </View>
    <Text style={styles.hint}>Carte préparée par l’administration. Pour une correction, contactez votre responsable Zwanga.</Text>
    <TouchableOpacity accessibilityRole="button" disabled={!readable || query.isFetching || query.isUninitialized} style={styles.secondary} onPress={() => { setFeedback(''); void query.refetch(); }}><Text style={styles.secondaryText}>Actualiser le statut</Text></TouchableOpacity>
    {link && <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={() => void share()}><Text style={styles.primaryText}>Partager ma carte</Text></TouchableOpacity>}
    {feedback ? <Text accessibilityRole="alert" style={styles.hint}>{feedback}</Text> : null}
  </ScrollView>;
}
export default function ProfessionalCardScreen() {
  const user = useAppSelector(selectUser), router = useRouter();
  return <SafeAreaView style={styles.page}>
    <View style={styles.header}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Retour au profil" style={styles.back} onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/profile')}><Ionicons name="chevron-back" size={26} color={Colors.gray[900]} /></TouchableOpacity><Text style={styles.title}>Ma carte professionnelle</Text></View>
    {user && isDriverAccount(user) ? <Card key={user.id} userId={user.id} /> : <Text style={styles.hint}>Cette carte est réservée aux chauffeurs.</Text>}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f7f5f2' }, header: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }, back: { padding: 8 }, title: { fontSize: 19, fontWeight: '700', color: Colors.gray[900], flex: 1 },
  content: { padding: 20, gap: 18, alignItems: 'center' }, card: { width: '100%', maxWidth: 400, borderRadius: 24, overflow: 'hidden', backgroundColor: '#fff', borderWidth: 1, borderColor: '#e6dfd9' },
  brand: { backgroundColor: '#18120f', borderBottomColor: Colors.primary, borderBottomWidth: 5, padding: 22, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, brandName: { color: '#fff', fontSize: 25, fontWeight: '800' }, job: { color: '#fff', fontSize: 16, fontWeight: '700' },
  identity: { padding: 24, alignItems: 'center', gap: 16 }, photo: { width: 136, height: 150, borderRadius: 18 }, placeholder: { backgroundColor: Colors.gray[100], justifyContent: 'center', alignItems: 'center' }, name: { fontSize: 25, fontWeight: '700', textAlign: 'center', color: '#241d18' }, label: { fontSize: 14, color: '#884115', fontWeight: '600' }, qr: { backgroundColor: '#fff', padding: 8 },
  hint: { color: Colors.gray[600], fontSize: 14, textAlign: 'center', lineHeight: 21 }, primary: { backgroundColor: Colors.primary, borderRadius: 14, padding: 16, width: '100%', maxWidth: 400, alignItems: 'center' }, primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' }, secondary: { borderColor: Colors.gray[300], borderWidth: 1, borderRadius: 14, padding: 14, width: '100%', maxWidth: 400, alignItems: 'center' }, secondaryText: { color: Colors.gray[800], fontSize: 15, fontWeight: '600' },
});
