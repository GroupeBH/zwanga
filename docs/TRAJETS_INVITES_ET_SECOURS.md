# Trajets invités et véhicule de secours

## 22 décembre 2026 · mobile, API et site Zwanga

La personne à bord d’un trajet commandé par un tiers ne disposait pas d’une interface pour répondre à une interruption. Après une descente imposée par une urgence du conducteur, le demandeur devait reconstruire le trajet restant.

### Personne à bord

- À la création d’une demande ou d’une réservation publiée pour un tiers, le serveur conserve son accord et génère un identifiant temporaire distinct du lien d’accès. Les anciennes commandes dépourvues de cet identifiant ne déclenchent aucun envoi rétroactif.
- Une fois l’embarquement enregistré, une tâche vérifie les réservations toutes les dix secondes. Elle envoie un lien en SMS et sur WhatsApp et suit séparément la réussite des deux canaux. Une réservation n’a qu’une invitation. Un échec entraîne de nouvelles tentatives sur le canal concerné, jusqu’à quatre essais au total.
- L’ouverture du lien ne déclenche aucun SMS à elle seule. Sur un nouveau navigateur, l’invité demande un code à six chiffres, valable cinq minutes et consommable une fois. Le serveur impose une minute entre envois, huit envois par invitation et cinq essais par code. Le navigateur conserve un cookie HttpOnly propre à l’invitation. Les sessions expirent au plus tard 24 heures après son émission.
- La page présente les deux lieux, l’état du trajet et les arrêts. L’invité peut demander ou retirer une descente d’urgence, confirmer ou refuser une pause, attendre la reprise ou consulter la somme due avant de confirmer sa descente. Après avoir choisi d’attendre, il peut encore descendre tant que la pause se poursuit. Les actions cessent à la dépose. Le téléchargement de l’application est proposé sans être obligatoire.
- L’application synchronise les invitations au chargement des onglets d’un compte vérifié. Seul un numéro vérifié, unique et correspondant à l’invité permet de rattacher les invitations émises depuis moins de 30 jours. La liste présente jusqu’à 50 trajets rattachés. Le numéro de rapprochement est effacé de la table d’accès après 30 jours. L’installation seule ne permet pas de reconnaître le compte.
- Lors d’un premier rattachement en cours de trajet, une notification est enregistrée pour le demandeur. Sa réservation, son suivi du conducteur et ses obligations de paiement sont conservés. Les confirmations à bord restent réservées à l’invité.

### Reprise après une urgence du conducteur

1. Une interruption pour urgence doit être confirmée puis la personne à bord doit valider sa descente et le montant de la partie parcourue. Une simple attente ou une pause ordinaire ne lance aucune recherche.
2. Le demandeur retrouve le secours dans ses trajets et par notification. La réservation doit être terminée, la position d’arrêt connue et le montant initial arrêté. La fenêtre de recherche retenue est de 30 minutes après la décision de descendre.
3. Le serveur reprend la position enregistrée à l’interruption, la destination individuelle, les places, le type de véhicule et le mode de paiement. Le prix du trajet restant est calculé séparément. Le tarif proposé est valable cinq minutes dans la limite de la fenêtre de recherche.
4. Seul le demandeur peut valider ce nouveau prix, même pour un invité. La validation crée une demande immédiate au budget affiché. La recherche de proximité doit être active. L’ancien conducteur est exclu. Une transaction empêche deux validations concurrentes de créer deux demandes. La disponibilité d’un autre véhicule dépend de l’offre locale.

### Alerte automatique au support

Le 22 décembre 2026, ajout du suivi des recherches de secours sans conducteur confirmé. Le problème concernait aussi les demandes pour un invité, qui ne pouvait pas ouvrir un dossier au nom du demandeur.

