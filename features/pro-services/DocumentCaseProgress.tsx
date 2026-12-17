import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ProCase } from '@/types/proServices';
import { documentNews, documentPresentation, documentProgress } from './documentPresentation';
import { DocumentIllustration } from './DocumentIllustration';

export function DocumentCaseProgress({ item, action }: { item: ProCase; action?: React.ReactNode }) {
  const progress = documentProgress(item.status);
  return <View style={d.summary} testID="document-case-progress">
    <View style={d.statusRow}>
      <Text accessibilityRole="header" style={d.title}>{progress.title}</Text>
      {action}
    </View>
    <Text style={d.next}>{progress.next}</Text>
    {progress.stage >= 0 && <View style={d.progress} accessible accessibilityLabel={`Étape : ${progress.stages[progress.stage]}`}>
      <View style={d.stages}>
        {progress.stages.map((label, index) => <View key={label} style={d.stage}>
          <View style={[d.track, index <= progress.stage && d.trackActive]} />
        </View>)}
      </View>
      <Text style={d.caption}>Étape {progress.stage + 1} sur {progress.stages.length} · {progress.stages[progress.stage]}</Text>
    </View>}
  </View>;
}

export function RequestedDocuments({ codes, options = [] }: { codes: string[]; options?: { code: string; label: string }[] }) {
  return <View style={{ gap: 8 }}>
    {[...new Set(codes)].map(code => <View key={code} style={d.document}>
      <DocumentIllustration code={code} size={64} />
      <Text style={[d.body, d.flex]}>{documentPresentation(code, options.find(doc => doc.code === code)?.label).label}</Text>
    </View>)}
  </View>;
}

export function DocumentCaseNews({ events }: { events: ProCase['events'] }) {
  const news = documentNews(events);
  if (!news.length) return null;
  return <View style={d.news}>
    {news.map(event => <View key={event.id} style={d.event}>
      <View style={d.dot} /><View style={d.flex}>
        <Text style={d.body}>{event.label}</Text>
        <Text style={d.caption}>{new Date(event.createdAt).toLocaleString('fr-FR')}</Text>
      </View>
    </View>)}
  </View>;
}
const d = StyleSheet.create({
  summary: { gap: 6 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8 },
  title: { color: '#172D3B', fontSize: 19, fontWeight: '700', flexShrink: 1 },
  next: { color: '#455B68', fontSize: 14, lineHeight: 20 },
  body: { color: '#455B68', fontSize: 15, lineHeight: 22 }, caption: { color: '#596B76', fontSize: 12 },
  progress: { gap: 5, marginTop: 4 }, stages: { flexDirection: 'row', gap: 5 }, stage: { flex: 1 },
  track: { height: 4, borderRadius: 3, backgroundColor: '#E4DDD7' }, trackActive: { backgroundColor: '#C34412' },
  document: { flexDirection: 'row', alignItems: 'center', gap: 12 }, flex: { flex: 1, minWidth: 0 },
  news: { gap: 14 }, event: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#C34412', marginTop: 7 },
});
