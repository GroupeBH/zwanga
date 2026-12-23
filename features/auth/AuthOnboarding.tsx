import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Image, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ONBOARDING_SLIDES, onboardingHeroHeight } from './onboardingSlides';
import { onboardingStyles as s } from './onboardingStyles';
import { useOnboardingMotion } from './useOnboardingMotion';
import { actionGradient, entryStyles, WELCOME_COLORS as c } from './authWelcomeStyles';

export function AuthOnboarding({ onComplete }: { onComplete: () => void }) {
  const focused = useIsFocused();
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(0);
  const finished = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const slide = ONBOARDING_SLIDES[page];
  const opacity = useOnboardingMotion(page, focused);
  const imageWidth = Math.max(1, Math.min(576, width - insets.left - insets.right));
  // Give the brand its own row when zooming text or the scene is too short.
  const overlayBrand = height >= 700 && imageWidth >= 350 && fontScale <= 1.2;
  const imageHeight = overlayBrand
    ? Math.min(imageWidth * 1.08, onboardingHeroHeight(height, insets.top, insets.bottom, fontScale))
    : onboardingHeroHeight(height - 54 * fontScale, insets.top, insets.bottom, fontScale);
  const changePage = useCallback((next: number) => {
    if (!focused || finished.current || current.current !== page) return;
    const target = Math.max(0, Math.min(ONBOARDING_SLIDES.length - 1, next));
    current.current = target;
    setPage(target);
    setError(null);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [focused, page]);
  const complete = () => {
    if (!focused || finished.current || current.current !== page) return;
    finished.current = true;
    try { onComplete(); }
    catch { finished.current = false; setError('Impossible de continuer. Réessayez.'); }
  };
  useEffect(() => {
    if (!focused || page === 0) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { changePage(page - 1); return true; });
    return () => back.remove();
  }, [changePage, focused, page]);

  const brand = (
    <View style={[entryStyles.brand, overlayBrand && s.overlayBrand, { paddingTop: insets.top + (overlayBrand ? 14 : 8) }]}
      accessible accessibilityLabel="Zwanga, covoiturage à Kinshasa" pointerEvents="none">
      <View style={entryStyles.logoFrame} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={require('@/assets/images/zwanga-transparent.png')} style={entryStyles.logo} resizeMode="contain" accessible={false} />
      </View>
      <View style={entryStyles.brandCopy}>
        <Text style={entryStyles.brandName}>ZWANGA</Text><Text style={entryStyles.tagline}>Covoiturage à Kinshasa</Text>
      </View>
    </View>
  );
  return <SafeAreaView style={s.screen} edges={['left', 'right', 'bottom']}>
    {focused && <StatusBar style="light" />}
    {!overlayBrand && brand}
    <ScrollView ref={scroll} style={s.scroll} contentContainerStyle={s.scrollContent}
      bounces={false} showsVerticalScrollIndicator={false} testID="onboarding-content">
      {overlayBrand && brand}
      <Animated.View style={{ opacity }}>
        <View style={[s.scene, { width: imageWidth, height: imageHeight, marginTop: overlayBrand ? insets.top : 0 }]} accessible accessibilityRole="image"
          accessibilityLabel={slide.illustration} testID="onboarding-hero">
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Image key={slide.id} source={slide.image} resizeMode={fontScale > 1.5 || height < 500 ? 'contain' : 'cover'} fadeDuration={0} accessible={false}
              // Explicit dimensions override the bundled bitmap's intrinsic native size.
              style={{ width: imageWidth, height: imageHeight }} testID="onboarding-image" />
            <LinearGradient colors={[c.background, c.transparent, c.transparent, c.background]}
              locations={[0, overlayBrand ? 0.28 : 0.14, 0.65, 0.96]} style={StyleSheet.absoluteFill} />
            {fontScale <= 1.5 && <View style={s.caption}><Ionicons name={slide.icon} size={17} color={c.orange} />
              <Text style={s.captionText}>{slide.caption}</Text></View>}
          </View>
        </View>
        <View style={[s.copy, imageWidth < 360 && s.compactCopy]}>
          <Text style={[entryStyles.title, (imageWidth < 360 || fontScale > 1.5) && entryStyles.compactTitle]} accessibilityRole="header" accessibilityLiveRegion="polite" testID="onboarding-title">{slide.title}</Text>
          <Text style={[s.description, imageWidth < 360 && s.compactDescription]} testID="onboarding-description">{slide.description}</Text>
        </View>
      </Animated.View>
    </ScrollView>
    <View style={s.footer} testID="onboarding-actions">
      <View style={s.progressRow}>
        {page > 0 && <TouchableOpacity style={s.back} onPress={() => changePage(page - 1)}
          accessibilityRole="button" accessibilityLabel="Étape précédente" testID="onboarding-back">
          <Ionicons name="arrow-back" size={20} color={c.muted} />
        </TouchableOpacity>}
        <View style={s.dots} accessible accessibilityLabel={`Étape ${page + 1} sur ${ONBOARDING_SLIDES.length}`}>
          {ONBOARDING_SLIDES.map((item, index) => <View key={item.id} style={[s.dot, index === page && s.currentDot]} />)}
        </View>
      </View>
      {error && <Text style={s.error} accessibilityRole="alert">{error}</Text>}
      <TouchableOpacity activeOpacity={0.8} onPress={() => page === ONBOARDING_SLIDES.length - 1 ? complete() : changePage(page + 1)}
        accessibilityRole="button" accessibilityLabel={page === ONBOARDING_SLIDES.length - 1 ? 'Commencer' : 'Suivant'} testID="onboarding-next">
        <LinearGradient {...actionGradient} style={entryStyles.primary}>
          <Text style={entryStyles.primaryText}>{page === ONBOARDING_SLIDES.length - 1 ? 'Commencer' : 'Suivant'}</Text>
          <Ionicons name="arrow-forward" size={20} color={c.white} />
        </LinearGradient>
      </TouchableOpacity>
      <TouchableOpacity style={s.skip} onPress={complete} accessibilityRole="button" accessibilityLabel="Passer l’introduction" testID="onboarding-skip">
        <Text style={s.skipText}>Passer</Text>
      </TouchableOpacity>
    </View>
  </SafeAreaView>;
}