- La validation du nouveau prix programme une vérification à trois minutes. Consulter le tarif ou choisir d’attendre ne déclenche rien. Une offre reçue sans conducteur confirmé reste une recherche en cours.
- Le serveur examine au plus 25 échéances toutes les 15 secondes par instance. L’échéance est conservée en base et le délai réel peut augmenter en cas de panne ou de surcharge. Il écarte les recherches annulées, expirées, supprimées, devenues non immédiates ou déjà attribuées.
- Le verrouillage de la demande et de l’offre de secours protège la création du ticket. Le message initial, les notifications et le lien avec le ticket sont enregistrés dans la même transaction. Une erreur laisse l’échéance à traiter. Les recherches ordinaires restent inchangées.
- Le dossier urgent de catégorie Sécurité appartient au demandeur. Sa notification ouvre **Notifications → Assistance**. Dans Zwanga Admin, la cloche et les alertes navigateur activées ouvrent le ticket. Le message de notification ne contient ni le contact de l’invité ni sa position. Le serveur vérifie de nouveau le rôle, la recherche et la prise en charge du ticket avant un envoi différé à un administrateur.
- La recherche continue aux conditions déjà validées. Le support vérifie son état avant intervention. Un ticket déjà ouvert reste consultable si un conducteur est trouvé ensuite. L’alerte ne valide aucun changement de prix et ne contacte aucun service d’urgence extérieur.

**Fichiers de cette évolution**

- Serveur dans `zwanga-backend/src` — `trip-requests/save-rescue.ts`, `support/{rescue-support,rescue-support-notifications,support.module}.ts`, `notifications/{admin-web-push.service,notifications.service,entities/notification.entity}.ts`, `database/migrations/{1780000179000-RescueSupport,index}.ts`.
- Administration dans `zwanga-admin` — `app/components/admin/Topbar.tsx`, `app/(admin)/support/page.tsx`, `lib/features/notifications/{rescueSupport,webPush}.ts`, `public/admin-web-push-sw.js`.
- Mobile — `app/ride-rescue.tsx` et `features/notifications/notificationEffects.ts`.

**Contrôles de l’alerte du 22 décembre**

- Les 59 tests mobiles ciblés, dont `tests/guestRescue.test.js`, et les 34 tests de l’admin dans `tests/adminPushWorker.test.cjs` et `tests/supportReports.test.cjs` ont réussi. Ils couvrent le délai annoncé, le lien vers Assistance, le lien vers le ticket et la gestion des identifiants invalides.
- Les trois scénarios de `src/guest-rides/guest-rides.postgres.spec.ts` ont réussi sur PostgreSQL isolé avec PostGIS. Le test vérifie l’échéance enregistrée puis l’avance en base. Il couvre le passager et l’invité, les recherches terminées, l’annulation de la transaction après une panne simulée, la reprise concurrente, la création unique et la suppression d’un envoi différé devenu inutile. Le navigateur et le fournisseur push sont simulés.
- Les 36 tests PostgreSQL existants de `notification-inbox-postgres.spec.ts` et `field-requests.postgres.spec.ts` ont réussi. Ils contrôlent les régressions sur la boîte de réception et les alertes des agents. Le filtre SQL de lecture des alertes de secours a aussi été vérifié séparément sur 48 combinaisons de rôle, statut et activation dans SQLite en mémoire. Ce contrôle ponctuel porte uniquement sur la condition d’accès. L’ajout de ces variantes à la suite PostgreSQL n’a pas été enregistré, le délai de la revue automatique des permissions ayant expiré.
- TypeScript a réussi pour le serveur, le mobile et l’admin. ESLint a réussi sur les deux fichiers applicatifs mobiles modifiés. Le délai réel en charge et la réception sur un navigateur abonné restent à mesurer.

### Fichiers du parcours invité et de la reprise

- **Mobile** — `components/trip-request/RequestPassengerChoice.tsx`, `components/trip/PassengerInterruptionChoice.tsx`, `components/ProtectedAppStack.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/trips.tsx`, `app/guest-rides.tsx`, `app/ride-rescue.tsx`, `features/guest-rides/GuestRideEntry.tsx`, `features/passenger-navigation/{GuestRideMonitor.tsx,remoteRideState.ts}`, `features/trip/interruptionChoice.ts`, `features/notifications/notificationEffects.ts`, `store/api/guestRidesApi.ts`.
- **API** — dans `zwanga-backend/src`, `app.module.ts`, `guest-rides/`, `messaging/messaging.service.ts`, `bookings/bookings.service.ts`, `trips/{driver-interruption.workflow,trips.service}.ts`, `trip-requests/{guest-passenger,ride-rescues.controller,save-rescue,trip-requests.module,trip-requests.service}.ts` et le registre `database/migrations/index.ts`.
- **Site** — dans `zwanga-web`, `app/invite/{page.tsx,GuestRide.tsx,guest.module.css,api/route.ts}` et `next.config.mjs`.

