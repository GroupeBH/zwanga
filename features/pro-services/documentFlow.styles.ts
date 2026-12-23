import type { ImageStyle, TextStyle, ViewStyle } from 'react-native';

// Plain objects rather than StyleSheet.create: the signing steps are also loaded by
// lightweight react-native test doubles. React Native accepts both forms.
const view = (style: ViewStyle) => style;
const text = (style: TextStyle) => style;
const image = (style: ImageStyle) => style;

/** Shared palette of the document request flow (contrast on white ≥ 4.5:1 for text). */
export const flow = {
  ink: '#172D3B',
  body: '#556570',
  muted: '#5B6B77', // ≥ 5:1 on white and on the tinted cards
  line: '#E4EAEE',
  placeholder: '#66757F', // 4.5:1 on the input fill
  accent: '#D84D16',
  accentText: '#A83B13',
  tint: '#FFF3EA',
  done: '#206547',
  doneTint: '#F1F8F4',
};

export const d = {
  progress: view({ gap: 8 }),
  progressHead: view({ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12, rowGap: 2 }),
  progressStep: text({ color: flow.accentText, fontSize: 13, lineHeight: 18, fontWeight: '700' }),
  progressNext: text({ color: flow.muted, fontSize: 13, lineHeight: 18, flexShrink: 1 }),
  progressTrack: view({ flexDirection: 'row', gap: 6 }),
  progressSegment: view({ flex: 1, height: 4, borderRadius: 2, backgroundColor: '#E6ECEF' }),
  progressActive: view({ backgroundColor: flow.accent }),
  intro: view({ gap: 6 }),
  title: text({ fontSize: 24, lineHeight: 31, fontWeight: '700', color: flow.ink }),
  subtitle: text({ fontSize: 15, lineHeight: 22, color: flow.body }),
  card: view({ padding: 14, gap: 10, borderRadius: 16, borderWidth: 1, borderColor: flow.line, backgroundColor: '#FFF' }),
  cardDone: view({ borderColor: '#A9D3BA', backgroundColor: flow.doneTint }),
  highlight: view({ padding: 16, gap: 6, borderRadius: 18, backgroundColor: flow.tint }),
  notice: view({ flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14, borderRadius: 14, backgroundColor: '#F0F5F7' }),
  eyebrow: text({ color: '#A84318', fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' }),
  amount: text({ fontSize: 30, lineHeight: 36, fontWeight: '800', color: flow.ink }),
  row: view({ flexDirection: 'row', alignItems: 'center', gap: 10 }),
  top: view({ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }),
  flex: view({ flex: 1, minWidth: 0 }),
  fill: text({ flex: 1, minWidth: 0 }),
  line: view({ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8, rowGap: 2 }),
  lineLabel: text({ flexGrow: 1, flexShrink: 1, flexBasis: '55%', color: '#344A58', fontSize: 15, lineHeight: 21 }),
  lineValue: text({ color: flow.ink, fontSize: 15, lineHeight: 21, fontWeight: '700' }),
  divider: view({ height: 1, backgroundColor: flow.line }),
  label: text({ fontSize: 15, lineHeight: 21, fontWeight: '700', color: flow.ink }),
  body: text({ fontSize: 15, lineHeight: 22, color: flow.body }),
  small: text({ fontSize: 13, lineHeight: 19, color: flow.muted }),
  field: view({ gap: 6 }),
  pair: view({ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 16 }),
  half: view({ flexGrow: 1, flexShrink: 1, flexBasis: 140 }),
  input: text({ minHeight: 52, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, borderWidth: 1,
    borderColor: '#CED8DF', backgroundColor: '#F8FAFB', color: flow.ink, fontSize: 16 }),
  inputLocked: text({ backgroundColor: '#EEF2F4', color: flow.body }),
  inputValid: text({ borderColor: '#4E9A6E', backgroundColor: '#FFF' }),
  chips: view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }),
  chip: view({ minHeight: 44, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 22, borderWidth: 1,
    borderColor: '#CED8DF', backgroundColor: '#FFF', justifyContent: 'center' }),
  chipSelected: view({ borderWidth: 2, paddingHorizontal: 15, borderColor: flow.accent, backgroundColor: flow.tint }),
  chipText: text({ color: '#344A58', fontSize: 15, lineHeight: 20, fontWeight: '600' }),
  chipTextSelected: text({ color: flow.accentText, fontWeight: '700' }),
  tag: view({ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: '#F0F5F7' }),
  tagText: text({ color: '#344A58', fontSize: 13, lineHeight: 18, fontWeight: '600' }),
  badge: view({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: flow.tint }),
  meter: view({ height: 6, borderRadius: 3, backgroundColor: '#E6ECEF', overflow: 'hidden' }),
  meterFill: view({ height: 6, borderRadius: 3, backgroundColor: '#2F8A57' }),
  photo: image({ height: 152, borderRadius: 10, backgroundColor: '#F0F5F7' }),
  paper: view({ padding: 16, gap: 14, borderRadius: 14, borderWidth: 1, borderColor: flow.line, backgroundColor: '#FCFCFA' }),
  status: text({ fontSize: 13, lineHeight: 18, fontWeight: '700' }),
  success: text({ color: flow.done, fontSize: 14, lineHeight: 20, fontWeight: '600', flexShrink: 1 }),
  error: text({ color: '#B42318', fontSize: 14, lineHeight: 20, flexShrink: 1 }),
};
