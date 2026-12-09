# Rechercher un autre conducteur après un refus de destination

## Périmètre et règles retenues — 9 décembre 2026

Mobile Zwanga et backend NestJS, sans déploiement. Un refus du conducteur ne doit pas laisser le passager sans chemin vers une autre course. La réservation précédente n'est ni effacée ni artificiellement marquée payée.

Le changement de destination existant concerne un passager déjà embarqué. Le changement de conducteur avant embarquement conserve son parcours existant.

Après un refus, « Changer de conducteur » reste accessible dans la navigation passager, même après fermeture du message temporaire. Deux choix :

1. **Demander un arrêt au conducteur** : confirmation de dépose par celui-ci, règlement de la partie parcourue, puis nouvelle recherche.
2. **Déclarer être descendu en sécurité** : estimation du montant à régler, confirmation explicite que toutes les personnes de la réservation sont réellement descendues et en sécurité. La dette est conservée et la nouvelle recherche est autorisée sans attendre son paiement. Il ne s'agit pas d'une confirmation faite au nom du conducteur.

La nouvelle demande reprend la destination refusée et son repère. Le départ est « Maintenant », depuis une position actuelle récupérée à nouveau à la soumission. Le passager vérifie le nouveau prix, les places, le véhicule et le paiement avant de commander. L'ancien conducteur est exclu de cette demande uniquement, sans pénalité ni attribution d'un refus de sa part.

## Implémentation effective

### Mobile

- `app/booking/change-driver/[id].tsx` : écran des deux choix, estimation, consentement de sécurité, état d'attente, lien vers la course précédente et reprise d'une recherche déjà créée.
- `hooks/destination-change/useDestinationRecovery.ts`, `features/destination-change/destinationRecoveryModel.ts`, `store/api/destinationRecoveryApi.ts` : API de reprise, verrou contre les doubles clics, contrôle des réponses tardives après changement de réservation, d'écran ou de session.
- `features/destination-change/PassengerDestinationChange.tsx`, `hooks/destination-change/usePassengerDestinationChange.ts`, `features/passenger-navigation/PassengerNavigationInfoCard.tsx` : accès persistant au parcours après refus et dépose.
- `hooks/trip-request/useRequestTripController.ts`, `useRequestSubmission.ts`, `utils/requestNavigation.ts`, contrats API : identifiant de reprise, destination préremplie, position fraîche et horaire immédiat recalculé juste avant envoi.
- `components/trip-request/HomeRequestScreen.tsx`, `HomeRequestChoices.tsx`, `HomeRequestExtras.tsx` : indication de nouvelle course, destination conservée, pas d'horaire différé ni de ciblage d'un conducteur dans ce parcours. Les commandes ordinaires conservent ces choix.

### Backend

- `src/bookings/destination-changes/destination-recovery.{entity,dto,policy,service}.ts` et contrôleur existant : lecture et choix de reprise, vérification de propriété et du dernier refus, déclaration auditée et montant recalculé côté serveur.
- `src/bookings/bookings.service.ts` : confirmation d'arrêt sérialisée avec la sortie déclarée ; annulation/refus d'arrêt conditionnels au statut encore en attente, pour ne pas écraser une sortie validée entre-temps.
- `src/trip-requests/destination-recovery-request.ts`, DTO et service de demandes : création et liaison de la nouvelle demande dans la même transaction que l'exclusion de l'ancien conducteur. Les mécanismes existants de sélection, notification et acceptation consultent cette liste d'exclusion.
- `src/database/migrations/1780000164000-DestinationRecovery.ts`, registre des migrations, registre des entités et module bookings : nouvelle table `booking_destination_recoveries`, unicité par refus et par demande de remplacement, clés étrangères et contrôle du mode de reprise.

Routes : `GET` et `POST /bookings/:id/destination-change/recovery`. La commande habituelle `POST /trip-requests` accepte `destinationRecoveryId` et `pickupObservedAt` pour rattacher cette reprise.

## Précautions contre les régressions