### Mise en service et limites

Pour l’alerte au support, appliquer `1780000179000-RescueSupport` après les deux migrations de reprise et avant le démarrage du nouveau serveur. Cette migration ajoute l’échéance et le lien du ticket et reprend les recherches de secours encore ouvertes. Elle ne crée aucun ticket directement. Les alertes navigateur nécessitent la configuration du service de notifications web de l’admin et un navigateur abonné. Le dossier et la cloche restent utilisables sans cet abonnement.

Les migrations `1780000177000-GuestRideAccess` puis `1780000178000-RideRescueOffers` doivent précéder le code serveur. Vérifier la normalisation des numéros, la configuration du site HTTPS et de son relais API, la tâche planifiée, les canaux SMS et WhatsApp avec le modèle du fournisseur, puis la recherche de proximité. L’accès invité est désactivé par défaut. Les paramètres concernés sont `GUEST_RIDES_ENABLED`, `ZWANGA_PUBLIC_WEB_URL`, `GUEST_WHATSAPP_TEMPLATE`, `DRIVER_DISPATCH_ENABLED`, `NEXT_PUBLIC_SITE_URL` et `NEXT_PUBLIC_API_PUBLIC_URL`.

### Vérifications locales du parcours initial

| Périmètre | Résultat et contrôles |
| --- | --- |
| Mobile | 106 tests Node réussis sur neuf fichiers, dont `tests/guestRescue.test.js`, `remoteRide.test.js`, `accountTabs.test.js` et `interruptionChoice.test.js`. Affichage des deux montants, validation volontaire, double appui, entrée unique dans Mes trajets, suivi à distance et notifications. |
| Serveur | 42 tests Jest réussis sur quatre suites, puis 126 sur huit suites. Les huit cas de `guest-passenger.spec.ts` sont communs aux deux passes. Les tests couvrent notamment les deux types de commande, les accusés de réception simulés, les rôles, la protection contre le rejeu, la décision après attente et le renouvellement du prix expiré. |
| PostgreSQL | Les trois scénarios de `guest-rides.postgres.spec.ts` sont inclus dans la première passe. Les deux migrations ont été exécutées sur une instance jetable avec PostGIS. Le test simplifie la normalisation téléphonique et la table des exclusions existante. Il vérifie l’enregistrement de l’exclusion du premier conducteur et une seule création concurrente. Le calcul de distance, le tarif recommandé et la distribution aux conducteurs sont simulés. |
| Site | 16 tests Node réussis dans `tests/guest-ride.test.cjs` et `public-tracking.test.cjs`. Le parcours du composant invité utilise un navigateur simulé, du code SMS jusqu’à la descente. Le relais vérifie l’origine et l’isolation des cookies entre trajets. |

Les contrôles TypeScript sans émission ont réussi pour le mobile, le site et la configuration de compilation du serveur. ESLint a réussi sur les fichiers applicatifs mobiles modifiés. Les vérifications Git des différences suivies n’ont signalé aucune erreur d’espacement.

Les tests locaux utilisent des données synthétiques et des fournisseurs simulés. Aucune migration sur la base de l’utilisateur, aucun déploiement, envoi réel ou paiement réel. La livraison sur les réseaux mobiles, le retour depuis les boutiques, l’ouverture du lien dans les navigateurs intégrés, les notifications sur appareils et les performances en charge restent à tester.

La page ouverte et visible consulte le trajet toutes les dix secondes. Une page fermée ne reçoit pas les changements en direct. Pour éviter que les invités se partagent les 60 lectures par minute du relais, les lectures et actions utilisent un quota par session récemment vérifiée. Le serveur ne garde pour ce calcul que les empreintes des 4 096 dernières sessions vérifiées pendant 90 secondes. L’autorisation requiert toujours une session valide en base. Les accès inconnus et les demandes de code restent soumis aux quotas par adresse réseau. Tester les pics d’ouverture et les redémarrages des instances avant la mise en service.
