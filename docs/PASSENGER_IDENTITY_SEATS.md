# Identité passager et nombre de places

Règle vérifiée dans `zwanga-backend` : `bookings.service.ts` et
`trip-requests.service.ts` utilisent `MAX_SEATS_WITHOUT_APPROVED_KYC = 2`.

- 1 ou 2 places : pas de vérification supplémentaire, sauf exigence du conducteur.
- Dès 3 places : identité approuvée nécessaire, quel que soit le rôle du compte.
- Réservation : le nombre de places restantes reste la limite effective.
- Demande / modification : moto à deux roues limitée à 2 places, trois roues à 3.
  Pas de plafond arbitraire par type pour une voiture, conformément au backend.
- Les contrôles du serveur restent autoritaires. Un refus `PASSENGER_KYC_REQUIRED`
  avec `reason: extra_seats` ouvre le parcours passager même si le cache local
  indiquait une vérification approuvée.

L'application partage cette validation dans `utils/passengerSeats.ts`. Les
composants utilisent le contexte d'identité existant et RTK Query, sans nouvelle
requête par changement de compteur. L'estimation des tarifs garde son debounce.
Les brouillons de demande restent dans Redux Toolkit.

L'utilisateur peut choisir son nombre de places avant de vérifier son identité ;
l'envoi est bloqué, pas le choix. Le texte explique la condition dès 3 places et
propose « Vérifier mon identité ». Les modals de réservation / modification se
ferment avant cette navigation puis se rouvrent au retour sans effacer la saisie.

## Condition demandée par le conducteur — 2026-12-07

Cette condition concerne un conducteur ou un trajet, pas l'accès global à Zwanga.
La vérification renforce la confiance ; elle ne garantit pas à elle seule la sécurité.
Les pièces et motifs de décision KYC ne sont pas communiqués au conducteur.

- Trajet publié : l'option existante `requiresPassengerKyc` est annoncée avant la réservation.
  Le passager peut vérifier son identité ou choisir un autre trajet. Le serveur conserve
  ses contrôles à la création, à l'acceptation et à l'embarquement, automatique compris.
- Demande passager : l'option est visible dans les détails de la commande côté conducteur.
  « Proposer avec vérification » crée une offre conditionnelle au budget affiché, avec
  le véhicule, la date et les repères choisis. Cela n'accepte ni ne démarre une course.
  Une contre-proposition de prix conserve également cette condition.
- Le passager retrouve une explication, l'accès au parcours `/verification` avec la source
  `driver_requirement`, le suivi d'un dossier en attente et le choix d'un autre conducteur.
  Refuser l'offre ne supprime pas la demande. Aucun lancement KYC ni accord automatique.
- Les délais existants restent applicables : en attribution séquentielle, la fenêtre de
  décision est de 120 secondes, au plus tard à la limite de départ. Le conducteur n'est
  pas réservé pendant toute une revue KYC. Une validation tardive ne ressuscite pas une offre.
- L'invitation initiale est persistée dans l'outbox existante : push normal et changement
  WebSocket silencieux, sans sonnerie de course ni relance KYC périodique. La récupération
  REST ne recrée pas cette sonnerie. Les échanges de prix suivants, déclenchés par les
  utilisateurs, conservent leurs alertes habituelles.

Backend : `CounterOfferDto` accepte les mêmes champs validés de condition et de route
que l'acceptation directe, puis réutilise `createDriverOffer` et ses verrous/contrôles.
`passenger-identity-offer.ts` isole le message et la relecture d'approbation sur la transaction
d'acceptation ; aucune donnée de pièce d'identité n'est chargée par ce nouveau contrôle.
Aucune nouvelle table, migration, variable d'environnement ou tâche BullMQ : la notification
utilise les traitements déjà présents. Les courses déjà engagées ne reçoivent pas de nouvelle
condition par ce flux. Les restrictions déjà existantes pour trois places et plus restent inchangées.

Déployer le backend avant le mobile pour reconnaître les nouveaux champs du DTO de
contre-proposition. Aucun déploiement ni changement de configuration n'a été effectué ici.
Les validations et leurs limites sont consignées dans `CHANGEMENTS_TECHNIQUES.md`.

## Profil

« Devenir conducteur » est une action distincte de « Vérifier mon identité ».
Seul le parcours conducteur demande un véhicule et peut activer le rôle conducteur.
Le profil passager ne présente plus le véhicule ou l'abonnement conducteur comme
des éléments manquants de sa vérification. Les noms techniques API restent inchangés,
mais l'interface parle de vérification de l'identité.

## Validation

Tests : `npm run test:trip-request` et `npm run test:profile`.
Sur iOS / Android : vérifier un passager sans véhicule, réserver puis demander 3–5
places, modifier une demande, revenir d'une vérification, vérifier la limite des
motos et d'un trajet presque complet, puis lancer volontairement le parcours
« Devenir conducteur ». Aucun paiement ou changement de rôle réel n'est effectué
par les tests unitaires.
