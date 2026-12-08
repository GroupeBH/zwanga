import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ICON_BUTTON_TARGET } from '@/constants/accessibility';
import { Colors } from '@/constants/styles';
import type { FavoriteLocation } from '@/types';
import { styles } from '../screen-styles/app/favorite-locations/index';

type Props = {
  location: FavoriteLocation;
  hasBorder: boolean;
  isDeleting: boolean;
  onEdit: (location: FavoriteLocation) => void;
  onDelete: (location: FavoriteLocation) => void;
};

export function FavoriteLocationCard({ location, hasBorder, isDeleting, onEdit, onDelete }: Props) {
  return (
    <TouchableOpacity
      style={[styles.locationCard, hasBorder && styles.locationCardBorder]}
      onPress={() => onEdit(location)}
    >
      <View style={styles.locationContent}>
        <View style={styles.locationHeader}>
          <Text style={styles.locationName}>
            {location.name}
            {location.isDefault && <Text style={styles.defaultBadge}> • Par défaut</Text>}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Supprimer le lieu ${location.name}`}
            style={ICON_BUTTON_TARGET}
            onPress={(e) => {
              e.stopPropagation();
              onDelete(location);
            }}
            disabled={isDeleting}
          >
            <Ionicons name="trash-outline" size={18} color={Colors.danger} />
          </TouchableOpacity>
        </View>
        <Text style={styles.locationAddress} numberOfLines={2}>{location.address}</Text>
        {location.notes && <Text style={styles.locationNotes} numberOfLines={1}>{location.notes}</Text>}
      </View>
    </TouchableOpacity>
  );
}
