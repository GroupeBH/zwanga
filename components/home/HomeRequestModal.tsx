import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { RideModal } from '@/features/navigation/RideModal';
import { useRideOverlayStore } from '@/features/navigation/RideOverlayProvider';
import { RIDE_OVERLAY_PRIORITY } from '@/features/navigation/rideOverlayStore';
import { DriverScheduleNotice } from '@/features/request-detail/DriverScheduleNotice';
import { useHomeRequestDecision } from '@/hooks/home/useHomeRequestDecision';
import { formatPrice, placeName } from '@/features/home/homeModel';
import { homeRequestDepartureLabel, homeSeatsLabel } from '@/features/home/homeCardPresentation';
import { requestTotalInputHint, requestTotalPrice, requestUnitPriceInput } from '@/features/trip-request/requestPriceDisplay';
import { counterOfferPrice } from '@/features/request-detail/counterOfferPolicy';
import { homePriorityKeys } from '@/features/home/homePriorityDismissal';
import { styles, colors } from '@/features/home/HomeRequestModal.styles';

export function HomeRequestModal(props: Parameters<typeof useHomeRequestDecision>[0] & { priority?: number }) {
  const store = useRideOverlayStore();
  const decision = useHomeRequestDecision({ ...props, enabled: props.enabled && Boolean(store) });
  const insets = useSafeAreaInsets();
  const order = decision.order;
  const [expandedVehicleOrder, setExpandedVehicleOrder] = useState<string | null>(null);
  const [editing, setEditing] = useState('');
  const editorKey = order && decision.vehicle ? `${homePriorityKeys.nearbyRequest(order)}:${decision.vehicle.id}:${order.numberOfSeats}:${order.maxPricePerSeat}` : '';
  const showEditor = !!editorKey && editing === editorKey && !decision.conflict && decision.isIdentityVerified;
  const cancelEdit = () => { if (!decision.busy) setEditing(''); };
  const chooseVehicle = !decision.vehicle || expandedVehicleOrder === order?.id;
  const price = order && requestTotalPrice(order.selectedPricePerSeat ?? order.maxPricePerSeat, order.numberOfSeats);
  const message = decision.error || (decision.readError ? 'Connexion indisponible. Réessayez.'
    : decision.loading ? 'Chargement de la commande…'
    : !decision.available ? 'Cette commande n’est plus à accepter ici. Consultez les détails.'
    : !decision.isIdentityVerified ? 'Vérifiez votre profil pour accepter cette commande.'
    : !decision.vehicles.length ? 'Aucun de vos véhicules actifs ne correspond à cette commande.' : '');
  // Always use the shared in-app host. Never fall back to a second UIKit presentation.
  if (!store) return null;
  return <RideModal inApp transparent visible={decision.visible} priority={props.priority ?? RIDE_OVERLAY_PRIORITY.panel}
    onRequestClose={showEditor ? cancelEdit : decision.close} onDismiss={decision.onDismiss}>
    {showEditor && order ? <HomeDriverPriceEditor key={editorKey} decision={decision} cancel={cancelEdit} price={price} message={message} /> :
    <View style={[styles.backdrop, { paddingTop: Math.max(16, insets.top), paddingBottom: Math.max(16, insets.bottom) }]}>
      <View style={styles.panel} accessibilityViewIsModal testID="home-request-modal">
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <View style={styles.heading}>
            <View style={styles.orderIcon}><Ionicons name="car-outline" size={20} color={colors.orange} accessible={false} /></View>
            <Text style={styles.title} accessibilityRole="header">Nouvelle commande</Text>
          </View>
          {price !== null && price !== undefined && price > 0 ? <View style={styles.priceRow}>
            <Text style={styles.price}>{formatPrice(price)}</Text><Text style={styles.muted}>pour le trajet</Text>
          </View> : null}
          {decision.conflict && <DriverScheduleNotice conflict={decision.conflict} onOpen={decision.openConflict}
            disabled={decision.loading || decision.busy} />}
          <View style={styles.route}>
            <View style={styles.routeRow}>
              <Ionicons name="radio-button-on" size={20} color={colors.green} accessible={false} />
              <View style={styles.routeCopy}><Text style={styles.muted}>Départ</Text>
                <Text style={styles.place}>{placeName(order?.departure)}</Text>
                {order?.departure?.reference?.trim() ? <Text style={styles.reference}>{order.departure.reference.trim()}</Text> : null}</View>
            </View>
            <View style={styles.routeRow}>
              <Ionicons name="location" size={20} color={colors.orange} accessible={false} />
              <View style={styles.routeCopy}><Text style={styles.muted}>Arrivée</Text>
                <Text style={styles.place}>{placeName(order?.arrival)}</Text>
                {order?.arrival?.reference?.trim() ? <Text style={styles.reference}>{order.arrival.reference.trim()}</Text> : null}</View>
            </View>
          </View>
          <View style={styles.passengerRow}>
            <Ionicons name="person-circle-outline" size={28} color={colors.muted} accessible={false} />
            <View style={styles.routeCopy}>
              <Text style={styles.passenger}>{order?.passengerName?.trim() || 'Passager Zwanga'}</Text>
              {order ? <Text style={styles.metadata}>{homeRequestDepartureLabel(order.departureDateMin, order.departureDateMax)} · {homeSeatsLabel(order.numberOfSeats)}</Text> : null}
            </View>
          </View>
          {!decision.conflict && decision.vehicles.length > 0 ? <>
            {!chooseVehicle && decision.vehicle ? <TouchableOpacity style={styles.vehicleSummary}
              disabled={decision.busy || decision.vehicles.length === 1} accessibilityRole="button"
              accessibilityLabel={`Votre véhicule : ${decision.vehicle.brand} ${decision.vehicle.model}, ${decision.vehicle.licensePlate}`}
              accessibilityState={{ disabled: decision.busy || decision.vehicles.length === 1, expanded: false }}
              onPress={() => setExpandedVehicleOrder(order?.id ?? null)}>
              <Ionicons name="car-outline" size={20} color={colors.muted} accessible={false} />
              <View style={styles.routeCopy}><Text style={styles.muted}>Votre véhicule</Text>
                <Text style={styles.vehicleText}>{decision.vehicle.brand} {decision.vehicle.model} · {decision.vehicle.licensePlate}</Text></View>
              {decision.vehicles.length > 1 ? <Text style={styles.change}>Changer</Text> : null}
            </TouchableOpacity> : <>
              <Text style={styles.vehicleHeading}>Choisissez votre véhicule</Text>
              {decision.vehicles.map(vehicle => <TouchableOpacity key={vehicle.id} accessibilityRole="radio"
              accessibilityState={{ checked: vehicle.id === decision.vehicle?.id, disabled: decision.busy }}
              disabled={decision.busy} onPress={() => { decision.selectVehicle(vehicle.id); setExpandedVehicleOrder(null); }}
              style={[styles.vehicle, vehicle.id === decision.vehicle?.id && styles.selectedVehicle]}>
              <Ionicons name={vehicle.id === decision.vehicle?.id ? 'radio-button-on' : 'radio-button-off'} size={20} color={colors.orange} accessible={false} />
              <Text style={styles.vehicleText}>{vehicle.brand} {vehicle.model} · {vehicle.licensePlate}</Text>
              </TouchableOpacity>)}
            </>}
          </> : null}
          {message ? <Text style={styles.message} accessibilityLiveRegion="polite">{message}</Text> : null}
          {decision.readError ? <TouchableOpacity onPress={decision.retry} accessibilityRole="button" style={styles.link}>
            <Text style={styles.linkText}>Réessayer</Text>
          </TouchableOpacity> : null}
        </ScrollView>
        <View style={styles.footer}>
          <View style={styles.actions}>
            <TouchableOpacity onPress={decision.close} disabled={decision.busy} accessibilityRole="button"
              accessibilityHint="Fermer ce message sans refuser la commande." style={[styles.button, styles.ignore]}>
              <Text style={styles.ignoreText}>Ignorer</Text>
            </TouchableOpacity>
            {decision.conflict ? <TouchableOpacity onPress={decision.openDetails} disabled={decision.busy}
              accessibilityRole="button" style={[styles.button, styles.accept]}>
              <Text style={styles.acceptText}>Voir la demande</Text>
            </TouchableOpacity> : <TouchableOpacity onPress={() => { void decision.accept(); }} disabled={!decision.canAccept} accessibilityRole="button"
              accessibilityState={{ disabled: !decision.canAccept, busy: decision.busy }}
              style={[styles.button, styles.accept, !decision.canAccept && styles.disabled]}>
              {decision.busy ? <ActivityIndicator color="#FFFFFF" /> : null}
              <Text style={styles.acceptText}>{decision.busy ? 'Acceptation…' : 'Accepter'}</Text>
            </TouchableOpacity>}
          </View>
          {!decision.conflict && <View style={styles.actions}>
            {decision.canAccept && <TouchableOpacity onPress={() => setEditing(editorKey)} disabled={decision.busy}
              accessibilityRole="button" style={[styles.link, styles.negotiate]}>
              <Ionicons name="swap-horizontal" size={19} color={colors.orange} accessible={false} />
              <Text style={styles.linkText}>Négocier le prix</Text>
            </TouchableOpacity>}
            <TouchableOpacity onPress={decision.openDetails} disabled={decision.busy}
              accessibilityRole="button" style={styles.link}>
              <Text style={styles.linkText}>Voir les détails</Text>
            </TouchableOpacity>
          </View>}
        </View>
      </View>
    </View>}
  </RideModal>;
}

