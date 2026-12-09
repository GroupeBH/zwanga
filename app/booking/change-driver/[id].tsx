import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors } from '@/constants/styles';
import { useDestinationRecovery } from '@/hooks/destination-change/useDestinationRecovery';
import { formatFare } from '@/features/destination-change/destinationChangeModel';
import { destinationRecoveryError } from '@/features/destination-change/destinationRecoveryError';

export default function ChangeDriverAfterDestinationRefusal() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const model = useDestinationRecovery(typeof id === 'string' ? id : '');
  const { data, quote, busy } = model;
  const readError = !id || typeof id !== 'string'
    ? destinationRecoveryError({ status: 400 })
    : model.read.isError ? destinationRecoveryError(model.read.error) : null;
  const button = (label: string, action: () => void, secondary = false, disabled = false) =>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy}
      onPress={action} style={[s.button, secondary && s.secondary, (disabled || busy) && s.disabled]}>
      <Text style={[s.buttonText, secondary && s.secondaryText]}>{label}</Text>
    </TouchableOpacity>;
  return <SafeAreaView style={s.screen}>
    <View style={s.header}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Retour" style={s.back} onPress={() => router.back()}>
      <Ionicons name="arrow-back" size={24} color={Colors.gray[900]} /></TouchableOpacity><Text style={s.title}>Changer de conducteur</Text></View>
    <ScrollView contentContainerStyle={s.content}>
      {busy && <ActivityIndicator color={Colors.primary} />}
      {!readError && model.error && <Text accessibilityRole="alert" style={s.error}>{model.error}</Text>}
      {readError ? <>
        <Text accessibilityRole="alert" style={s.name}>{readError.title}</Text>
        <Text style={s.body}>{readError.message}</Text>
        {readError.retry && button(model.read.isFetching ? 'Vérification…' : 'Réessayer', () => { void model.read.refetch(); }, false, model.read.isFetching)}
        {button('Revenir à la course', () => router.back(), true)}
      </>
        : !data ? <ActivityIndicator color={Colors.primary} /> : <>
          <View style={s.destination}><Ionicons name="location-outline" color={Colors.primary} size={24} /><View style={s.copy}>
            <Text style={s.caption}>Votre nouvelle destination</Text><Text style={s.name}>{data.destination}</Text>
          </View></View>
          {quote ? <>
            <Text style={s.name}>Vous avez déjà quitté le véhicule ?</Text>
            <Text style={s.body}>Descendez uniquement à l’arrêt, dans un endroit sûr. Cette déclaration ne nécessite pas l’accord du conducteur.</Text>
            <Text style={s.name}>Partie parcourue : {formatFare(quote.amount)}</Text>
            <Text style={s.body}>Ce montant reste dû. La nouvelle course sera facturée séparément. Aucun paiement n’est lancé ici.</Text>
            {data.seats > 1 && <Text style={s.body}>Cette déclaration concerne les {data.seats} personnes de votre réservation.</Text>}
            <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: model.safe }} disabled={busy} onPress={() => model.setSafe(!model.safe)} style={s.check}>
              <Ionicons name={model.safe ? 'checkbox' : 'square-outline'} color={Colors.primary} size={26} />
              <Text style={s.copy}>Je confirme que toutes les personnes de ma réservation sont descendues et en sécurité.</Text>
            </TouchableOpacity>
            {button('Confirmer ma sortie', () => { void model.confirmExit(); }, false, !model.safe || model.read.isFetching)}
            {button('Rester avec ce conducteur', model.closeQuote, true)}
          </> : data.canSearch || data.replacementRequestId ? <>
            <Text style={s.name}>Prêt pour la suite</Text>
            <Text style={s.body}>Départ maintenant, depuis votre position actuelle. L’ancien conducteur ne recevra pas cette demande.</Text>
            {data.amountDue > 0 && <Text style={s.body}>À régler sur la première course : {formatFare(data.amountDue)}.</Text>}
            {button(data.replacementRequestId ? 'Voir ma nouvelle recherche' : 'Chercher un autre conducteur', () => { void model.search(); })}
          </> : <>
            <Text style={s.body}>{data.exited && !data.mode
              ? data.amountDue > 0 ? 'Votre dépose est confirmée. Réglez la partie parcourue pour continuer.'
                : 'Votre première course est réglée. Préparez votre départ vers la nouvelle destination.'
              : data.mode === 'driver_stop'
              ? data.exited ? 'Votre dépose est confirmée. Réglez la partie parcourue pour continuer.'
                : data.stopStatus === 'rejected' || data.stopStatus === 'cancelled'
                  ? 'L’arrêt demandé n’a pas été confirmé. Vous pouvez rester à bord ou déclarer votre sortie une fois descendu en sécurité.'
                  : 'Arrêt demandé. Attendez la dépose confirmée par le conducteur.'
              : 'Le conducteur a refusé votre nouvelle destination. Vous pouvez rester avec lui ou organiser la suite.'}</Text>
            {!data.mode && !data.exited && button('Demander un arrêt au conducteur', () => { void model.chooseMode('driver_stop'); })}
            {!data.mode && data.exited && data.amountDue === 0 && button('Préparer la nouvelle course', () => { void model.chooseMode('driver_stop'); })}
            {!data.exited && button('Je suis descendu, chercher un autre conducteur', () => { void model.chooseMode('passenger_exit'); }, true)}
            {button('Voir la course et son règlement', () => router.push({ pathname: '/booking/navigate/[id]', params: { id } }), true)}
            {!data.mode && <Text style={s.caption}>Avec un arrêt confirmé par le conducteur, la nouvelle recherche commence après le règlement.</Text>}
          </>}
        </>}
    </ScrollView>
  </SafeAreaView>;
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.white }, header: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
  back: { padding: 12 }, title: { flex: 1, fontSize: 22, fontWeight: '700', color: Colors.gray[900] },
  content: { padding: 20, gap: 18, paddingBottom: 32 }, destination: { flexDirection: 'row', gap: 12, padding: 16, backgroundColor: Colors.gray[50], borderRadius: 18 },
  copy: { flex: 1 }, caption: { color: Colors.gray[600], fontSize: 13 }, name: { color: Colors.gray[900], fontSize: 18, fontWeight: '700' },
  body: { color: Colors.gray[700], fontSize: 15, lineHeight: 22 }, error: { color: Colors.dangerDark },
  button: { padding: 16, minHeight: 50, borderRadius: 16, backgroundColor: Colors.primary, alignItems: 'center' },
  buttonText: { fontSize: 16, color: Colors.white, fontWeight: '700', textAlign: 'center' }, secondary: { backgroundColor: Colors.gray[100] },
  secondaryText: { color: Colors.gray[900] }, check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }, disabled: { opacity: 0.55 },
});
