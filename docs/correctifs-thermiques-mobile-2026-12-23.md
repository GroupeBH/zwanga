# Réduire la charge en navigation et en recherche

Le 23 décembre 2026, sur les versions locales du mobile et du backend, après l’[audit initial](audit-thermique-mobile-2026-12-23.md). Ce travail limite les écritures, les requêtes et certaines animations. L’effet thermique sur appareil reste à mesurer.

## Comparaison reproductible

Lancer `node scripts/audit-mobile-energy.cjs` depuis le dépôt mobile. Les scénarios conducteur et passager sont indépendants. Les positions, le stockage, les réponses et le temps sont simulés. Les compteurs excluent les autres tâches du téléphone.

| Scénario | Avant | Avec les correctifs |
|---|---:|---:|
| 60 positions distinctes à 1 Hz, conducteur à plus de 500 m du terminus, tâche de fond seule | 60 écritures de session | 6 |
| 60 réveils à 1 Hz, passager déjà embarqué, état initialement inconnu du processus | 12 lectures pour l’annonce d’approche | 1 |
| Même passager, embarquement déjà connu de l’application | 12 lectures | 0 dans le test dédié |
| Disponibilité pendant 30 min, réponse immédiate, véhicule immobile puis scénario distinct en mouvement | 40 et 120 envois admissibles | 40 et 120 |

Pour les deux familles de lectures du conducteur, la fréquence théorique par minute provient des politiques de rafraîchissement. Elle exclut le chargement initial, les événements reçus, les mutations, les reprises réseau et les erreurs. Chaque cellule donne les lectures en régime normal puis lorsqu’un arrêt est ouvert.

| Réservations avec passagers à bord | Ancien serveur | Nouveau serveur |
|---:|---:|---:|
| 1 | 4 / 6 | 4 / 6 |
| 4 | 16 / 24 | 2 / 4 |
| 8 | 32 / 40 | 2 / 4 |
| 16, scénario de charge | 46,63 / 46,63 | 2 / 4 |

Sur trois exécutions consécutives du banc JavaScript après les tests, les 95es percentiles varient de 1,42 à 2,88 ms pour construire l’index de 5 000 segments, de 0,043 à 0,100 ms pour choisir la prochaine étape et de 1,33 à 2,17 ms pour traiter 500 véhicules. Ces temps dépassent ceux du passage de référence de l’audit. Les fonctions de géométrie et de regroupement sont inchangées. Ces passages sur un PC partagé, sans contrôle de la charge ni du régime CPU, ne permettent pas d’attribuer cet écart aux correctifs ou de garantir les temps de rendu sur téléphone.

## Comportements et précautions

### Détection d’arrivée et annonces

- Dans `services/background/driverTripCompletion.ts`, chaque nouvelle observation fiable est évaluée en mémoire. Au-delà de 500 m et du rayon de fin configuré, les sauvegardes des variations de position sont espacées de 10 s. Après une fermeture brutale en croisière, le dernier point conservé peut donc être moins récent. Le contrôle de fraîcheur de 30 s s’applique toujours. Un point antérieur au dernier point enregistré ne peut pas déclencher une traversée en sens inverse à la reprise.
- Les changements à l’approche du terminus, le début ou la fin de l’attente et l’intention de finalisation restent enregistrés immédiatement. `services/driverBackgroundLocationSession.ts` conserve la file d’écriture et évite la sérialisation si la session n’a pas changé. Les profils GPS, le rythme d’envoi, les preuves nécessaires aux étapes intermédiaires et les validations manuelles sont conservés.
- `components/ActiveRideLocationCoordinator.tsx`, `services/passengerApproachSession.ts` et `services/background/passengerApproachWakeup.ts` partagent en mémoire l’embarquement confirmé pour la réservation, le trajet et la session connectée. Une correction reçue au premier plan réactive la veille. Une nouvelle session ou un redémarrage impose une nouvelle vérification. La position GPS seule ne ferme jamais la veille. Les annonces d’arrivée et le suivi de sécurité restent indépendants.

### Plusieurs passagers