- Les trajets et réservations des autres passagers ne sont pas terminés par cette déclaration. Le montant parcouru demeure payable dans le flux existant. Le prix de la nouvelle course ne le remplace pas.
- Une sortie déclarée renseigne la confirmation du passager, son horodatage et une méthode spécifique ; les champs de confirmation de dépose du conducteur restent faux/vides.
- Position datée de moins de 60 secondes, rejet de plus de 10 secondes dans le futur ; côté mobile, coordonnées valides et précision connue supérieure à 100 mètres refusée. Au dernier envoi, un départ déplacé de plus de 100 mètres impose de réactualiser le point. Ces vérifications ne constituent pas une preuve physique anti-usurpation GPS.
- L'estimation affichée doit correspondre au montant serveur au moment de confirmer. Elle ne peut pas être confirmée après expiration, changement de réservation ou retour tardif d'un ancien écran.
- Verrous dans l'ordre trajet → réservation → interruption/reprise, délai d'attente borné, appels de calcul d'itinéraire hors transaction. Ces choix suivent les recommandations PostgreSQL de transactions courtes et d'ordre constant des verrous.
- Notification conducteur enregistrée transactionnellement, sans envoi réseau avant validation de la transaction. Nouvelle recherche idempotente grâce au verrou et à l'identifiant de remplacement conservé.
- Les frais d'attente déjà calculés, minimums et subventions de l'interruption existante sont conservés. Un arrêt payant encore ouvert, un paiement fournisseur en vérification ou un trajet prépayé nécessitant remboursement empêchent la réduction autonome : terminer/résoudre cet état ou utiliser l'arrêt confirmé. Aucun remboursement ni prélèvement n'est déclenché par le bouton de sortie autonome.

## Vérifications et limites

- Tests mobiles ciblés : 170 réussites, aucun échec, avec I/O natifs simulés. Parcours de reprise, GPS, devis tardifs, sessions, doubles clics, conservation de la destination, envoi immédiat, références, horaire normal, navigation et présentation existantes.
- Tests backend ciblés : **176 réussites, aucun échec**, dans six suites, dont **13 scénarios sur PostgreSQL 18/PostGIS jetable**. La passe finale inclut les conflits confirmation conducteur/sortie passager et annulation/refus d'arrêt concurrents, ainsi que les suites existantes bookings et trip-requests.
- La recette PostgreSQL initialise une base neuve en boucle locale, applique la migration de reprise en montée/descente/montée, puis teste les transactions réelles, unicité, dette, exclusion et conflits. Les anciennes tables d'invitations servant uniquement à un backfill sont des fixtures vides. Le calcul d'itinéraire et les effets de règlement sont simulés ; aucun fournisseur réel n'est appelé. Le cluster et ses données synthétiques sont supprimés à la fin.
- TypeScript mobile/backend et ESLint mobile ciblé vérifiés. Runtime observé : Node 24.11.0, inférieur au minimum demandé par le projet 24.22.1 : rejouer dans la chaîne supportée avant publication.
- Lors de la passe initiale, la migration **n'avait pas été appliquée à la base habituelle de test ni à la production**. L'application locale ultérieure est décrite ci-dessous. Aucun service utilisateur, Metro ou backend habituel n'a été démarré/redémarré par ces interventions.
- Aucun essai physique Android/iOS, paiement réel, SMS/push réel ni validation de chauffe/crash. Ces tests ne certifient pas un build store.

Commandes de recette ciblée : `node --test` sur les suites mobiles destinationChange, destinationChangePassengerUi, destinationChangeDriverCard, destinationRecovery, tripRequestForm, requestAddressReferences, requestScheduleChoice, homeRequestUI, homeRequestFlow, homeRequestPickup, passengerNavigationCompact et passengerNavigationAvailability ; Jest `--runInBand --runTestsByPath` sur destination-recovery-postgres, destination-recovery.policy, passenger-interruption-fare, booking-destination-changes.service, bookings.service et trip-requests.service. La suite PostgreSQL utilise explicitement `AUDIT_TEST_POSTGRES_BIN` pointant vers des binaires locaux avec PostGIS et ne lit aucune configuration de base applicative.

## Recette native restante

Sur deux comptes de test, après migration de la base de test : refus de destination pendant une course ; fermeture/réouverture du message ; choix d'arrêt normal et règlement fictif ; sortie déclarée et recherche avec dette encore ouverte ; refus GPS et réactivation ; perte de connexion après validation ; relance de l'application ; appuis simultanés conducteur/passager ; vérification que l'ancien conducteur ne reçoit ni n'accepte la nouvelle demande. Rejouer avec une réservation de plusieurs places et un trajet partagé, sans interrompre les autres réservations.

