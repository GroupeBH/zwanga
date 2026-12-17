import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

/** Secondary information of a case, closed until asked for. */
export function CaseDisclosure({ title, icon, children }: React.PropsWithChildren<{
  title: string; icon: React.ComponentProps<typeof Ionicons>['name'];
}>) {
  const [expanded, setExpanded] = useState(false);
  return <View style={c.box}>
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded }}
      style={c.row} onPress={() => setExpanded(!expanded)}>
      <Ionicons name={icon} size={20} color="#596B76" />
      <Text style={c.title}>{title}</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color="#596B76" />
    </TouchableOpacity>
    {expanded && <View style={c.body}>{children}</View>}
  </View>;
}

const c = StyleSheet.create({
  box: { borderWidth: 1, borderColor: '#E3E8EC', borderRadius: 14, paddingHorizontal: 14 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, color: '#172D3B', fontSize: 15, fontWeight: '600' },
  body: { gap: 10, paddingBottom: 14 },
});
