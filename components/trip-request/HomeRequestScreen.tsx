import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FormScreen } from '@/components/forms/FormLayout';
import { LocationPickerContent } from '@/components/LocationPickerModal';
import { ACTION_COLORS } from '@/constants/actionColors';
import { Colors } from '@/constants/styles';
import { homeRequestStyles as s } from '@/features/trip-request/homeRequestStyles';
import { requestSubmitLabel } from '@/features/trip-request/requestFormModel';
import { useHomeRequestFlow } from '@/hooks/trip-request/useHomeRequestFlow';
import type { RequestTripController } from '@/hooks/trip-request/useRequestTripController';
import type { useRequestFormNavigation } from '@/hooks/trip-request/useRequestFormNavigation';
import { RequestBudgetFields } from './RequestBudgetFields';
import { RequestDatePickerModal } from './RequestDatePickerModal';
import { RequestSuccessModal } from './RequestSuccessModal';
import { DirectDriverNotice } from './DirectDriverNotice';
import { RequestPassengerChoice } from './RequestPassengerChoice';
import { HomeRequestChoices } from './HomeRequestChoices';
import { HomeRequestExtras } from './HomeRequestExtras';
import { HomeRequestMap } from './HomeRequestMap';
import { RequestReferenceField } from './RequestReferenceField';
import { missingRequestReference, requiresRequestReference } from '@/features/trip-request/requestReference';

type Props = { form: RequestTripController; navigation: ReturnType<typeof useRequestFormNavigation> };

