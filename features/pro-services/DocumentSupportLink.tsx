import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { s } from './ServiceLayout';

export function DocumentSupportLink({ compact = false }: { compact?: boolean }) {
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel="Contacter le support Zwanga"
    style={compact ? s.back : { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
    onPress={() => router.push('/support')}>
    <Ionicons name="chatbubble-ellipses-outline" size={22} color="#B34117" />
    {!compact && <Text style={[s.text, { color: '#B34117', flexShrink: 1 }]}>Une question ? Contacter Zwanga</Text>}
  </TouchableOpacity>;
}