function HomeDriverPriceEditor({ decision, cancel, price, message }: {
  decision: ReturnType<typeof useHomeRequestDecision>; cancel: () => void; price?: number | null; message: string;
}) {
  const [total, setTotal] = useState(() => price ? String(price) : '');
  const insets = useSafeAreaInsets();
  const seats = decision.order!.numberOfSeats;
  const unit = counterOfferPrice(requestUnitPriceInput(total, seats, 0));
  const hint = requestTotalInputHint(total, seats, 0) || (total && !unit ? 'Maximum de 1 000 000 FC par place.' : '');
  const disabled = !decision.canAccept || !unit || Number(total) === price || decision.busy;
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    style={[styles.backdrop, { paddingTop: Math.max(16, insets.top), paddingBottom: Math.max(16, insets.bottom) }]}>
    <View style={styles.panel}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>Votre prix pour le trajet</Text>
        <Text style={styles.metadata}>{placeName(decision.order?.departure)} → {placeName(decision.order?.arrival)}</Text>
        <Text style={styles.vehicleText}>{homeSeatsLabel(seats)}{price ? ` · Budget ${formatPrice(price)}` : ''}</Text>
        <TextInput accessibilityLabel="Votre prix total en FC" autoFocus selectTextOnFocus keyboardType="number-pad"
          maxLength={9} editable={!decision.busy} style={styles.priceInput} value={total} onChangeText={setTotal} placeholder="Total en FC" />
        {!!(hint || message) && <Text style={styles.message} accessibilityLiveRegion="polite">{hint || message}</Text>}
        <TouchableOpacity accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled, busy: decision.busy }}
          style={[styles.button, styles.sendPrice, disabled && styles.disabled]} onPress={() => { if (!disabled) void decision.propose(total); }}>
          {decision.busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.acceptText}>Envoyer mon prix</Text>}
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" disabled={decision.busy} onPress={cancel} style={styles.link}>
          <Text style={styles.linkText}>Retour</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  </KeyboardAvoidingView>;
}
