import { StyleSheet } from 'react-native';
import { WELCOME_COLORS as c } from './authWelcomeStyles';

export const onboardingStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  overlayBrand: { position: 'absolute', top: 0, zIndex: 1 },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  scene: { alignSelf: 'center', overflow: 'hidden', backgroundColor: c.background },
  caption: { position: 'absolute', bottom: 10, left: 24, right: 24, flexDirection: 'row', gap: 8, alignItems: 'center' },
  captionText: { flex: 1, color: '#D2DBE7', fontSize: 13, lineHeight: 18, fontWeight: '500' },
  copy: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 12, width: '100%', maxWidth: 576, alignSelf: 'center' },
  compactCopy: { paddingTop: 8, paddingHorizontal: 20 },
  description: { color: c.muted, fontSize: 16, lineHeight: 22, marginTop: 12 },
  compactDescription: { fontSize: 14, lineHeight: 20 },
  footer: { width: '100%', maxWidth: 576, alignSelf: 'center', paddingHorizontal: 24, paddingBottom: 2, backgroundColor: c.background },
  progressRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', minHeight: 44 },
  back: { position: 'absolute', left: 0, minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  dots: { flexDirection: 'row', gap: 7, paddingVertical: 12 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#56657B' },
  currentDot: { width: 22, backgroundColor: c.orange },
  skip: { minHeight: 48, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  skipText: { color: '#C4CDDB', fontSize: 15, lineHeight: 22, fontWeight: '500' },
  error: { color: '#FFACA6', fontSize: 13, lineHeight: 18, marginBottom: 8 },
});
