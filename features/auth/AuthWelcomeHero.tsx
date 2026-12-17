import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { WELCOME_COLORS as c } from './authWelcomeStyles';

/** Bundled still image and illustrative fare, never a live offer or GPS map. */
export function AuthWelcomeHero({ width, height, topInset }: { width: number; height: number; topInset: number }) {
  const scale = Math.min(width / 390, height / 350, 1.2);
  return <View style={[s.hero, { height: height + topInset }]} accessible accessibilityRole="image"
    accessibilityLabel="Zwanga, covoiturage à Kinshasa. Illustration d’un trajet partagé, pas une offre réservable."
    testID="auth-welcome-hero">
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={require('@/assets/images/auth-welcome-kinshasa-night.jpg')} resizeMode="cover"
        // Native Image supplies the asset's intrinsic size; absolute edges alone do not replace it.
        style={[StyleSheet.absoluteFill, { width, height: height + topInset }]}
        testID="auth-welcome-photograph" accessible={false} fadeDuration={0} />
      <LinearGradient colors={['rgba(11,12,14,0.1)', 'rgba(11,12,14,0)', c.background]}
        locations={[0, 0.65, 1]} style={StyleSheet.absoluteFill} />
      <View style={[s.scene, { left: (width - 390) / 2, top: topInset + (height - 350) / 2, transform: [{ scale }] }]}>
        <View style={s.brand}>
          <View style={s.logoFrame}><Image source={require('@/assets/images/zwanga-transparent.png')} style={s.logo} resizeMode="contain" accessible={false} /></View>
          <View><Text style={s.brandName} allowFontScaling={false}>ZWANGA</Text>
            <Text style={s.tagline} allowFontScaling={false}>Covoiturage à Kinshasa</Text></View>
        </View>
        <View style={s.trip}>
          <View style={s.tripHeader}><Text style={s.meta} allowFontScaling={false}>Exemple · Sam. 22:30</Text>
            <View style={s.price}><Text style={s.priceText} allowFontScaling={false}>2 000 FC</Text></View></View>
          <View style={s.route}>
            <View style={s.routeStops}><View style={s.start} /><View style={s.connector} /><View style={s.end} /></View>
            <View style={s.routeNames}><Text style={s.place} allowFontScaling={false}>Kasa-Vubu</Text>
              <Text style={s.place} allowFontScaling={false}>Mont-Ngafula</Text></View>
          </View>
          <View style={s.tripFooter}><View style={s.verified}>
            <Ionicons name="shield-checkmark-outline" size={14} color={c.green} />
            <Text style={s.verifiedText} allowFontScaling={false}>Conducteur vérifié</Text></View>
            <Text style={s.meta} allowFontScaling={false}>3 places libres</Text></View>
        </View>
      </View>
    </View>
  </View>;
}

const s = StyleSheet.create({
  hero: { width: '100%', backgroundColor: c.background, overflow: 'hidden' },
  scene: { position: 'absolute', width: 390, height: 350 },
  brand: { position: 'absolute', top: 12, left: 24, flexDirection: 'row', gap: 8, alignItems: 'center' },
  logoFrame: { width: 32, height: 42, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  logo: { width: 64, height: 64 },
  brandName: { fontSize: 22, lineHeight: 25, fontWeight: '800', color: c.orange },
  tagline: { fontSize: 12, lineHeight: 16, color: '#C3C6CE' },
  trip: { position: 'absolute', bottom: 8, left: 65, width: 260, padding: 13, backgroundColor: 'rgba(16,17,20,0.88)',
    borderRadius: 18, borderWidth: 1, borderColor: '#716047' },
  tripHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  meta: { fontSize: 10, lineHeight: 16, color: '#C3C6CE' },
  price: { borderRadius: 16, backgroundColor: '#5C3819', borderWidth: 1, borderColor: '#94632D', paddingHorizontal: 8, paddingVertical: 3 },
  priceText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: '#FFD47B' },
  route: { flexDirection: 'row', gap: 10, marginTop: 8 },
  routeStops: { width: 8, alignItems: 'center', paddingVertical: 6 },
  start: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#32B872' },
  connector: { width: 1, flex: 1, backgroundColor: '#69706E' },
  end: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.orange },
  routeNames: { gap: 6 },
  place: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: c.ink },
  tripFooter: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#45433F', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verifiedText: { fontSize: 10, lineHeight: 16, color: c.green, fontWeight: '500' },
});
