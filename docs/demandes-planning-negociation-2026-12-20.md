# 20 décembre 2026 — Planning du conducteur et négociation du prix

## Problème

L’accueil permettait d’accepter directement une demande. Le conducteur apprenait le chevauchement après le refus du serveur. Le lien vers la course précédente regroupait modification et annulation. La proposition d’un autre prix était peu visible, en particulier lorsqu’un passager avait plusieurs offres.

## Changements appliqués

- Sur le backend, la lecture authentifiée `GET /trip-requests/:id` demande un aperçu `driverScheduleConflict` après contrôle de l’accès. Seul le conducteur qui consulte une demande ouverte peut recevoir son propre conflit. Une requête SQL supplémentaire reprend les critères d’admission existants. Elle renvoie en priorité le trajet en cours, puis le premier conflit par heure de départ. Le passager, les listes et les lectures internes restent inchangés.
- À l’accueil, après une course et dans le détail, l’aperçu indique le trajet précédent et son horaire. Pour un trajet prévu, « Modifier l’horaire » ouvre l’éditeur. « Annuler ce trajet » mène à la vérification du trajet avant confirmation. Pour une commande déjà acceptée, le retrait conserve les contrôles d’embarquement et de paiement. Une commande sans trajet lié mène à la gestion de la prise en charge. Un trajet en cours reste protégé. Le partage conserve son parcours dédié.
- Après une modification ou une annulation réussie, le conducteur retrouve la nouvelle demande. Le mobile relit les données à la reprise de l’écran. Un second conflit, une attribution ou une expiration peut empêcher l’acceptation. La demande reste à accepter explicitement. Le serveur refait le contrôle sous verrou. En cas de conflit tardif ou de serveur sans aperçu, la gestion de l’erreur 409 reste disponible.
- Le conducteur accède à la négociation depuis les détails de la commande. Le passager voit son budget et la proposition, et peut négocier une première offre compatible. Les propositions à traiter passent avant celles en attente. La réponse finale du conducteur reste visible même si l’identifiant de l’offre ne change pas. Le formulaire sépare la saisie d’un nouveau prix et l’acceptation du prix reçu.
- Pour une demande, la saisie est un total, converti sans arrondi en prix par place. Pour un trajet publié payant, le bouton « Négocier le prix par place » apparaît avant les adresses. Les anciens formats d’offres, les prix fermes, la vérification d’identité, les contraintes de véhicule et les délais continuent de s’appliquer.

## Fichiers du mobile

- `app/trip/navigate/` — `[id].tsx`.
- `components/home/` — `HomeRequestModal.tsx`.
- `components/trip/` — `NextRequestAfterTrip.tsx`.
- `features/home/` — `HomeRequestModal.styles.ts`.
- `features/notifications/` — `passengerResponseNotice.ts`.
- `features/request-detail/` — `DriverScheduleNotice.tsx`, `NegotiationPriceInput.tsx`, `PassengerPriceOffers.tsx`, `RequestCounterOffer.tsx`, `RequestDriverDecision.tsx`, `RequestPendingOfferActions.tsx`, `RequestSearchScreen.tsx`, `counterOfferPolicy.ts`, `scheduleConflict.ts`.
- `features/requests/` — `DriverOffersList.tsx`.
- `features/trip-detail/` — `BookingPriceProposalField.tsx`, `DriverTripActionsBar.tsx`, `TripBookingSteps.tsx`.
- `features/trip-request/` — `negotiationStyles.ts`.
- `hooks/home/` — `useHomeMapNavigation.ts`, `useHomeRequestDecision.ts`.
- `hooks/request-detail/` — `useRequestDetailController.ts`, `useRequestDriverActions.ts`.
- `hooks/trip-detail/` — `useDriverTripWorkspace.ts`, `useTripDetailData.ts`, `useTripDetailEditSubmission.ts`, `useTripDetailEditor.ts`.
- `store/api/trip-request/` — `requestMapper.ts`, `serverTypes.ts`.
- `types/` — `tripRequests.ts`.

## Fichiers de zwanga-backend

- `src/common/` — `driver-schedule-conflict.ts`.
- `src/trip-requests/dispatch/` — `driver-schedule-policy.ts`, `dispatch-postgres.spec.ts`.
- `src/trip-requests/` — `trip-requests.service.ts`, `trip-requests.controller.ts`.

## Tests mobiles adaptés ou ajoutés

- `tests/` — `bookingPriceProposal.test.js`, `counterOfferActions.test.js`, `driverOffersList.test.js`, `driverTripWorkspace.test.js`, `driverTripWorkspaceUi.test.js`, `homeRequestDecision.test.js`, `homeRequestModal.test.js`, `priceNegotiation.test.js`, `requestDecisionLayout.test.js`, `requestScheduleConflict.test.js`, `requestSearchScreen.test.js`, `tripReprogram.test.js`, `tripStartNavigation.test.js`.

## Vérification locale et limites

- Les 545 tests JavaScript des 45 fichiers ciblés passent. Ils couvrent notamment la navigation après fermeture du panneau, les doubles appuis, le changement de compte, la perte de connexion, l’échec d’une modification, le retrait, les offres concurrentes et les montants de plusieurs places. Les branches iOS et Android sont simulées.
- Les 1 609 sources mobiles contrôlées respectent la limite du projet de 400 lignes par fichier.
- Les vérifications TypeScript du mobile et du backend passent. ESLint ne signale aucune erreur sur les 30 sources mobiles modifiées. Les deux dépôts passent le contrôle des espaces `git diff --check` sur le périmètre concerné.
- Côté serveur, 185 tests sur 186 passent au premier lancement des deux suites de planning et de distribution sur PostgreSQL/PostGIS et Redis temporaires. Un scénario HTTP de vérification d’identité dépasse cinq secondes. Relancé avec le même délai, il passe, tout comme le test du contrôleur vérifiant la confidentialité de l’aperçu et sa disparition après déplacement ou annulation du trajet. Le dépassement initial reste à surveiller.
- Aucun déploiement, envoi réel, paiement ou changement de schéma. L’aperçu nécessite la mise à jour du backend. Rendu, clavier et navigation native restent à vérifier sur téléphones iOS et Android. Aucun résultat sur la latence de production ou la stabilité native n’est déduit de ces tests.
