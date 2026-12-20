const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');

const all = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(all) : [node, ...all(node.props?.children)];
const words = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join(' ') : node?.props ? words(node.props.children) : '';
const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const native = { View: 'View', Text: 'Text', Image: 'Image', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner',
  StyleSheet: { create: value => value, absoluteFillObject: {} } };
const load = hooks => loader({ react: { ...React, ...hooks.react, memo: component => component }, 'react-native': native,
  '@expo/vector-icons': { Ionicons: 'Icon' } })('features/passenger-navigation/PassengerRideOverview.tsx');
const trip = { id: 'trip', driverId: 'driver', driver: { id: 'driver', firstName: 'Conducteur', lastName: 'Test', profilePicture: 'https://example.invalid/p.jpg' },
  vehicle: { brand: 'Toyota', model: 'Ist', color: 'Gris', licensePlate: 'AB 1234 CD' } };

test('the three steps of a ride say where it stands, in words and for a screen reader', () => {
  const hooks = hookHarness(); const { PassengerRideSteps, PASSENGER_RIDE_STEPS } = load(hooks);
  assert.deepEqual([...PASSENGER_RIDE_STEPS], ['Prise en charge', 'En route', 'Arrivée']);
  const icons = step => all(PassengerRideSteps({ step })).filter(node => node.type === 'Icon').map(node => node.props.name);
  assert.deepEqual(icons(0), ['radio-button-on', 'ellipse-outline', 'ellipse-outline']);
  assert.deepEqual(icons(1), ['checkmark-circle', 'radio-button-on', 'ellipse-outline']);
  assert.deepEqual(icons(2), ['checkmark-circle', 'checkmark-circle', 'radio-button-on']);
  const steps = PassengerRideSteps({ step: 1 });
  assert.equal(steps.props.accessibilityRole, 'progressbar');
  assert.equal(steps.props.accessibilityLabel, 'Étape 2 sur 3 : En route. Ensuite : Arrivée.');
  assert.equal(PassengerRideSteps({ step: 2 }).props.accessibilityLabel, 'Étape 3 sur 3 : Arrivée.');
  const labels = all(steps).filter(node => node.type === 'Text');
  assert.deepEqual(labels.map(words), ['Prise en charge', 'En route', 'Arrivée'], 'state is never carried by colour alone: every step is named');
  assert.ok(labels.every(node => node.props.numberOfLines === undefined && node.props.allowFontScaling !== false));
  assert.equal(flat(labels[1].props.style).fontWeight, '700'); assert.notEqual(flat(labels[0].props.style).fontWeight, '700');
  assert.equal(flat(steps.props.style).flexWrap, 'wrap', 'large text wraps instead of being cut');
});

test('the driver card names who is coming, the vehicle and the plate to check, with contact beside the name', () => {
  const hooks = hookHarness(); const { PassengerRideDriverCard } = load(hooks); const calls = [];
  const props = { trip, beforeBoarding: true, onContact: () => calls.push('contact') };
  const render = () => hooks.render(() => PassengerRideDriverCard(props));
  let card = render();
  // The visible reminder stays short; the spoken label keeps the full instruction.
  assert.match(words(card), /Conducteur Test.*Gris.*AB 1234 CD\s+à vérifier\s+Contacter/);
  const identity = all(card).find(node => node.props?.accessible);
  assert.match(identity.props.accessibilityLabel, /^Votre conducteur : Conducteur Test\. Véhicule : .*Gris\. Plaque : AB 1234 CD\. À vérifier avant de monter\.$/);
  const contact = all(card).find(node => node.type === 'Button');
  assert.equal(contact.props.accessibilityLabel, 'Contacter le conducteur');
  assert.ok(flat(contact.props.style).minHeight >= 44);
  contact.props.onPress(); assert.deepEqual(calls, ['contact']);
  const photo = all(card).find(node => node.type === 'Image');
  assert.equal(photo.props.source.uri, trip.driver.profilePicture); assert.equal(photo.props.accessible, false);
  photo.props.onError(); card = render();
  assert.equal(all(card).find(node => node.type === 'Image'), undefined, 'a failed photo falls back to the neutral avatar');
  // Onboard: the plate stays, the reminder to check it goes; contact can be disabled or absent.
  props.beforeBoarding = false; props.contactDisabled = true; card = render();
  assert.doesNotMatch(words(card), /à vérifier/); assert.match(words(card), /AB 1234 CD/);
  assert.match(all(card).find(node => node.props?.accessible).props.accessibilityLabel, /Plaque : AB 1234 CD\.$/);
  assert.equal(all(card).find(node => node.type === 'Button').props.disabled, true);
  props.onContact = undefined;
  assert.equal(all(render()).find(node => node.type === 'Button'), undefined);
  // Missing data is said plainly, and another driver's identity is never shown.
  props.trip = { id: 'trip', driverId: 'driver', driver: { id: 'someone-else', firstName: 'Autre' } }; card = render();
  assert.match(words(card), /Votre conducteur.*Véhicule à confirmer avec le conducteur/);
  assert.doesNotMatch(words(card), /Autre/);
  assert.match(all(card).find(node => node.props?.accessible).props.accessibilityLabel, /nom non disponible.*Plaque : à confirmer avec le conducteur/);
  hooks.unmount();
});