## Diagnostic et migration locale après le signalement — 9 décembre 2026

L'écran « Impossible de vérifier cette reprise de course » a été relié à une réponse HTTP 404 `Cannot GET` sur la nouvelle route, observée dans le cache API du runtime Android local. Ce message technique indique une route absente, et ne permet pas de conclure que la réservation a disparu. Un contrôle séparé en lecture seule a confirmé l'absence de `booking_destination_recoveries` et de son entrée dans l'historique effectif `typeorm_migrations`.

Après autorisation explicite, seule `DestinationRecovery1780000164000` a été exécutée, via `scripts/audits/migrate-local-destination-recovery.cjs --apply --confirm-local-test`. Le script refuse les hôtes non locaux, n'initialise aucun service applicatif et n'exécute pas les autres migrations en attente. Création et inscription à l'historique sont atomiques ; contrôle de la table neuve vide avant validation. La relecture confirme table et migration présentes, sans nouvelle application. Aucun enregistrement de course, solde, dette ou paiement n'a été modifié par cette migration.

L'écran distingue maintenant les erreurs de connexion, de version serveur, d'accès et d'état de course, avec réessai en lecture seule et retour à la course. Les erreurs brutes et identifiants ne sont pas exposés. Une erreur ou une lecture en cours interdit aussi la confirmation d'un ancien devis de sortie. Tests de présentation/erreurs ajoutés dans `tests/destinationRecoveryScreen.test.js` ; protections du hook complétées dans `tests/destinationRecovery.test.js`.

Vérifications de cette passe : **73 tests JavaScript réussis**, TypeScript et ESLint ciblé conformes, nouveau rendu d'erreur constaté dans l'émulateur Android. La route n'est pas encore disponible au dernier contrôle : l'utilisateur a choisi de redémarrer lui-même le backend avec le code actuel. La migration seule ne recharge pas le serveur. Pas de validation du parcours connecté complet, de téléphone physique ou d'iOS dans cette passe ; aucun déploiement ni envoi/paiement réel.

## Correctifs après descente et paiement — 9 décembre 2026

### Causes constatées et correctifs

- **Cash confirmé ignoré par la reprise.** La politique ne reconnaissait que `paymentStatus = succeeded` ou un montant nul. L'encaissement cash enregistré reste pourtant à `not_required`, avec `cashReceivedAt` renseigné et sans `paidAt`. `destination-recovery.policy.ts` centralise maintenant cette reconnaissance ; `destination-recovery.service.ts` l'utilise aussi pour le montant restant dû. Une simple déclaration du passager, sans encaissement conducteur, ne suffit pas. Le champ d'encaissement conserve sa protection ORM `update:false`.
- **Arrêt ordinaire déjà terminé.** Le service autorise le rattachement d'une réservation terminée avec dépose enregistrée au dernier changement refusé. Verrous existants conservés ; pas de nouvelle interruption, notification, validation de dépose, estimation de l'ancienne course ou mouvement financier. Deux appels concurrents produisent un seul dossier de reprise. Un arrêt normal non réglé reste bloqué pour la création de la nouvelle demande.
- **Suite perdue après le reçu.** `useDestinationContinuation.ts`, `PassengerArrivalPaymentCoordinator.tsx`, `useArrivalPaymentNavigation.ts` et `ArrivalPaymentActions.tsx` proposent « Continuer vers ma destination » uniquement pour un reçu après arrivée, sans instruction cash encore non confirmée, et avec un dernier refus lu sur la réservation correspondante. Lecture sans polling, suspendue hors écran actif/connexion ; pas de données d'une autre réservation. La navigation attend la fermeture du reçu, se déduplique et s'annule lors d'un changement de session. Notation, facture et fermeture restent disponibles.
- **Reprise après fermeture du reçu.** `PassengerDestinationChange.tsx` conserve le raccourci dans la navigation d'une réservation terminée ; `BookingListCard.tsx` ouvre désormais la navigation propre à cette réservation depuis l'historique, plutôt que le trajet public. `app/booking/change-driver/[id].tsx` ne demande pas une seconde descente : si la première course est réglée, il propose de préparer la suivante. `useDestinationRecovery.ts` ouvre le formulaire prérempli ou la demande déjà créée. Aucune nouvelle demande n'est envoyée avant validation explicite de son prix et de ses champs.
- **Tuiles disproportionnées.** `PassengerRideOverview.tsx`, `PassengerCoPassengersAccess.tsx` et `TripShareAction.tsx` utilisent une largeur de tuile explicite, sans croissance flex ni base proportionnelle ; la grille n'étire plus ses enfants en hauteur. Hauteur minimale tactile conservée, pas de hauteur maximale bloquant les grandes polices. `PassengerNavigationInfoCard.tsx` reconnaît aussi le statut terminé, masque les actions de course encore en cours et n'affiche plus « pas encore démarré » pour un passager arrivé.
- **Erreur GPS de la capture.** Une lecture locale seule a trouvé la réservation active toujours embarquée, ses points présents, et une position véhicule datant de plus de trois minutes. Le calcul impose 90 secondes de fraîcheur : `booking-destination-changes.service.ts` explique désormais que le GPS du conducteur doit être actualisé, séparément du cas des points de course manquants. Ni remplacement par un GPS passager ni suppression du contrôle. Ce constat n'identifie pas à lui seul la cause de l'arrêt des mises à jour côté conducteur ; un socket connecté ne prouve pas la fraîcheur du GPS.

