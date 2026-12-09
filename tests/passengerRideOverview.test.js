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
  assert.match(words(card), /Conducteur Test.*Gris.*AB 1234 CD.*à vérifier avant de monter.*Contacter/);
  const identity = all(card).find(node => node.props?.accessible);
  assert.match(identity.props.accessibilityLabel, /^Votre conducteur : Conducteur Test\. Véhicule : .*Gris\. Plaque : AB 1234 CD\.$/);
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
  assert.doesNotMatch(words(card), /à vérifier avant de monter/); assert.match(words(card), /AB 1234 CD/);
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

test('action tiles share one size and weight; a busy or disabled tile says so', () => {
  const hooks = hookHarness(); const { RideActionTile, rideTileStyles } = load(hooks); const calls = [];
  const tile = RideActionTile({ icon: 'pause-circle-outline', label: 'Faire un arrêt', accessibilityLabel: 'Demander un arrêt temporaire',
    accessibilityHint: 'Indication', onPress: () => calls.push('stop') });
  assert.equal(tile.type, 'Button'); assert.equal(tile.props.accessibilityRole, 'button');
  assert.equal(tile.props.accessibilityLabel, 'Demander un arrêt temporaire'); assert.equal(tile.props.accessibilityHint, 'Indication');
  assert.equal(words(tile).trim(), 'Faire un arrêt');
  assert.ok(flat(tile.props.style).minHeight >= 48); assert.equal(flat(tile.props.style).width, '48%');
  assert.equal(flat(tile.props.style).flexBasis, 'auto'); assert.equal(flat(tile.props.style).flexGrow, 0);
  assert.equal(flat(tile.props.style).height, undefined); assert.equal(flat(tile.props.style).maxHeight, undefined);
  assert.equal(rideTileStyles.grid.flexWrap, 'wrap');
  const label = all(tile).find(node => node.type === 'Text');
  assert.equal(label.props.numberOfLines, undefined, 'a long label wraps inside its tile');
  tile.props.onPress(); assert.deepEqual(calls, ['stop']);
  assert.equal(RideActionTile({ icon: 'walk-outline', label: 'Descendre ici', onPress() {} }).props.accessibilityLabel, 'Descendre ici');
  const danger = RideActionTile({ icon: 'walk-outline', label: 'Descendre ici', danger: true, onPress() {} });
  assert.deepEqual(flat(danger.props.style), flat(tile.props.style), 'a sensitive action is marked by its colour and icon, never by a bigger button');
  assert.notDeepEqual(flat(all(danger).find(node => node.type === 'Text').props.style), flat(label.props.style));
  const busy = RideActionTile({ icon: 'walk-outline', label: 'Envoi…', busy: true, disabled: true, onPress() {} });
  assert.deepEqual(busy.props.accessibilityState, { disabled: true, busy: true }); assert.equal(busy.props.disabled, true);
  assert.ok(all(busy).some(node => node.type === 'Spinner')); assert.equal(all(busy).some(node => node.type === 'Icon'), false);
});
