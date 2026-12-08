import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useIdentityCheck } from '@/hooks/useIdentityCheck';

/** Only the passenger's own identity context; no document or rejection reason shared with a driver. */
export function DriverIdentityNotice({ disabled = false }: { disabled?: boolean }) {
  const identity = useIdentityCheck();
  const pending = identity.kycStatus === 'pending';
  return <View style={s.notice}>
    <Text style={s.title}>Identité vérifiée demandée par ce conducteur</Text>
    <Text style={s.copy}>Cette démarche renforce la confiance entre passager et conducteur. Vos documents ne lui sont pas communiqués. Vous pouvez aussi choisir un autre conducteur sans annuler votre demande.</Text>
    {identity.isIdentityVerified ? <Text style={s.copy}>Votre identité est vérifiée. Vous pouvez accepter cette offre.</Text> : <>
      <Text style={s.copy}>{pending ? 'Votre vérification est déjà en cours. Inutile de la recommencer.' : 'Votre accord ne suffit pas : la vérification doit être validée avant l’acceptation.'} L’offre peut expirer pendant la vérification ; aucun trajet n’est réservé automatiquement.</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} style={s.action}
        onPress={() => { if (!disabled) identity.checkIdentity('driver_requirement'); }}>
        <Text style={s.link}>{pending ? 'Suivre ma vérification' : 'Vérifier mon identité'}</Text>
      </Pressable>
    </>}
  </View>;
}
const s = StyleSheet.create({ notice: { gap: 6, paddingVertical: 8 }, title: { color: '#202734', fontWeight: '700' },
  copy: { color: '#536071', fontSize: 13, lineHeight: 19 }, action: { minHeight: 48, justifyContent: 'center' },
  link: { color: '#BA3E0F', fontWeight: '600' } });
