# 21 décembre 2026 — Commander pour une personne sans compte Zwanga

## Besoin et parcours

Le formulaire associait le titulaire du compte à la personne à prendre en charge. Une commande pour un proche risquait donc de donner au conducteur le mauvais interlocuteur ou la position du demandeur.

- Depuis l’accueil ou la deuxième étape du formulaire classique, « Qui voyage ? » propose « Moi » par défaut et « Quelqu’un d’autre ». Le second choix affiche le nom et le téléphone du passager. Le demandeur vérifie le point de départ et confirme avoir obtenu son accord pour transmettre ces coordonnées au conducteur retenu. Modifier les coordonnées remet cette confirmation à zéro. Revenir à « Moi » efface la saisie.
- Le compte connecté reste titulaire de la demande. Il choisit le trajet, négocie le prix, reçoit le suivi et conserve la gestion du paiement. La saisie du numéro ne crée aucun compte, ne déclenche aucun SMS dédié et ne vérifie pas la possession de la ligne. L’accord est déclaré par le demandeur.
- Avant attribution, les conducteurs voient la mention « Passager invité ». Le contact préalable passe par le demandeur. Après attribution, les appels et WhatsApp visent l’invité, la messagerie Zwanga reste celle du demandeur. Un changement de conducteur retire l’accès de l’ancien conducteur à la prochaine lecture. La dépose coupe l’accès du conducteur au contact sur les nouvelles lectures.
- Le résumé de prise en charge indique « Passager invité ». Le téléphone du demandeur ne sert pas de GPS du passager invité. La position du véhicule et les confirmations du conducteur servent au suivi. Les règles existantes de capacité, de paiement et de contrôle du compte pour les places supplémentaires restent applicables. L’identité du titulaire ne remplace pas une vérification exigée du voyageur.
- Cette option couvre les nouvelles commandes et les réservations directes de trajets publiés. La reprise d’une course interrompue conserve son parcours. Pour changer de bénéficiaire après l’envoi, il faut annuler puis refaire la demande.

## Contrat et précautions

Les routes `POST /trip-requests` et `POST /bookings` acceptent un objet facultatif `guestPassenger` avec `name`, `phone` et `consent`. Seul le booléen vrai valide l’accord, même avec la conversion implicite du serveur. La normalisation prend en charge les numéros locaux de RDC et les formats internationaux avec indicatif. La date de déclaration est enregistrée côté serveur.

La colonne JSON est exclue des sélections ORM ordinaires. Les listes de demandes utilisent le marqueur `isGuestRide`. Le détail contrôle l’identité du lecteur et l’attribution. La réponse de réservation recoupe le trajet, le demandeur et le conducteur pendant la prise en charge active. Le nom et le numéro invités sont retirés des instantanés de navigation hors ligne. Le contrôle de suivi serveur écarte les relevés du demandeur pour une course invitée.

**Ordre de mise en service** — Appliquer `GuestTripRequests1780000175000` puis `GuestBookings1780000176000` avant le serveur, puis distribuer le mobile. La seconde migration marque les réservations liées aux demandes invitées déjà attribuées sans dupliquer leur contact. Les autres réservations existantes restent personnelles. Supprimer ces colonnes ferait perdre les contacts enregistrés. Seule une base jetable a servi aux tests des migrations.

## Fichiers mobiles

