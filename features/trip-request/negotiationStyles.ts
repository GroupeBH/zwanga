import { StyleSheet } from 'react-native';

export const negotiationStyles = StyleSheet.create({
  button: {
    minHeight: 48, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF3E9',
    borderWidth: 1, borderColor: '#E99466',
  },
  label: { textAlign: 'center', fontSize: 16, fontWeight: '700', color: '#A6370C' },
  budget: { color: '#344054', fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