- Dans le backend, `src/bookings/bookings.module.ts`, `src/bookings/waiting/booking-waiting.controller.ts` et `src/bookings/waiting/booking-waiting.service.ts` ajoutent `GET /bookings/trip/:tripId/driver-actions`. Le serveur vérifie le conducteur et le trajet en cours, puis lit les réservations acceptées, les arrêts ouverts et les changements en attente. Quatre lectures ORM au maximum, sans requête par passager. Pas d’historique, de position de calcul, de téléphone ni d’identifiant de compte dans la réponse. Les demandes expirées sont écartées à la lecture. Les mutations conservent leurs contrôles et les règles de facturation existantes.
- Dans le mobile, `features/driver-navigation/DriverNavigationTopPanel.tsx`, `features/driver-navigation/driverRideActions.ts` et `store/api/driverRideActionsApi.ts` regroupent les lectures dès deux réservations suivies sur le même trajet. Les événements Socket.IO et mutations invalident la lecture par identifiant de réservation. Une interrogation de secours reste prévue toutes les 30 s, ou 15 s lorsqu’un arrêt est ouvert. La lecture est suspendue hors écran et hors connexion.
- `features/ride-waiting/DriverRideWaiting.tsx` et `features/destination-change/DriverDestinationChangeRequests.tsx` conservent les commandes individuelles. Une réponse partielle ou illisible réactive les lectures individuelles concernées. En cas d’échec de la requête groupée, les lectures précédentes prennent le relais, après un délai pouvant atteindre le délai d’expiration de 5 s. Sur 404 ou 405, aucune nouvelle tentative groupée pour ce trajet tant que le panneau reste monté. Une seule réservation garde directement le chemin existant.

### Disponibilité et carte

- `services/nearbyDriverLocation.ts`, `nearbyDriverLocationPolicy.ts`, `nearbyDriverLocationHealth.ts` et `nearbyDriverPositionDelivery.ts` distinguent l’immobilité avec transmission confirmée du silence complet de la tâche native. Avec le filtre de distance iOS, le contrôle peut attendre jusqu’au seuil de 12 min au lieu de 6 min avant une réinscription. Il exige deux points successifs espacés d’au plus 90 s, une vitesse connue sous 1,5 m/s, un déplacement faible et un dernier point confirmé datant d’au plus 60 s avec une précision de 50 m ou mieux. Si ces preuves manquent, le seuil reste à 6 min. Le prochain contrôle au premier plan applique la décision. Les contrôles de permission et les réglages Android restent inchangés.
- `features/request-detail/RequestSearchScreen.tsx` évite de suivre le téléphone du demandeur quand le déplacement concerne un invité. La carte conserve le point de prise en charge et les véhicules. Dans `RequestPickupBeacon.tsx`, la politique d’économie coupe les ondes animées et laisse le repère visible.

## Vérifications et limites

- Sur Windows, la passe finale de 125 fichiers mobiles donne **1 221 réussites, zéro échec et un test ignoré** faute de Ruby pour les cibles iOS. TypeScript passe sur le mobile et le backend. ESLint passe sur les 16 fichiers applicatifs mobiles concernés. Les contrôles Git ciblés ne relèvent pas d’erreur d’espacement.
- Les tests de `tests/driverBackgroundSession.test.js`, `backgroundPassengerApproach.test.js`, `nearbyDriverDelivery.test.js`, `requestPickupRipple.test.js` et `requestSearchScreen.test.js` couvrent notamment les écritures, la reprise, la correction d’un embarquement, la fraîcheur des positions et la recherche pour tiers.
- `tests/driverRideActions.test.js`, `rideWaitingUi.test.js` et `destinationChangeDriverCard.test.js` vérifient le repli, les commandes et les abonnements. Avec un cache RTK Query réel et un transport simulé, huit réservations provoquent une lecture au montage, une à l’invalidation d’une réservation et une à la reconnexion. Aucun appel pour un événement étranger ou après désabonnement. Les tests de disposition `driverNavigationCompact`, `driverPendingBookingLayout`, `navigationHeaders` et `passengerInterruptionPreview` isolent le nouvel abonnement.
- Les 17 scénarios de `tests/integration/bookingBackendE2E.test.cjs` passent avec `tests/helpers/bookingBackendFixture.cjs` et `bookingTestClient.cjs`. Client RTK, HTTP, NestJS et PostgreSQL/PostGIS isolé, sans envoi externe. La lecture groupée couvre la restriction au conducteur, les réservations multiples, les délais, les arrêts actifs et le retrait après dépose.
- Le contrôle de configuration EAS et `node scripts/check-native-sources.cjs` passent. Le contrôle des pods installés `node scripts/validate-ios-crashlytics.cjs` échoue sur le verrou iOS local. Il manque notamment ZwangaEnergy et les pods Crashlytics, et Didit ne correspond pas au SDK attendu. Régénérer le verrou sur macOS avec `npm run prepare:ios-native`, puis contrôler le résultat. Le verrou n’a pas été modifié manuellement.
- Aucun déploiement, aucune migration, aucun paiement ni envoi réel. Pour bénéficier de la lecture groupée, publier le backend compatible avant le mobile. Sur iPhone et Android en Release, comparer les mêmes trajets, la perte de connexion, la reprise après verrouillage et les changements de passagers. Mesurer température, énergie, cadence des positions et délai des alertes selon le protocole de l’audit. Les résultats JavaScript ne permettent pas de conclure sur la température réelle.
