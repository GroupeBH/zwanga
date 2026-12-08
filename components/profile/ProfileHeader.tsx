import { Colors } from '@/constants/styles';
import { ACTION_COLORS } from '@/constants/actionColors';
import { driverCategoryLabel } from '@/features/profile/driverCategory';
import { styles } from '@/features/profile/ProfileHeader.styles';
import type { useProfileController } from '@/hooks/profile/useProfileController';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Image,
  Text,
  TouchableOpacity,
  View
} from 'react-native';

type Props = Pick<ReturnType<typeof useProfileController>,
  | 'changeProfilePhoto'
  | 'currentUser'
  | 'displaysDriverRole'
  | 'profileRoleLabel'
  | 'isPremiumActive'
  | 'isKycApproved'
  | 'isUploading'
  | 'router'
  | 'user'
>;

export function ProfileHeader({
  changeProfilePhoto,
  currentUser,
  displaysDriverRole,
  profileRoleLabel,
  isPremiumActive,
  isKycApproved,
  isUploading,
  router,
  user,
}: Props) {
  return (<View style={styles.header}>
    <View style={styles.headerTop}>
      <View style={styles.headerTitleGroup}>
        <View style={styles.headerTitleAccent} />
        <Text testID="profile-header-title" style={styles.headerTitle}>Mon profil</Text>
      </View>
      <View style={styles.headerActions}>
        {displaysDriverRole && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Mon QR conducteur"
            accessibilityHint="Afficher votre code QR et votre fiche publique"
            style={styles.qrButton}
            activeOpacity={0.75}
            onPress={() => router.push('/driver-qr')}
          >
            <Ionicons name="qr-code-outline" size={22} color={ACTION_COLORS.orange} />
            <Text style={styles.qrButtonText}>Mon QR</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Ouvrir les paramètres"
          style={styles.settingsButton}
          onPress={() => router.push('/settings')}
        >
          <Ionicons name="settings-outline" size={22} color={Colors.gray[800]} />
        </TouchableOpacity>
      </View>
    </View>

    <View style={styles.userInfo}>
      <TouchableOpacity
        style={styles.avatarContainer}
        accessibilityRole="button"
        accessibilityLabel="Modifier la photo de profil"
        accessibilityState={{ disabled: isUploading, busy: isUploading }}
        onPress={changeProfilePhoto}
        disabled={isUploading}
        activeOpacity={0.8}
      >
        <View style={styles.avatarWrapper}>
          {currentUser?.profilePicture || user?.avatar ? (
            <Image
              source={{
                uri: currentUser?.profilePicture ?? user?.avatar ?? undefined,
              }}
              style={styles.avatarImage}
            />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Text style={styles.avatarEmoji}>👤</Text>
            </View>
          )}
          {isUploading && (
            <View style={styles.uploadingOverlay}>
              <ActivityIndicator size="small" color={Colors.white} />
            </View>
          )}
        </View>
        {isKycApproved && (
          <View style={styles.verifiedBadge}>
            <Ionicons name="checkmark-sharp" size={14} color={Colors.white} />
          </View>
        )}
        <View style={styles.cameraBadge} accessible={false} pointerEvents="none">
          <Ionicons name="camera" size={14} color={Colors.white} />
        </View>
      </TouchableOpacity>
      <View style={styles.userIdentityBlock}>
        <Text numberOfLines={1} style={styles.userName}>
          {currentUser?.name || 'Utilisateur'}
        </Text>
        <View style={styles.userPhoneRow}>
          <Ionicons name="call-outline" size={14} color={Colors.gray[500]} />
          <Text numberOfLines={1} style={styles.userPhone}>
            {currentUser?.phone || ''}
          </Text>
        </View>
        <View style={styles.userRoleRow}>
          <View style={styles.userRolePill}>
            <Ionicons
              name={displaysDriverRole ? 'car-outline' : 'person-outline'}
              size={12}
              color={Colors.primaryDark}
            />
            <Text style={styles.userRolePillText}>{profileRoleLabel}</Text>
          </View>
          {isPremiumActive ? (
            <View style={styles.userRolePill}>
              <Ionicons name="shield-checkmark-outline" size={12} color={Colors.primaryDark} />
              <Text style={styles.userRolePillText}>Pro</Text>
            </View>
          ) : null}
        </View>
        {driverCategoryLabel(currentUser?.driverCategory) && <Text style={styles.userPhone}>
          {driverCategoryLabel(currentUser?.driverCategory)}
        </Text>}
      </View>
    </View>
  </View>);
}
