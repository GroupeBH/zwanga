import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CaseDisclosure } from './CaseDisclosure';
import { DocumentIllustration } from './DocumentIllustration';
import { documentPresentation } from './documentPresentation';
import { s } from './ServiceLayout';

/** The single list of a case's documents, with the price of each one when known. */
export function DocumentCostList({ codes, options = [], prices = {}, footer }: {
  codes: string[]; options?: { code: string; label: string }[];
  prices?: Record<string, string>; footer?: string;
}) {
  const list = [...new Set(codes)];
  if (!list.length) return null;
  return <CaseDisclosure title={`Mes documents · ${list.length}`} icon="documents-outline">
    {list.map(code => <View key={code} style={c.row}>
      <DocumentIllustration code={code} size={40} />
      <Text style={[s.text, c.name]}>{documentPresentation(code, options.find(doc => doc.code === code)?.label).label}</Text>
      {!!prices[code] && <Text style={c.price}>{prices[code]}</Text>}
    </View>)}
    {!!footer && <Text style={c.footer}>{footer}</Text>}
  </CaseDisclosure>;
}

const c = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  name: { flexGrow: 1, flexShrink: 1, flexBasis: '40%' },
  price: { color: '#172D3B', fontSize: 14, fontWeight: '700' },
  footer: { color: '#596B76', fontSize: 12, lineHeight: 18 },
});
