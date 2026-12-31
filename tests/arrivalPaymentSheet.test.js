const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
const words = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(words).join('') : words(node?.props?.children ?? '');
const native = { View: 'View', Text: 'Text', ScrollView: 'Scroll', TextInput: 'Input', TouchableOpacity: 'Button',
  ActivityIndicator: 'Spinner', KeyboardAvoidingView: 'Keyboard', Platform: { OS: 'ios' },
  Keyboard: { dismiss() {} }, StyleSheet: { create: value => value, hairlineWidth: 1 } };
const mocks = { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' }, 'expo-linking': { createURL: () => 'zwanga://payment' } };
mocks['@/hooks/destination-change/useDestinationContinuation'] = { useDestinationContinuation: () => null };
mocks['@/store/api/driverFinanceApi'] = { useBookingPaymentOptionsQuery: () => ({ currentData: {
  acceptedPaymentModes: ['cash', 'electronic', 'points'], availablePaymentModes: ['cash', 'electronic', 'points'], cashUnavailableReason: null,
} }) };
const booking = { id: 'booking', tripId: 'trip', passengerId: 'passenger', status: 'completed', droppedOff: true,
  numberOfSeats: 3, paymentAmount: 3000, paymentCurrency: 'CDF', paymentMode: 'electronic', paymentStatus: 'pending', passengerDestination: 'Destination de test' };
const noop = () => {};

test('one payment modal goes from selection to rating, retaining receipt, recovery and interruption decisions', () => {
  const hooks = hookHarness();
  const state = { user: { id: 'passenger' }, arrivalBooking: booking, isAuthenticated: true, isAppActive: true, isResumeReady: true, insets: { bottom: 0 },
    selectedMode: 'electronic', selectedChannel: 'mpesa', paymentAmount: 3000, paymentCurrency: 'CDF', mobileMoneyPhone: '+243000000000',
    isBeforeArrival: false, paymentAlreadySucceeded: false, completionSummary: null, paymentHistory: [],
    setCompletionSummary: noop, deferPayment: noop, deferEarlyPayment: noop, acknowledgeBooking: noop };
  let submitting = false;
  let recoveryMessage;
  let canSwitch = false;
  let verification = { phase: 'idle', message: '' };
  let announcement;
  let continuation = null, continuationRead, navigationParams;
  const continueJourney = () => {};
  const done = () => {};
  const finishRating = () => {};
  const { PassengerArrivalPaymentCoordinator } = loader({ ...mocks, react: { ...React, ...hooks.react },
    '@/hooks/destination-change/useDestinationContinuation': { useDestinationContinuation: (id, enabled) => {
      continuationRead = { id, enabled }; return enabled ? continuation : null;
    } },
    '@/features/navigation/RideToast': { RideToast: 'Toast' },
    '@/features/rating/RideRatingPrompt': { RideRatingPrompt: 'Rating' },
    '@/features/arrival-payment/ArrivalPaymentReceipt': { ArrivalPaymentReceipt: 'Receipt' },
    '@/components/PaymentModalAnnouncement': { PaymentModalAnnouncement: 'Announcement' },
    '@/hooks/arrival-payment/usePassengerCashDeclaration': { usePassengerCashDeclaration: () => ({ declare: noop, busy: false }) },
    'expo-web-browser': { maybeCompleteAuthSession: noop }, '@/components/forms/FormLayout': { FormModal: 'Modal' },
    '@/store/hooks': { useAppSelector: fn => fn() }, '@/store/selectors': { selectUser: () => ({ id: 'passenger' }), selectIsAuthenticated: () => true },
    '../hooks/arrival-payment/useArrivalPaymentState': { useArrivalPaymentState: () => state },
    '../hooks/arrival-payment/useMixedCashPayment': { useMixedCashPayment: () => ({ supported: false, cashSelected: false, pending: false, isLoading: false }) },
    '../hooks/arrival-payment/useArrivalPaymentCompletion': { useArrivalPaymentCompletion: () => ({ showCompletionSummary: noop }) },
    '../hooks/arrival-payment/useArrivalPaymentProvider': { useArrivalPaymentProvider: () => ({}) },
    '../hooks/arrival-payment/useArrivalPaymentMonitoring': { useArrivalPaymentMonitoring: () => ({ verification }) },
    '../hooks/arrival-payment/useArrivalPaymentRecovery': { useArrivalPaymentRecovery: () => ({ isWorking: false, run: noop, message: recoveryMessage }) },
    '../hooks/arrival-payment/useTokenCashFallback': { useTokenCashFallback: () => ({ canSwitch, isWorking: false, run: noop }) },
    '../features/arrival-payment/ArrivalPaymentRecovery': { ArrivalPaymentRecovery: 'Recovery' },
    '../hooks/arrival-payment/useArrivalPaymentSubmission': { useArrivalPaymentSubmission: () => ({ handlePayment: noop, isSubmitting: submitting }) },
    '../hooks/arrival-payment/useArrivalPaymentNavigation': { useArrivalPaymentNavigation: params => {
      navigationParams = params; return { handleDismissSummary: done, handleFinishRating: finishRating, handleContinueJourney: continueJourney };
    } },
    '../features/arrival-payment/ArrivalPaymentFields': { ArrivalPaymentFields: 'Fields' },
    '../features/arrival-payment/ArrivalPaymentActions': { ArrivalPaymentActions: 'Actions' },
    '@/components/trip/PassengerInterruptionChoice': { PassengerInterruptionChoice: 'Interruption' },
    '@/features/arrival-payment/PendingPaymentReminder': { PendingPaymentReminder: 'Reminder' },
    '@/store/slices/tripsSlice': { openInterruptionChoice: noop },
  })('components/PassengerArrivalPaymentCoordinator.tsx');
  const session = PassengerArrivalPaymentCoordinator();
  const render = () => {
    const tree = hooks.render(() => session.type());
    const voice = all(tree).find(node => node.type === 'Announcement');
    announcement = { message: voice.props.message, visible: voice.props.enabled };
    return tree;
  };
  const find = (tree, type) => all(tree).find(node => node.type === type);
  let tree = render(); assert.equal(all(tree).filter(node => node.type === 'Modal').length, 1);
  assert.equal(announcement.visible, true); assert.match(announcement.message.text, /montant à régler/);
  state.hasPendingProviderPayment = true;
  assert.ok(find(render(), 'Recovery')); assert.equal(find(render(), 'Fields'), undefined);
  assert.match(announcement.message.text, /reste à vérifier/);
  assert.equal(find(render(), 'Actions'), undefined, 'no disabled form or competing footer while waiting');
  const hasRecoveryViewport = tree => all(tree).some(node => Array.isArray(node.props?.style) &&
    node.props.style.some(style => style?.height === '82%'));
  assert.equal(hasRecoveryViewport(render()), true, 'a maxHeight-only sheet collapses flex recovery content in Yoga');
  state.interruptionChoice = { requestId: 'interruption', bookingId: 'booking' };
  assert.equal(hasRecoveryViewport(render()), false, 'the higher-priority interruption choice keeps its own layout');
  assert.equal(announcement.visible, false, 'payment must not speak over the interruption choice');
  state.interruptionChoice = null;
  verification = { phase: 'paused', message: 'Le service ne répond pas. Vérifiez à nouveau.' };
  assert.equal(find(render(), 'Recovery').props.message, verification.message, 'do not hide a failed verification behind a generic operator wait');
  canSwitch = true;
  assert.equal(find(render(), 'Recovery').props.message, verification.message, 'cash availability must not hide verification failures');
  state.isCheckingPayment = true;
  assert.equal(find(render(), 'Recovery').props.verifying, true, 'a status read must be visible even when cash remains selectable');
  state.isCheckingPayment = false; canSwitch = false;
  recoveryMessage = 'Résultat encore inconnu. Ne payez pas en cash.';
  assert.equal(find(render(), 'Recovery').props.message, recoveryMessage);
  state.hasPendingProviderPayment = false;
  state.canChangeFailedPaymentMode = true;
  state.paymentError = 'Paiement refusé.';
  assert.equal(find(render(), 'Recovery').props.message, 'Paiement refusé.', 'a previous wait notice must not contradict the cash action after a refusal');
  state.canChangeFailedPaymentMode = false;
  assert.equal(hasRecoveryViewport(render()), false, 'ordinary selection and receipts keep their existing layout');
  assert.equal(find(tree, 'Modal').props.visible, true); assert.equal(find(tree, 'Fields').props.completionSummary, null);
  submitting = true; tree = render(); assert.equal(find(tree, 'Actions').props.isBusy, true); assert.equal(find(tree, 'Fields').props.isBusy, true);
  submitting = false; state.paymentAlreadySucceeded = true; state.arrivalBooking = { ...booking, paymentStatus: 'succeeded', paymentReference: 'REF-TEST' };
  tree = render(); assert.equal(find(tree, 'Fields'), undefined);
  assert.equal(find(tree, 'Rating').props.tripId, 'trip');
  assert.equal(find(tree, 'Rating').props.details.props.summary.paymentReference, 'REF-TEST');
  assert.match(announcement.message.text, /Paiement de 3\s000 francs congolais confirmé/);
  assert.equal(find(tree, 'Rating').props.onClose, finishRating);
  assert.equal(find(tree, 'Modal').props.onRequestClose, finishRating);
  state.paymentError = '';
  const arrived = state.arrivalBooking;
  state.arrivalBooking = { ...arrived, status: 'accepted', droppedOff: false };
  tree = render();
  assert.equal(find(tree, 'Modal').props.visible, false);
  assert.equal(find(tree, 'Toast').props.onClose, done);
  assert.equal(find(tree, 'Rating'), undefined, 'paying early must not rate a ride still in progress');
  state.arrivalBooking = arrived;
  continuation = { bookingId: 'booking', status: 'rejected' }; tree = render();
  assert.deepEqual(continuationRead, { id: 'booking', enabled: true });
  assert.equal(navigationParams.continuationBookingId, 'booking');
  assert.equal(find(tree, 'Actions').props.onContinueJourney, continueJourney);
  assert.equal(find(tree, 'Rating'), undefined, 'a rejected destination retains its continuation action');
  state.completionSummary = { bookingId: 'booking', mode: 'cash', amount: 3000, currency: 'CDF', cashInstructions: true };
  state.arrivalBooking = { ...booking, paymentMode: 'cash', paymentStatus: 'not_required' };
  state.paymentAlreadySucceeded = false;
  assert.equal(find(render(), 'Modal').props.onRequestClose, state.deferPayment, 'back/close never declares cash paid');
  assert.equal(continuationRead.enabled, false); assert.equal(navigationParams.continuationBookingId, undefined);
  state.completionSummary = null;
  state.isPaymentDeferred = true; assert.equal(find(render(), 'Modal').props.visible, false);
  assert.equal(continuationRead.enabled, false);
  assert.equal(announcement.visible, false);
  state.isPaymentDeferred = false; state.isBeforeArrival = true; state.paymentAlreadySucceeded = false;
  tree = render(); assert.equal(find(tree, 'Actions').props.closeLabel, 'Payer à l’arrivée');
  assert.equal(find(tree, 'Actions').props.onClose, state.deferEarlyPayment);
  assert.equal(all(tree).filter(node => node.type === 'Button').length, 0, 'no third footer button around Actions');
  state.isAppActive = false; assert.equal(find(render(), 'Modal').props.visible, false);
  hooks.unmount();
});

test('payment fields show group total, cash instructions and provider status without additional modal', () => {
  const hooks = hookHarness();
  const { ArrivalPaymentFields } = loader({ ...mocks, react: { ...React, ...hooks.react },
    './ArrivalPaymentReceipt': { ArrivalPaymentReceipt: 'Receipt' },
  })('features/arrival-payment/ArrivalPaymentFields.tsx');
  const props = { arrivalBooking: booking, destination: booking.passengerDestination, paymentAmount: 3000, paymentCurrency: 'CDF',
    selectedMode: 'cash', selectedChannel: 'mpesa', setSelectedMode: noop, setPaymentError: noop, setStatusMessage: noop,
    paymentPhone: '', hasPendingProviderPayment: false };
  const render = () => hooks.render(() => ArrivalPaymentFields(props));
  let tree = render(); assert.match(words(tree), /Total pour 3 places/); assert.match(words(tree), /À remettre au conducteur/);
  assert.doesNotMatch(words(tree), /Paiement confirmé/); assert.equal(tree.props.keyboardShouldPersistTaps, 'handled');
  assert.equal(all(tree).some(node => node.type === 'Modal'), false);
  props.selectedMode = 'electronic'; props.hasPendingProviderPayment = true; props.statusMessage = 'duplicate waiting text';
  tree = render(); assert.match(words(tree), /ne payez pas une seconde fois/); assert.doesNotMatch(words(tree), /duplicate waiting text/);
  assert.ok(all(tree).filter(node => node.props?.accessibilityRole === 'radio').every(node => node.props.disabled));
  props.completionSummary = { bookingId: 'booking', amount: 2500, mode: 'electronic', currency: 'CDF', numberOfSeats: 3 };
  tree = render(); assert.match(words(tree), /Paiement confirmé/); assert.match(words(tree), /Rien à payer de nouveau/);
  assert.equal(all(tree).filter(node => node.props?.accessibilityRole === 'radio').length, 0);
  assert.equal(all(tree).filter(node => node.type === 'Receipt').length, 1);
  hooks.unmount();
});

test('a free trip without a payment mode has a closable receipt and never implies cash', () => {
  const { buildPaymentCompletionSummary } = loader(mocks)('features/arrival-payment/buildPaymentCompletionSummary.ts');
  const summary = buildPaymentCompletionSummary({ ...booking, paymentAmount: 0, paymentMode: null }, undefined, [], {});
  assert.equal(summary.mode, null); assert.equal(summary.amount, 0); assert.equal(summary.cashInstructions, false);
  const { ArrivalPaymentReceipt } = loader({ ...mocks, react: { ...React, memo: value => value } })('features/arrival-payment/ArrivalPaymentReceipt.tsx');
  assert.match(words(ArrivalPaymentReceipt({ summary })), /Aucun \(trajet gratuit\)/);
  assert.match(summary.driverNotice, /rien à payer/);
  assert.doesNotMatch(summary.driverNotice, /paiement est confirmé/);
  const tokensPaid = buildPaymentCompletionSummary({ ...booking, paymentAmount: 0, mixedTokenAmount: 3000, mixedTokenQuantity: 3, paymentStatus: 'succeeded' }, undefined, [], {});
  assert.equal(tokensPaid.amount, 3000);
  assert.match(tokensPaid.driverNotice, /paiement est confirmé/, 'a zero cash remainder does not make a paid token trip free');
  assert.equal(buildPaymentCompletionSummary({ ...booking, paymentMode: null }, undefined, [], {}), null, 'unknown paid mode remains unknown');
});

test('receipt exposes a selectable reference and only its useful wallet details; finishing does not pay again', () => {
  const load = loader({ ...mocks, react: { ...React, memo: value => value } });
  const { ArrivalPaymentReceipt } = load('features/arrival-payment/ArrivalPaymentReceipt.tsx');
  const { ArrivalPaymentActions } = load('features/arrival-payment/ArrivalPaymentActions.tsx');
  const summary = { mode: 'points', amount: 3000, walletBalance: 25, earnedPointsKnown: true, earnedPoints: 2,
    paymentReference: 'LONG-REFERENCE-TEST', invoiceUrl: '/payment-history', driverNotice: 'Paiement confirmé' };
  const tree = ArrivalPaymentReceipt({ summary });
  assert.match(words(tree), /Solde de jetons.*Jetons gagnés.*LONG-REFERENCE-TEST/);
  const ref = all(tree).find(node => node.props?.children === 'LONG-REFERENCE-TEST');
  assert.equal(ref.props.selectable, true); assert.equal(ref.props.numberOfLines, undefined);
  let closed = 0, invoice = 0;
  const actions = ArrivalPaymentActions({ completionSummary: summary, onPay: () => assert.fail('no payment from a receipt'),
    onDone: () => closed++, onInvoice: () => invoice++ });
  const buttons = all(actions).filter(node => node.type === 'Button');
  assert.equal(buttons.length, 2); buttons[0].props.onPress(); buttons[1].props.onPress();
  assert.equal(closed, 1); assert.equal(invoice, 1);
  const cash = ArrivalPaymentReceipt({ summary: { ...summary, mode: 'cash', cashInstructions: true, paymentReference: null } });
  assert.doesNotMatch(words(cash), /Solde de jetons|Jetons gagnés|Référence/);
});