- `app/request/` — `index.tsx`.
- `components/home/` — `HomeAcceptedDriverCourseSheet.tsx`.
- `components/trip-request/` — `HomeRequestScreen.tsx`, `RequestPassengerChoice.tsx`.
- `features/navigation/` — `NavigationContactModal.tsx`, `navigationContacts.ts`.
- `features/request-detail/` — `RequestConfirmedScreen.tsx`, `RequestDecisionOptions.tsx`, `RequestDriverCourse.tsx`, `RequestDriverDecision.tsx`, `RequestPassengerContact.tsx`, `RequestPassengerTicket.tsx`, `RequestSearchScreen.tsx`, `acceptedRequestContact.ts`.
- `features/requests/` — `RequestListCard.tsx`.
- `features/ride-recovery/` — `offlineRideSnapshots.ts`.
- `features/trip-request/` — `guestPassenger.ts`, `recoverRequest.ts`.
- `hooks/driver-navigation/` — `useDriverBookingProgressSync.ts`, `useDriverNavigationBookings.ts`.
- `hooks/navigation/` — `useTripContactMessaging.ts`.
- `hooks/passenger-navigation/` — `usePassengerLocationSharing.ts`.
- `hooks/trip-request/` — `useRequestSubmission.ts`, `useRequestTripController.ts`.
- `store/api/booking/` — `bookingMapper.ts`, `serverTypes.ts`.
- `store/api/trip-request/` — `contracts.ts`, `requestMapper.ts`, `serverTypes.ts`.
- `tests/` — `guestRide.test.js`, `performanceGpsPlaces.test.js`, `requestSearchScreen.test.js`, `tripRequestForm.test.js`.
- `types/` — `tripRequests.ts`, `trips.ts`.

## Fichiers de zwanga-backend

- `src/bookings/` — `booking-response.interceptor.ts`, `booking-response.ts`.
- `src/database/migrations/` — `1780000175000-GuestTripRequests.ts`, `index.ts`.
- `src/tracking/` — `read-tracking-location.ts`.
- `src/trip-requests/dispatch/` — `dispatch-postgres.spec.ts`, `dispatch.service.ts`.
- `src/trip-requests/dto/` — `trip-request.dto.ts`.
- `src/trip-requests/entities/` — `trip-request.entity.ts`.
- `src/trip-requests/` — `guest-passenger.spec.ts`, `guest-passenger.ts`, `request-pickup-summary.ts`, `shared-trip-offers.service.ts`, `trip-requests.service.ts`.

## Vérifications initiales des commandes

- Les 288 tests JavaScript ciblés de 24 fichiers passent. La première passe a signalé un changement de l’ordre des actions de négociation. La proposition de prix revient en tête, y compris pour les commandes invitées. Les tests couvrent aussi les entrées invalides, le consentement, le retour à « Moi », le double appui, le délai réseau, les contacts et le GPS.
- Sur le serveur, 37 tests ciblés passent en trois suites, puis 21 tests en trois suites portant sur les entrées HTTP, le résumé de prise en charge et le suivi GPS. Les filtres de la première commande ont laissé 182 tests hors sélection. Les tests PostgreSQL/PostGIS et Redis ont utilisé des ressources temporaires isolées. La première lecture du contact a révélé une comparaison UUID et texte, corrigée avant la passe réussie.
- Le scénario d’intégration crée une demande, fait accepter l’invitation et vérifie la confidentialité avant et après attribution. Le test met ensuite en place le trajet et deux réservations en base, vérifie la séparation des contacts, le filtrage GPS et simule la dépose. La migration a aussi été testée sur cette base jetable.
- Les compilations TypeScript sans émission de fichiers passent côté mobile et côté serveur. ESLint ne signale aucune erreur sur les 31 sources mobiles touchées et les 1 611 fichiers vérifiés respectent la limite de 400 lignes du projet.
- Aucun essai natif iOS ou Android, appel téléphonique, envoi externe, paiement réel ni déploiement. Les contrôles locaux ne mesurent ni la latence de production ni le rendu sur téléphone.

## 21 décembre 2026 — Réservation publiée et suivi à distance

La réservation directe associait toujours le compte à la personne transportée. Le suivi standard pouvait alors faire apparaître la position du titulaire ou lui proposer de confirmer une étape depuis un autre lieu.

- Le choix du bénéficiaire s’applique aussi aux réservations gratuites ou payantes. Un changement de bénéficiaire réinitialise le départ et son repère. Le départ publié est proposé pour l’invité et reste modifiable. Le contrôle des 100 m, les limites de places, la négociation et les modalités de paiement restent en place. Un trajet exigeant la vérification d’identité du passager reste réservé aux voyageurs vérifiés. Le serveur contrôle aussi cette règle à l’acceptation.
- Le demandeur déclare avoir l’accord de l’invité pour le partage de son contact et le suivi. Les coordonnées de la réservation directe restent limitées au titulaire et, après acceptation, au conducteur concerné pendant la prise en charge. Les autres passagers ne voient pas le profil du titulaire à cette place.
- « Suivre à distance » ouvre une carte en lecture seule. Le suivi commence quand la réservation est acceptée et que le trajet est en cours. Le mobile écoute la position du conducteur avec repli HTTP. Il masque le marqueur hors connexion ou après deux minutes sans relevé récent. Le GPS du demandeur ne sert ni à suivre l’invité ni à valider son embarquement.
- Le conducteur confirme l’embarquement et la dépose. Le serveur filtre les actions réservées au voyageur et ferme le suivi de cette réservation à la dépose. Les autres réservations conservent leur propre suivi. Le titulaire garde accès aux détails et au paiement. L’événement local de confirmation manuelle est envoyé après validation en base.

