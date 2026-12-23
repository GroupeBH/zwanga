import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { entryStyles, WELCOME_COLORS as c } from './authWelcomeStyles';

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
      <LinearGradient colors={['rgba(16,23,35,0.6)', c.transparent, c.transparent, c.background]}
        locations={[0, 0.38, 0.66, 1]} style={StyleSheet.absoluteFill} />
      <View style={[entryStyles.brand, { marginTop: topInset + 14 }]}>
        <View style={entryStyles.logoFrame}><Image source={require('@/assets/images/zwanga-transparent.png')} style={entryStyles.logo} resizeMode="contain" accessible={false} /></View>
        <View style={entryStyles.brandCopy}>
          <Text style={entryStyles.brandName} allowFontScaling={false}>ZWANGA</Text>
          <Text style={entryStyles.tagline} allowFontScaling={false}>Covoiturage à Kinshasa</Text>
        </View>
      </View>
      <View style={[s.scene, { left: (width - 390) / 2, top: topInset + (height - 350) / 2, transform: [{ scale }] }]}>
        <View style={s.trip}>
          <LinearGradient colors={['rgba(74,90,113,0.24)', c.transparent, 'rgba(10,16,24,0.24)']}
            locations={[0, 0.62, 1]} style={StyleSheet.absoluteFill} />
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
  trip: { position: 'absolute', bottom: 13, left: 65, width: 260, paddingHorizontal: 13, paddingVertical: 11,
    backgroundColor: 'rgba(13,20,31,0.84)', overflow: 'hidden',
    borderRadius: 15, borderWidth: 1, borderColor: 'rgba(213,223,236,0.3)' },
  tripHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  meta: { fontSize: 11, lineHeight: 16, color: '#CBD3DD' },
  price: { borderRadius: 16, backgroundColor: 'rgba(130,73,18,0.66)', borderWidth: 1, borderColor: '#A4692B', paddingHorizontal: 8, paddingVertical: 2 },
  priceText: { fontSize: 11, lineHeight: 16, fontWeight: '700', color: '#FFD47B' },
  route: { flexDirection: 'row', gap: 10, marginTop: 8 },
  routeStops: { width: 8, alignItems: 'center', paddingVertical: 6 },
  start: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#32B872' },
  connector: { width: 1, flex: 1, backgroundColor: '#69706E' },
  end: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.orange },
  routeNames: { gap: 6 },
  place: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: c.ink },
  tripFooter: { marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(203,213,225,0.2)', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verifiedText: { fontSize: 11, lineHeight: 16, color: c.green, fontWeight: '500' },
});