export function HomeRequestScreen({ form, navigation }: Props) {
  const flow = useHomeRequestFlow(form);
  const { height, fontScale } = useWindowDimensions();
  const [showRouteMap, setShowRouteMap] = useState(false);
  if (flow.pickerTarget) {
    const departure = flow.pickerTarget === 'departure';
    return <FormScreen style={s.screen}>
      <LocationPickerContent key={flow.pickerTarget} visible active={form.isScreenActive}
        mapEnabled={form.hasAppliedRoutePrefill && form.isScreenActive}
        compact={height < 650 || fontScale > 1.2}
        title={form.traveller?.draft ? (departure ? 'Départ de l’invité' : 'Destination de l’invité') : departure ? 'D’où partez-vous ?' : 'Où allez-vous ?'}
        contextLabel={departure ? `Arrivée : ${form.arrivalAddress}` : form.departureLocation ? `Départ : ${form.departureAddress}` : undefined}
        confirmLabel={form.traveller?.draft ? 'Choisir ce lieu' : departure ? 'Me chercher ici' : 'Aller ici'}
        initialLocation={departure ? form.departureLocation : form.arrivalLocation}
        focusSearchOnOpen={!departure && !form.arrivalLocation} autoLocateOnOpen={false}
        onClose={flow.closePicker} onSelect={flow.onSelect} />
    </FormScreen>;
  }
  const ready = Boolean(form.departureLocation && form.arrivalLocation);
  const disabled = flow.locked || !ready || !form.canSubmitRequestDetails;
  const label = !ready ? 'Recherche de votre position…' : requestSubmitLabel(form,
    !form.hasChosenDepartureTime ? 'Choisir l’heure de départ' : form.primaryLabel);
  return <FormScreen style={s.screen}>
    <View style={s.header}>
      <TouchableOpacity style={s.back} onPress={flow.handleBack} disabled={flow.locked}
        accessibilityRole="button" accessibilityLabel="Retour à l’accueil" accessibilityState={{ disabled: flow.locked }}>
        <Ionicons name="chevron-back" size={24} color={ACTION_COLORS.blue} />
      </TouchableOpacity>
      <Text style={s.title}>{form.isDestinationRecovery ? 'Votre nouvelle course' : 'Votre commande'}</Text>
    </View>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView ref={navigation.scrollRef} style={s.flex} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        testID="home-request-content" pointerEvents={flow.locked ? 'none' : 'auto'}
        accessibilityElementsHidden={flow.locked} importantForAccessibility={flow.locked ? 'no-hide-descendants' : 'auto'}>
        {!form.isDestinationRecovery && form.traveller && <View style={s.traveller}><RequestPassengerChoice form={form} /></View>}
        <View style={s.route}>
          {(['departure', 'arrival'] as const).map(target => {
            const address = target === 'departure' ? form.departureAddress : form.arrivalAddress;
            const title = form.traveller?.draft ? (target === 'departure' ? 'Départ de l’invité' : 'Arrivée de l’invité')
              : target === 'departure' ? 'Départ' : 'Arrivée';
            const required = requiresRequestReference(address, target === 'departure' ? form.departureLocation : form.arrivalLocation);
            return <View key={target}><TouchableOpacity style={s.location} onPress={() => flow.openPicker(target)}
              disabled={flow.locked || (form.isDestinationRecovery && target === 'arrival')} accessibilityRole="button"
              accessibilityState={{ disabled: flow.locked || (form.isDestinationRecovery && target === 'arrival') }}
              accessibilityLabel={`${title} : ${address || 'Votre position'}${form.isDestinationRecovery && target === 'arrival' ? '' : '. Modifier'}`}>
              <Ionicons name={target === 'departure' ? 'locate-outline' : 'location-outline'} size={20}
                color={target === 'departure' ? ACTION_COLORS.blue : ACTION_COLORS.orange} />
              <View style={s.locationCopy}><Text style={s.label}>{title}</Text>
                <Text style={s.locationText} numberOfLines={2}>{address || 'Recherche de votre position…'}</Text>
              </View>
              {!(form.isDestinationRecovery && target === 'arrival') && <Ionicons name="pencil-outline" size={16} color={Colors.gray[600]} />}
            </TouchableOpacity>
              {required && <RequestReferenceField target={target} required disabled={flow.locked}
                value={target === 'departure' ? form.departureReference : form.arrivalReference}
                onChangeText={target === 'departure' ? form.setDepartureReference : form.setArrivalReference} />}
            </View>;
          })}
        </View>
        {ready && <View>
          <TouchableOpacity style={s.routeToggle} testID="home-request-route-toggle" disabled={flow.locked}
            accessibilityRole="button" accessibilityState={{ expanded: showRouteMap, disabled: flow.locked }}
            onPress={() => { if (!flow.locked) setShowRouteMap(value => !value); }}>
            <Ionicons name="map-outline" size={18} color={ACTION_COLORS.orange} />
            <Text style={s.routeToggleText}>{showRouteMap ? 'Masquer l’itinéraire' : 'Voir l’itinéraire'}
              {!form.isRouteLoading && form.routeDistanceLabel ? <Text style={s.routeDistance}> · {form.routeDistanceLabel}</Text> : null}
            </Text>
            <Ionicons name={showRouteMap ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.gray[600]} />
          </TouchableOpacity>
          {showRouteMap && <HomeRequestMap departureLocation={form.departureLocation} arrivalLocation={form.arrivalLocation}
            routeCoordinates={form.routeCoordinates} routePreviewRegion={form.routePreviewRegion}
            routeDistanceLabel={form.routeDistanceLabel} isRouteLoading={form.isRouteLoading}
            enabled={form.isScreenActive} height={Math.max(120, Math.min(180, height * (fontScale > 1.2 ? 0.18 : 0.21)))} />}
        </View>}
        <View style={s.content}>
          {form.isDestinationRecovery && <Text style={s.summary}>Départ immédiat · Autre conducteur · Nouveau tarif. Le solde précédent reste dû.</Text>}
          <DirectDriverNotice prefill={form.directDriverPrefill} driver={form.targetDriver} disabled={flow.locked} />
          <HomeRequestChoices form={form} />
          {ready && <RequestBudgetFields {...form} compact section="price" />}
          <HomeRequestExtras form={form} />
        </View>
      </ScrollView>
      {!form.isRequestSuccessVisible && <View style={s.footer} testID="home-request-footer">
        {form.submissionError && <Text style={s.error} accessibilityLiveRegion="polite">{form.submissionError}</Text>}
        <TouchableOpacity style={[s.submit, disabled && s.disabled]} disabled={disabled} accessibilityRole="button"
          accessibilityState={{ disabled, busy: form.isCreating || !ready }} onPress={() => {
            if (missingRequestReference(form.departureAddress, form.departureReference, form.departureLocation) ||
              missingRequestReference(form.arrivalAddress, form.arrivalReference, form.arrivalLocation)) {
              navigation.scrollRef.current?.scrollTo({ y: 0, animated: true });
            }
            flow.submit();
          }}>
          {form.isCreating ? <ActivityIndicator color={Colors.white} /> : <Text style={s.submitText}>{label}</Text>}
        </TouchableOpacity>
      </View>}
    </KeyboardAvoidingView>
    <RequestDatePickerModal iosPickerValue={form.iosPickerValue} handleIosPickerChange={form.handleIosPickerChange}
      insets={form.insets} iosPickerMode={form.iosPickerMode} closeDatePicker={form.closeDatePicker} confirmIosPicker={form.confirmIosPicker} />
    <RequestSuccessModal createdRequestId={form.createdRequestId} goHomeAfterRequestSuccess={form.goHomeAfterRequestSuccess}
      goToRequestSuccessDetail={form.goToRequestSuccessDetail} insets={form.insets} isRequestSuccessVisible={form.isRequestSuccessVisible}
      isResolvingSentRequest={form.isResolvingSentRequest} requestSuccessDetailLabel={form.requestSuccessDetailLabel}
      requestSuccessText={form.requestSuccessText} />
  </FormScreen>;
}
