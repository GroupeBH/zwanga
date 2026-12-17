import { StyleSheet } from 'react-native';

// Local to the public welcome screen: do not recolor the signed-in application.
export const WELCOME_COLORS = {
  orange: '#FF763D',
  action: '#D3440D',
  orangeText: '#FFAD77',
  background: '#0B0C0E',
  ink: '#F8F8F9',
  muted: '#ACB1B9',
  surface: '#151619',
  border: '#505154',
  green: '#66D491',
  white: '#FFFFFF',
};

const c = WELCOME_COLORS;
export const welcomeStyles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.background },
  scroll: { flex: 1 },
  content: { flexGrow: 1 },
  body: { width: '100%', maxWidth: 528, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 6, paddingBottom: 8 },
  compactBody: { paddingHorizontal: 20, paddingTop: 6 },
  title: { fontSize: 30, lineHeight: 34, fontWeight: '700', letterSpacing: -0.6, color: c.ink },
  subtitle: { marginTop: 12, fontSize: 16, lineHeight: 22, color: c.muted },
  benefits: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 10, marginTop: 18 },
  benefit: { width: '46%', flexGrow: 1, minHeight: 26, gap: 8, flexDirection: 'row', alignItems: 'center' },
  stackedBenefit: { width: '100%' },
  benefitIcon: { width: 20, alignItems: 'center', justifyContent: 'center' },
  benefitText: { flex: 1, fontSize: 14, lineHeight: 18, fontWeight: '500', color: c.ink },
  location: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 10, marginTop: 6 },
  locationText: { flex: 1, fontSize: 12, lineHeight: 18, color: c.muted },
  locationDetail: { fontSize: 13, lineHeight: 20, color: c.muted, marginBottom: 14 },
  actions: { gap: 9, paddingTop: 8 },
  primary: { minHeight: 55, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 28, backgroundColor: c.action, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12 },
  primaryText: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: c.white, flexShrink: 1, textAlign: 'center' },
  secondary: { minHeight: 50, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 28, borderWidth: 1, borderColor: c.border, justifyContent: 'center', alignItems: 'center', backgroundColor: c.surface },
  secondaryText: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: c.ink, textAlign: 'center' },
  legalLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, marginTop: 1 },
  legal: { fontSize: 12, lineHeight: 18, textAlign: 'center', color: c.muted },
  legalEmphasis: { color: c.muted, textDecorationLine: 'underline' },
  preferences: { minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  preferencesText: { fontSize: 12, lineHeight: 18, color: c.muted, flexShrink: 1 },
  hiddenPreferences: { display: 'none' },
  disabled: { opacity: 0.65 },
  error: { fontSize: 13, lineHeight: 18, color: '#FFACA6' },
});