test('ride actions share one size and weight in the quick row, and say what they do in the details', () => {
  const hooks = hookHarness(); const { RideQuickAction, RideOptionRow, rideQuickStyles } = load(hooks); const calls = [];
  const option = { key: 'stop', icon: 'pause-circle-outline', label: 'Arrêt', title: 'Faire un arrêt',
    description: 'Le véhicule s’arrête et vous attend.', accessibilityLabel: 'Demander un arrêt temporaire', onPress: () => calls.push('stop') };
  const tile = RideQuickAction({ option });
  assert.equal(tile.type, 'Button'); assert.equal(tile.props.accessibilityRole, 'button');
  assert.equal(tile.props.accessibilityLabel, 'Demander un arrêt temporaire'); assert.equal(tile.props.accessibilityHint, option.description);
  assert.equal(words(tile).trim(), 'Arrêt');
  assert.ok(flat(tile.props.style).minHeight >= 48); assert.equal(flat(tile.props.style).flex, 1, 'equal widths on a single row');
  assert.equal(flat(tile.props.style).height, undefined); assert.equal(flat(tile.props.style).maxHeight, undefined);
  assert.equal(rideQuickStyles.row.flexDirection, 'row'); assert.equal(rideQuickStyles.row.flexWrap, undefined, 'never a second row of actions');
  const label = all(tile).find(node => node.type === 'Text');
  assert.equal(label.props.numberOfLines, undefined, 'a long label or a large font wraps inside its tile');
  tile.props.onPress(); assert.deepEqual(calls, ['stop']);
  const danger = RideQuickAction({ option: { ...option, key: 'leave', icon: 'walk-outline', label: 'Descendre', danger: true } });
  assert.deepEqual(flat(danger.props.style), flat(tile.props.style), 'a sensitive action is marked by its colour and icon, never by a bigger button');
  assert.notDeepEqual(flat(all(danger).find(node => node.type === 'Text').props.style), flat(label.props.style));
  const busy = RideQuickAction({ option: { ...option, label: 'Envoi…', busy: true, disabled: true } });
  assert.deepEqual(busy.props.accessibilityState, { disabled: true, busy: true }); assert.equal(busy.props.disabled, true);
  assert.ok(all(busy).some(node => node.type === 'Spinner')); assert.equal(all(busy).some(node => node.type === 'Icon'), false);
  assert.deepEqual(RideQuickAction({ option: { ...option, expanded: true } }).props.accessibilityState, { disabled: false, busy: false, expanded: true });
  // In the details the same action shows its full name and what it does, with a 48 dp target at least.
  const row = RideOptionRow({ option });
  assert.match(words(row), /Faire un arrêt.*Le véhicule s’arrête et vous attend\./);
  assert.equal(row.props.accessibilityLabel, 'Demander un arrêt temporaire'); assert.ok(flat(row.props.style).minHeight >= 48);
  row.props.onPress(); assert.deepEqual(calls, ['stop', 'stop']);
  const leaving = RideOptionRow({ option: { ...option, danger: true, disabled: true } });
  assert.equal(leaving.props.disabled, true); assert.equal(leaving.props.accessibilityState.disabled, true);
});