### Fichiers complémentaires

- Mobile, saisie et détails — `app/trip/[id].tsx`, `components/trip-request/RequestPassengerChoice.tsx`, `features/trip-detail/{TripBookingModal,DriverReservationModal,TripDetailActionsFooter,TripDetailContentSheet}.tsx`, `hooks/trip-detail/useTripBooking{LocationForm,Submission}.ts`, `hooks/trip-detail/useTripDetail{Access,Activity,Controller,Tracking}.ts`, `store/api/booking/createBooking.endpoints.ts`.
- Mobile, suivi — `app/booking/navigate/[id].tsx`, `features/passenger-navigation/{GuestRideMonitor.tsx,remoteRideState.ts,PassengerNavigationMap.tsx,passengerRideProgress.ts}`, `hooks/passenger-navigation/usePassengerNavigation{Controller,Data,Tracking}.ts`, `usePassengerDriverLocationSync.ts`, `features/activity/rideTrackingSelection.ts`, `features/ride-recovery/rideRecoveryPresentation.ts`, `features/bookings/BookingListCard.tsx`, `hooks/request-detail/useRequestDetailController.ts`, `features/driver-navigation/{DriverNavigationMap.tsx,navigationModel.ts}`.
- Serveur — `src/database/migrations/1780000176000-GuestBookings.ts` et son index, `src/bookings/` (entité, DTO, module, service, commandes de création et de changement de statut, réponses, assistance à l’arrivée, attente et changement de destination), `src/trips/{trips,trip-co-passengers}.service.ts`, `src/trip-requests/{trip-requests,shared-trip-offers}.service.ts`.
- Serveur, suivi — `src/ride-declarations/{guest-ride-events,ride-confirmation-mode,ride-declaration.view,ride-declarations.service,commands/declare-ride-stage.service}.ts`, `src/tracking/{tracking.gateway,read-tracking-location}.ts`. Le test de performance PostgreSQL sépare les entrées GPS conducteur et passager pour respecter leurs types.

### Vérifications de l’extension

- Les 491 tests JavaScript mobiles de la sélection passent. Une dernière exécution de `tests/remoteRide.test.js` passe les quatre cas dont un test supplémentaire de l’écran avec carte simulée, recentrage, perte de réseau, expiration, dépose et changement de titulaire. Autres tests ciblés dans `tests/{guestRide,bookingLocationLabels,bookingLocationPermission,navigationHeaders,rideTrackingSelection}.test.js`.
- Côté serveur, 277 tests Jest passent dans 16 suites. Ils couvrent notamment les services de création et de confirmation et le relais des événements par `tracking.gateway.spec.ts`. La passe d’intégration isolée PostgreSQL/PostGIS et Redis réussit les 38 tests sélectionnés, avec 182 tests hors filtre. Le scénario de `dispatch-postgres.spec.ts` insère des réservations de test pour vérifier l’isolation des contacts et le suivi GPS. Les commandes de création et de confirmation sont vérifiées séparément.
- TypeScript passe des deux côtés. ESLint passe sur les sources mobiles contrôlées. Les 1 613 sources respectent la limite de 400 lignes. Les deux dépôts passent `git diff --check` sur le périmètre modifié.
- Aucune migration sur une base existante, aucun déploiement, aucun envoi ou paiement réel. Restent à valider sur appareils iOS et Android le rendu, la réception des positions pendant une course partagée et la reconnexion. Le relais entre plusieurs instances serveur n’a pas été testé.
