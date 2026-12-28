import { GuestUpdateNotice } from '@/components/GuestUpdateNotice';
import { UpdateAnnouncementsChoice } from '@/components/UpdateAnnouncementsChoice';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuthWelcomeHero } from './AuthWelcomeHero';
import { actionGradient, WELCOME_COLORS as c, entryStyles, welcomeStyles as styles } from './authWelcomeStyles';

const BENEFITS = [
  { icon: 'search-outline', label: 'Trajets à proximité' },
  { icon: 'checkmark-circle-outline', label: 'Profils vérifiés' },
  { icon: 'card-outline', label: 'Paiement flexible' },
  { icon: 'chatbubble-outline', label: 'Messagerie' },
] as const;

/** One introduction, with direct account actions and no compulsory slide carousel. */
export function AuthWelcome() {
  const router = useRouter();
  const focused = useIsFocused();
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const contentWidth = Math.max(1, width - insets.left - insets.right);
  const compact = height < 700 || contentWidth < 360;
  const stackBenefits = contentWidth < 350 || fontScale > 1.2;
  // Leave room for both account actions, legal access and announcement preferences.
  const heroHeight = Math.max(230, Math.min(460, contentWidth * 1.05 - insets.top,
    height - insets.top - insets.bottom - 450));
  const [showLocationDetail, setShowLocationDetail] = useState(false);
  const [showAnnouncements, setShowAnnouncements] = useState(false);
  const [pending, setPending] = useState<'login' | 'signup' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (focused) { locked.current = false; setPending(null); setError(null); }
  }, [focused]);
  const enter = (mode: 'login' | 'signup') => {
    if (!focused || locked.current) return;
    locked.current = true;
    setPending(mode);
    try {
      router.push({ pathname: '/auth', params: { mode } });
    } catch {
      locked.current = false;
      setPending(null);
      setError('Impossible d’ouvrir cet écran. Veuillez réessayer.');
    }
  };
  const openLegal = async (page: 'terms' | 'privacy') => {
    if (!focused || locked.current) return;
    try { await Linking.openURL(`https://zwanga-app.com/${page}`); }
    catch { if (mounted.current) setError('Impossible d’ouvrir les informations légales. Vérifiez votre connexion.'); }
  };

  return <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
    {focused && <StatusBar style="light" />}
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}
      bounces={false} showsVerticalScrollIndicator={false}>
      <AuthWelcomeHero width={contentWidth} height={heroHeight} topInset={insets.top} />
      <View style={[styles.body, compact && styles.compactBody]}>
        <Text style={[entryStyles.title, compact && entryStyles.compactTitle]} accessibilityRole="header">Trouvez ou proposez un trajet.</Text>
        <Text style={styles.subtitle}>Partagez la route à Kinshasa.</Text>
        <View style={styles.benefits} testID="auth-welcome-benefits">
          {BENEFITS.map(benefit => <View key={benefit.icon} style={[styles.benefit, stackBenefits && styles.stackedBenefit]}>
            <View style={styles.benefitIcon} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Ionicons name={benefit.icon} size={18} color={c.orange} />
            </View><Text style={styles.benefitText}>{benefit.label}</Text>
          </View>)}
        </View>
        <TouchableOpacity style={styles.location} onPress={() => setShowLocationDetail(value => !value)}
          accessibilityRole="button" accessibilityLabel="En savoir plus sur la localisation"
          accessibilityState={{ expanded: showLocationDetail }} testID="auth-welcome-location">
          <Ionicons name="shield-checkmark-outline" size={16} color={c.muted} />
          <Text style={styles.locationText}>Localisation sous votre contrôle</Text>
          <Ionicons name={showLocationDetail ? 'chevron-up' : 'chevron-down'} size={14} color={c.muted} />
        </TouchableOpacity>
        {showLocationDetail && <Text style={styles.locationDetail} accessibilityLiveRegion="polite">
          Avec votre autorisation, Zwanga utilise votre position pendant un trajet, même en arrière-plan. Pour les conducteurs disponibles, elle sert aussi à recevoir les commandes proches, même en veille. Vous pouvez accepter ou refuser l’autorisation et désactiver le suivi en veille dans votre profil. Si un agent terrain vous a parrainé, il peut voir votre position approximative dans sa zone de 5 km pendant deux minutes après chaque envoi.
        </Text>}
        <View style={styles.actions}>
          {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
          <TouchableOpacity style={pending !== null && styles.disabled} activeOpacity={0.8}
            onPress={() => enter('signup')} disabled={pending !== null} accessibilityRole="button"
            accessibilityLabel="Créer un compte" testID="auth-welcome-signup"
            accessibilityState={{ disabled: pending !== null, busy: pending === 'signup' }}>
            <LinearGradient {...actionGradient} style={entryStyles.primary}>
              {pending === 'signup' ? <ActivityIndicator color={c.white} /> : <>
                <Text style={entryStyles.primaryText}>Créer un compte</Text><Ionicons name="arrow-forward" size={20} color={c.white} />
              </>}
            </LinearGradient>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.secondary, pending !== null && styles.disabled]} activeOpacity={0.8}
            onPress={() => enter('login')} disabled={pending !== null} accessibilityRole="button"
            accessibilityLabel="Se connecter" testID="auth-welcome-login"
            accessibilityState={{ disabled: pending !== null, busy: pending === 'login' }}>
            {pending === 'login' ? <ActivityIndicator color={c.orange} /> : <Text style={styles.secondaryText}>Se connecter</Text>}
          </TouchableOpacity>
          <View style={styles.legalLink}>
            <Text style={styles.legal}>En continuant, vous acceptez nos <Text accessibilityRole="link"
              onPress={() => void openLegal('terms')} style={styles.legalEmphasis}>conditions d’utilisation</Text> et notre <Text
              accessibilityRole="link" onPress={() => void openLegal('privacy')} style={styles.legalEmphasis}>politique de confidentialité</Text>.</Text>
          </View>
          <GuestUpdateNotice appearance="dark" />
          <TouchableOpacity style={styles.preferences} onPress={() => setShowAnnouncements(value => !value)}
            accessibilityRole="button" accessibilityState={{ expanded: showAnnouncements }} testID="auth-welcome-announcements">
            <Ionicons name="notifications-outline" size={14} color={c.muted} />
            <Text style={styles.preferencesText}>Annonces de mise à jour</Text>
            <Ionicons name={showAnnouncements ? 'chevron-up' : 'chevron-down'} size={14} color={c.muted} />
          </TouchableOpacity>
          <View style={!showAnnouncements && styles.hiddenPreferences}
            accessibilityElementsHidden={!showAnnouncements}
            importantForAccessibility={showAnnouncements ? 'auto' : 'no-hide-descendants'}>
            <UpdateAnnouncementsChoice appearance="dark" />
          </View>
        </View>
      </View>
    </ScrollView>
  </SafeAreaView>;
}
