import { StyleSheet } from 'react-native';

// Shared by the public introduction and welcome only.
export const WELCOME_COLORS = {
  orange: '#FF681F',
  action: '#D63F00',
  orangeText: '#FFAD77',
  background: '#101723',
  transparent: 'rgba(16,23,35,0)',
  ink: '#FAFBFD',
  muted: '#AAB5C5',
  surface: '#192332',
  border: '#485569',
  green: '#68D597',
  white: '#FFFFFF',
};

const c = WELCOME_COLORS;
// Keep the vivid orange at the edges and a darker band under the white label.
export const actionGradient = {
  colors: ['#FF5700', c.action, c.action, '#FF5700'],
  locations: [0, 0.2, 0.8, 1],
  start: { x: 0, y: 0.5 },
  end: { x: 1, y: 0.5 },
} as const;

export const entryStyles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 22,
    width: '100%', maxWidth: 576, alignSelf: 'center' },
  logoFrame: { width: 26, height: 36, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  logo: { width: 54, height: 54 },
  brandCopy: { flex: 1 },
  brandName: { fontSize: 18, lineHeight: 22, fontWeight: '800', color: c.orange },
  tagline: { fontSize: 10, lineHeight: 14, color: '#C4CDDB' },
  title: { fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.6, color: c.ink },
  compactTitle: { fontSize: 25, lineHeight: 30 },
  primary: { minHeight: 56, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 40, overflow: 'hidden',
    backgroundColor: c.action, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12 },
  primaryText: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: c.white, flexShrink: 1, textAlign: 'center' },
});

export const welcomeStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  scroll: { flex: 1 },
  content: { flexGrow: 1 },
  body: { width: '100%', maxWidth: 576, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 6, paddingBottom: 4 },
  compactBody: { paddingHorizontal: 20 },
  subtitle: { marginTop: 12, fontSize: 16, lineHeight: 22, color: c.muted },
  benefits: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 6, marginTop: 16 },
  benefit: { width: '46%', flexGrow: 1, minHeight: 22, gap: 6, flexDirection: 'row', alignItems: 'center' },
  stackedBenefit: { width: '100%' },
  benefitIcon: { width: 20, alignItems: 'center', justifyContent: 'center' },
  benefitText: { flex: 1, fontSize: 14, lineHeight: 18, fontWeight: '500', color: c.ink },
  location: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 10, marginTop: 6 },
  locationText: { flex: 1, fontSize: 12, lineHeight: 18, color: c.muted },
  locationDetail: { fontSize: 13, lineHeight: 20, color: c.muted, marginBottom: 14 },
  actions: { gap: 8, paddingTop: 4 },
  secondary: { minHeight: 50, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 28, borderWidth: 1, borderColor: c.border, justifyContent: 'center', alignItems: 'center', backgroundColor: c.surface },
  secondaryText: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: c.ink, textAlign: 'center' },
  legalLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  legal: { fontSize: 12, lineHeight: 18, textAlign: 'center', color: c.muted },
  legalEmphasis: { color: c.muted, textDecorationLine: 'underline' },
  preferences: { minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  preferencesText: { fontSize: 12, lineHeight: 18, color: c.muted, flexShrink: 1 },
  hiddenPreferences: { display: 'none' },
  disabled: { opacity: 0.65 },
  error: { fontSize: 13, lineHeight: 18, color: '#FFACA6' },
});
