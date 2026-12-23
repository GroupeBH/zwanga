import { styles } from '../features/screen-styles/app/edit-profile/index';
import { ICON_BUTTON_TARGET } from '@/constants/accessibility';
import { Colors } from '@/constants/styles';
import { GenderSelector } from '@/components/GenderSelector';
import { useProfilePhoto } from '@/hooks/useProfilePhoto';
import { useGetKycStatusQuery, useGetProfileSummaryQuery, useUpdateUserMutation } from '@/store/api/userApi';
import { useAppDispatch } from '@/store/hooks';
import { updateUser as updateUserAction } from '@/store/slices/authSlice';
import type { DriverCategory, UserGender } from '@/types';
import { DriverCategoryPicker } from '@/components/profile/DriverCategoryPicker';
import { getApiErrorMessage } from '@/utils/errorHelpers';
import { normalizeLegalName } from '@/utils/legalIdentity';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { RideModal as Modal } from '@/features/navigation/RideModal';
import { useScreenIsActive } from '@/hooks/useAppIsActive';
import { getTokenSessionVersion } from '@/services/tokenSession';
import { isDriverAccount } from '@/utils/accountRole';
import Animated, { FadeInDown } from '@/utils/reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function EditProfileScreen() {
  const active = useScreenIsActive();
  const mounted = useRef(true);
  const view = useRef({ active, epoch: 0 });
  if (view.current.active !== active) view.current = { active, epoch: view.current.epoch + 1 };
  const saving = useRef(false);
  const leaveAfterDismiss = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { data: profileSummary, isLoading: summaryLoading, refetch } = useGetProfileSummaryQuery();
  const { data: kycStatus } = useGetKycStatusQuery();
  const [updateUserMutation, { isLoading: isSaving }] = useUpdateUserMutation();
  const { changeProfilePhoto, isUploading } = useProfilePhoto();

  const user = profileSummary?.user;
  const isLegalIdentityLocked = kycStatus?.status === 'approved';

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [gender, setGender] = useState<UserGender | null>(null);
  const [driverCategory, setDriverCategory] = useState<DriverCategory | null>(null);
  const [feedback, setFeedback] = useState<{ visible: boolean; success: boolean; message: string }>({
    visible: false,
    success: false,
    message: '',
  });

  const previousProfile = useRef<typeof user>(undefined);
  useEffect(() => {
    if (!active) { leaveAfterDismiss.current = false; setFeedback(previous => ({ ...previous, visible: false })); }
  }, [active]);
  useEffect(() => {
    if (!user) return;
    const previous = previousProfile.current;
    const sameAccount = previous?.id === user.id;
    // A photo refetch must not erase personal fields currently being edited.
    setFirstName(current => sameAccount && current !== (previous?.firstName ?? '') ? current : user.firstName ?? '');
    setLastName(current => sameAccount && current !== (previous?.lastName ?? '') ? current : user.lastName ?? '');
    setGender(current => sameAccount && current !== (previous?.gender ?? null) ? current : user.gender ?? null);
    setDriverCategory(current => sameAccount && current !== (previous?.driverCategory ?? null) ? current : user.driverCategory ?? null);
    previousProfile.current = user;
  }, [user]);

  const isCurrentlyDriver = isDriverAccount(user);
  const hasDriverProfile = isCurrentlyDriver || Boolean(user?.driverOnboardingRequestedAt);

  const handleSave = async () => {
    if (!active || saving.current) return;
    const version = getTokenSessionVersion();
    const epoch = view.current.epoch;
    const current = () => mounted.current && version === getTokenSessionVersion();
    const canPresent = () => current() && view.current.active && view.current.epoch === epoch;
    const legalFirstName = normalizeLegalName(firstName);
    const legalLastName = normalizeLegalName(lastName);

    if (!legalFirstName || !legalLastName) {
      setFeedback({
        visible: true,
        success: false,
        message: 'Merci de renseigner votre prénom et votre nom.',
      });
      return;
    }
    saving.current = true;
    try {
      const formData = new FormData();
      if (!isLegalIdentityLocked) {
        formData.append('firstName', legalFirstName);
        formData.append('lastName', legalLastName);
      }
      if (gender) formData.append('gender', gender);
      if (hasDriverProfile && driverCategory) formData.append('driverCategory', driverCategory);
      // Editing personal information never requests or changes a driver role.
      const updated = await updateUserMutation(formData).unwrap();
      if (!current()) return;
      dispatch(
        updateUserAction({
          id: updated.id,
          name: `${updated.firstName ?? ''} ${updated.lastName ?? ''}`.trim() || updated.name,
          firstName: updated.firstName,
          lastName: updated.lastName,
          phone: updated.phone,
          gender: updated.gender,
          driverCategory: updated.driverCategory,
          avatar: updated.profilePicture ?? updated.avatar,
          profilePicture: updated.profilePicture,
          updatedAt: updated.updatedAt,
        }),
      );
      void refetch();
      if (!canPresent()) return;
      setFeedback({
        visible: true,
        success: true,
        message: 'Profil mis à jour avec succès.',
      });
    } catch (error: any) {
      if (!canPresent()) return;
      setFeedback({
        visible: true,
        success: false,
        message: getApiErrorMessage(error, 'Impossible de sauvegarder les informations.'),
      });
    } finally { saving.current = false; }
  };

  const handleChangePhoto = async () => {
    if (await changeProfilePhoto()) void refetch();
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retour" onPress={() => router.back()} style={[styles.backButton, ICON_BUTTON_TARGET]}>
            <Ionicons name="arrow-back" size={24} color={Colors.gray[900]} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Modifier mon profil</Text>
          <View style={styles.backButton} />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Photo de profil</Text>
          <TouchableOpacity
            onPress={handleChangePhoto}
            style={styles.photoButton}
            disabled={isUploading}
          >
            {isUploading ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <>
                <Ionicons name="camera" size={18} color={Colors.white} />
                <Text style={styles.photoButtonText}>Changer ma photo</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        <Animated.View entering={FadeInDown.delay(100)} style={styles.card}>
          <Text style={styles.sectionTitle}>Informations personnelles</Text>
          <View style={styles.legalIdentityNotice}>
            <Ionicons
              name={isLegalIdentityLocked ? 'lock-closed-outline' : 'id-card-outline'}
              size={19}
              color={isLegalIdentityLocked ? Colors.success : Colors.primary}
            />
            <Text style={styles.legalIdentityNoticeText}>
              {isLegalIdentityLocked
                ? 'Vos noms sont protégés après la vérification de votre identité. Contactez le support pour signaler un changement légal.'
                : 'Saisissez vos prénom(s) et votre nom comme sur votre pièce d’identité. Le post-nom est facultatif.'}
            </Text>
          </View>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Prénom(s)</Text>
            <TextInput
              style={[styles.input, isLegalIdentityLocked && styles.inputLocked]}
              placeholder="Prénom(s)"
              placeholderTextColor={Colors.gray[400]}
              value={firstName}
              onChangeText={setFirstName}
              autoCapitalize="words"
              editable={!isLegalIdentityLocked}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Nom</Text>
            <TextInput
              style={[styles.input, isLegalIdentityLocked && styles.inputLocked]}
              placeholder="Nom (post-nom facultatif)"
              placeholderTextColor={Colors.gray[400]}
              value={lastName}
              onChangeText={setLastName}
              autoCapitalize="words"
              editable={!isLegalIdentityLocked}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Téléphone</Text>
            <TextInput
              style={styles.input}
              placeholder="Téléphone"
              placeholderTextColor={Colors.gray[400]}
              accessibilityLabel="Numéro de téléphone"
              value={user?.phone ?? ''}
              editable={false}
            />
            <TouchableOpacity accessibilityRole="link" style={{ minHeight: 48, justifyContent: 'center' }}
              onPress={() => router.push('/support')}>
              <Text style={styles.legalIdentityNoticeText}>Contacter le support pour changer de numéro</Text>
            </TouchableOpacity>
          </View>
          <GenderSelector value={gender} onChange={setGender} />
        </Animated.View>

        {hasDriverProfile && <View style={styles.card}>
          <DriverCategoryPicker value={driverCategory} onChange={setDriverCategory} disabled={isSaving} />
        </View>}
        <Animated.View entering={FadeInDown.delay(200)} style={styles.card}>
          <View style={styles.toggleRow}>
            <View style={styles.toggleText}>
              <View style={styles.titleRow}>
                <Text style={styles.sectionTitle}>Devenir conducteur</Text>
                {isCurrentlyDriver && (
                  <View style={styles.driverBadge}>
                    <Ionicons name="checkmark-circle" size={14} color={Colors.success} />
                    <Text style={styles.badgeText}>Actif</Text>
                  </View>
                )}
              </View>
              <Text style={styles.sectionSubtitle}>
                {isCurrentlyDriver
                  ? 'Vous êtes conducteur. Vous pouvez proposer des trajets sur Zwanga.'
                  : 'Vérifiez votre identité puis ajoutez un véhicule dans le parcours conducteur. Modifier ce profil ne change pas votre statut.'}
              </Text>
            </View>
          </View>

          {isCurrentlyDriver && (
            <View style={[styles.driverCard, styles.driverCardActive]}>
              <View style={styles.driverCardHeader}>
                <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
                <Text style={styles.driverCardTitle}>Profil conducteur actif</Text>
              </View>
              <Text style={styles.driverCardText}>
                Vous pouvez publier des trajets et recevoir des réservations. Gérez votre véhicule depuis votre profil.
              </Text>
              <TouchableOpacity
                style={styles.driverButton}
                onPress={() => router.push('/profile')}
              >
                <Ionicons name="car" size={16} color={Colors.primary} />
                <Text style={styles.driverButtonText}>Voir mon profil</Text>
              </TouchableOpacity>
            </View>
          )}

          {!isCurrentlyDriver && (
            <View style={styles.driverCard}>
              <View style={styles.driverCardHeader}>
                <Ionicons name="information-circle" size={20} color={Colors.warning} />
                <Text style={styles.driverCardTitle}>Étapes pour devenir conducteur</Text>
              </View>
              <View style={styles.stepsList}>
                <View style={styles.stepItem}>
                  <Ionicons name="shield-checkmark-outline" size={16} color={Colors.primary} />
                  <Text style={styles.stepText}>Vérifier mon identité</Text>
                </View>
                <View style={styles.stepItem}>
                  <Ionicons name="car-outline" size={16} color={Colors.primary} />
                  <Text style={styles.stepText}>Ajouter un véhicule</Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.driverButton}
                onPress={() => router.push({ pathname: '/(tabs)/profile', params: { openDriverOnboarding: '1' } })}
              >
                <Ionicons name="car" size={16} color={Colors.primary} />
                <Text style={styles.driverButtonText}>Commencer maintenant</Text>
              </TouchableOpacity>
            </View>
          )}
        </Animated.View>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          style={[styles.saveButton, (isSaving || summaryLoading) && styles.saveButtonDisabled]}
          onPress={handleSave}
          disabled={isSaving || summaryLoading}
        >
          {isSaving ? (
            <ActivityIndicator color={Colors.white} />
          ) : (
            <Text style={styles.saveButtonText}>Enregistrer</Text>
          )}
        </TouchableOpacity>
      </View>

      <Modal inApp visible={active && feedback.visible} transparent animationType="fade"
        onRequestClose={() => setFeedback(previous => ({ ...previous, visible: false }))}
        onDismiss={() => {
          if (!leaveAfterDismiss.current) return;
          leaveAfterDismiss.current = false;
          if (active) { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/profile'); }
        }}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View
              style={[
                styles.modalIconWrapper,
                feedback.success ? styles.modalIconSuccess : styles.modalIconError,
              ]}
            >
              <Ionicons
                name={feedback.success ? 'checkmark-circle' : 'close-circle'}
                size={32}
                color={Colors.white}
              />
            </View>
            <Text style={styles.modalTitle}>{feedback.success ? 'Succès' : 'Oops…'}</Text>
            <Text style={styles.modalMessage}>{feedback.message}</Text>
            <TouchableOpacity
              style={styles.modalButton}
              onPress={() => {
                leaveAfterDismiss.current = feedback.success;
                setFeedback((prev) => ({ ...prev, visible: false }));
              }}
            >
              <Text style={styles.modalButtonText}>OK</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