### Vérifications de cette passe

- **127 tests JavaScript mobile réussis**, 12 suites : destinationRecovery, destinationRecoveryScreen, destinationChangePassengerUi, tripRequestForm, postPaymentRating, arrivalPaymentSheet, passengerNavigationCompact, compactRequestBooking, destinationContinuation, passengerRideOverview, passengerCoPassengersAccess et tripShareAction. Couverture : conservation de la destination, reprise après cash, refus du cash non confirmé, absence de recherche avant arrivée, doubles clics, session expirée, données tardives/étrangères, historique et tailles des tuiles. Ces tests simulent les composants et I/O natifs.
- **183 tests backend réussis**, 6 suites : destination-recovery-postgres, destination-recovery.policy, booking-destination-changes.service, passenger-interruption-fare, bookings.service et trip-requests.service. Parmi eux, **16 scénarios PostgreSQL 18/PostGIS jetable**, transactions réelles et données synthétiques : cash enregistré, reprise sans ancien dossier, conservation exacte de la réservation, création concurrente unique, exclusion de l'ancien conducteur, refus avant règlement et protections existantes. GPS trop ancien : aucun calcul de route ni écriture ; un GPS frais permet ensuite le devis. Les fournisseurs et effets de règlement restent simulés.
- Le premier lancement PostgreSQL a échoué dans le bac à sable Windows ; exécution isolée hors de ce bac ensuite réussie. Deux nouvelles fixtures ont été corrigées pour écrire explicitement l'encaissement synthétique protégé contre les sauvegardes ORM ordinaires : aucune protection applicative n'a été retirée.
- TypeScript mobile conforme. ESLint source ciblé conforme ; les tests lintés ne présentent pas d'erreur, avec un avertissement de redéclaration de `__dirname` préexistant dans `tripShareAction.test.js`.
- Le contrôle TypeScript backend global inclut aussi des fixtures navigateur/admin et des tests hors périmètre : erreurs de modules React/alias/JSX et de typage de fixtures, plus tentative d'écriture du cache incrémental hors espace autorisé. Ne pas présenter cette commande globale comme réussie. Le contrôle séparé du code de build (`tsc --noEmit --incremental false -p tsconfig.build.json`) est réussi, sans écrire d'artefact.
- Capture Android locale après rechargement : actions compactes visibles derrière une autre fenêtre ; l'écran indique hors connexion. Pas de commande, dépose ou paiement déclenché dans l'application par cette passe. La reprise complète connectée reste à rejouer après chargement du backend corrigé et récupération d'un GPS conducteur récent. Aucun test sur iPhone/appareil physique, validation thermique ou garantie contre les crashs. Node local reste inférieur au minimum projet ; aucun déploiement ni nouvelle migration.
