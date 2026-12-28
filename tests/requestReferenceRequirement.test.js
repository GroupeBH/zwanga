const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { suggestRequestReference: suggested, referenceTooLong } = loader()('features/trip-request/requestReference.ts');

test('communes, city-only labels and map-only points suggest a reference, regardless of typography', () => {
  for (const label of ['Gombe', ' LEMBA ', 'Limete, Kinshasa, RDC', 'Maluku', 'Mont-Ngafula',
    'N’djili', 'Ngiri-ngiri', 'Kasa-Vubu', 'Selembao', 'Kinshasa, République démocratique du Congo',
    'Commune de Kadutu', 'Quartier Matonge', 'Point sélectionné', 'Ma position', 'Point de départ (voir la carte)',
    'J847+GW Kinshasa', 'Unnamed road, Kinshasa', '-4.31, 15.31', ' -4.31000; +15.31000 ']) assert.equal(suggested(label), true, label);
  assert.equal(referenceTooLong('  '), false);
  assert.equal(referenceTooLong('x'.repeat(200)), false);
  assert.equal(referenceTooLong('x'.repeat(201)), true);
});

test('streets and named places remain usable without a reference; do not match commune substrings', () => {
  for (const label of ['Avenue des Aviateurs, Gombe', 'Av. de la Victoire', 'Boulevard du 30 Juin',
    '2 Av. de la Victoire', '111 Yonsomba', 'Gare Centrale, Gombe', 'Université Pédagogique Nationale (UPN)',
    'Marché de Lemba', 'Hôpital de Ngaliema', 'École Gombe', 'Route Matadi']) {
    assert.equal(suggested(label), false, label); assert.equal(referenceTooLong(''), false);
  }
  assert.equal(suggested(''), false); assert.equal(suggested(null), false);
});

test('structured metadata covers other communes without hard-coding their names', () => {
  assert.equal(suggested('Ibanda', { placeTypes: ['political', 'sublocality_level_1'] }), true);
  const location = { addressComponents: [{ longName: 'Kadutu', types: ['sublocality'] }, { longName: 'Bukavu', types: ['locality'] }] };
  assert.equal(suggested('Kadutu, Bukavu', location), true);
  assert.equal(suggested('Avenue des Écoles, Kadutu', location), false);
  assert.equal(suggested('Marché Central', { placeTypes: ['point_of_interest', 'sublocality'] }), false);
  // A street hidden in metadata is not enough when only the commune is sent to the driver.
  assert.equal(suggested('Gombe', { addressComponents: [{ longName: 'Avenue test', types: ['route'] }] }), true);
});
