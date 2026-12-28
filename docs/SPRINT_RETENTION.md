# Rétention et relances Zwanga — 27 décembre 2026

## Problème et périmètre

Un jeton de notification peut expirer alors que le compte reste actif sur un autre téléphone. L’ancienne inscription aux annonces de mise à jour concernait une installation anonyme. Elle ne permettait pas de conclure à un départ ou à un accord marketing. Les relances comportent un risque de doublons et de coût après un retour ou un retrait d’accord.

## Parcours ajouté

- Le mobile conserve son identifiant aléatoire et sa preuve locale dans le stockage sécurisé. À l’ouverture au premier plan avec réseau et lors d’un changement de compte, il signale le système, la version et le numéro de build. Un succès limite les reprises identiques à un contact toutes les six heures par session. Aucun GPS, minuteur périodique ou dialogue de permission supplémentaire. La synchronisation des jetons de mise à jour existante reste séparée.
- Dans **Paramètres → Relances Zwanga**, l’utilisateur choisit indépendamment SMS et WhatsApp. Le service vérifie le compte courant par JWT, son numéro vérifié, l’absence d’opposition et la révision du choix. Un changement de numéro rend l’accord précédent inapplicable. Les accords démarrent désactivés et l’OTP ne vaut jamais accord. L’opposition par lien bloque les relances des deux canaux.
- Dans **Admin → SMS marketing → Rétention**, les équipes habilitées peuvent filtrer les installations de production liées selon la plateforme, la version, le rôle, la période de dernière activité à Kinshasa et l’état. L’export CSV paginé reprend les filtres et omet les identifiants techniques, numéros et jetons. Un changement du nombre de résultats interrompt l’export. Un changement simultané de rang à nombre constant reste possible entre deux pages.
- « Préparer une relance » ouvre l’éditeur de campagne. Les filtres de consultation ne sont pas un ordre d’envoi. L’équipe y choisit le segment et le canal, vérifie les exclusions et le coût, enregistre la révision puis réalise le test obligatoire et confirme explicitement le lancement. Les campagnes classiques et terrain gardent leur propre périmètre.

## Interprétation et limites

Les paramètres de politique côté serveur donnent par défaut sept jours d’inactivité, un délai de 72 heures depuis le signal de retrait et deux relances déjà soumises au maximum sur trente jours cumulés pour les deux canaux. Le plafond global de fréquence des campagnes reste applicable. Les paramètres administrables au déploiement sont documentés dans `retention.policy.ts` et `sms.config.ts`.

Un rejet FCM « unregistered » ou Expo « DeviceNotRegistered » ne renseigne un signal que si le jeton correspond encore. Les jetons mal formés, pannes, refus de permission et délais de réponse ne suffisent pas. La qualification « probable » reste une estimation. Elle exige une absence d’activité récente sur l’ensemble des appareils de production liés et un signal au moins aussi récent que la dernière activité connue. Une session ouverte hors ligne ne devient visible qu’après synchronisation. L’absence de jeton limite la détection et aucune date exacte de désinstallation n’est déduite. L’interface interprète le retour d’une installation après un jeton retiré ou sept jours sans contact. Un autre appareil actif bloque également les relances du compte.

L’historique local à chaque installation garde douze événements au maximum. Un changement de titulaire ou une suppression efface les signaux du précédent titulaire. Les délais de purge des installations et jours d’activité restent ceux de la maintenance mobile existante. L’historique des choix est rattaché au compte et supprimé avec la suppression physique du compte. La durée d’archivage des preuves en cas de suppression logique doit être validée avant activation.

Le rapport observe les installations déjà liées au moment de l’envoi et revenues pendant les sept jours calendaires UTC suivant ce jour. La réinstallation sur un nouvel appareil, les retours le jour même et les suppressions d’installation peuvent diminuer ce chiffre. Il ne mesure ni lecture ni causalité. Les comparaisons marketing avec témoin restent distinctes. Un accusé d’acceptation de l’opérateur n’établit pas la réception par la personne. Les coûts réels et le coût par retour ne sont pas disponibles sans relevé fournisseur.

## Intégration et déploiement

1. Appliquer la migration additive `1780000186000-RetentionSignals` sur un environnement de recette puis vérifier son index, le déclencheur et le cycle de purge. Elle ajoute des signaux bornés aux installations, des choix versionnés, leur historique et un index des envois. Elle ne fabrique aucun historique.
2. Mettre à niveau **toutes** les instances API et workers marketing avant d’autoriser la création des nouvelles campagnes. Le même moteur conserve ses verrous, budgets, limitation de débit, créneau de Kinshasa, tests de révision, déduplication et absence de nouvelle tentative automatique en cas de réponse ambiguë. Le dernier contrôle intervient avant l’appel fournisseur. Une requête déjà partie ne peut être rappelée.
3. Activer explicitement les opérations mobiles et la rétention côté serveur, puis le suivi au prochain build mobile. Activer les envois uniquement après recette et validation des consentements. Les commandes d’envoi réutilisent les prérequis du service SMS. Une erreur fournisseur WhatsApp ne provoque aucun basculement SMS.
4. Pour WhatsApp, exiger l’approbation Meta d’un modèle marketing contenant le texte configuré et un seul paramètre de corps pour le lien de retrait. Renseigner la version API supportée, la langue, le modèle, le numéro émetteur, le texte et le jeton via le gestionnaire de secrets. Vérifier la correspondance du rendu, le tarif et le traitement des retraits hors lien avant activation. Sans configuration complète et approbation explicite, le canal reste indisponible. Aucun envoi à partir d’un compte WhatsApp personnel.
5. En cas de retour arrière, arrêter et annuler d’abord les relances et vérifier qu’aucune n’est en file ou en vol. Désactiver la fonctionnalité, puis revenir aux versions précédentes. Préserver les preuves et les accords, le retrait de la migration détruirait ces données.

## Fichiers principaux

- Mobile — `hooks/useRetentionContact.ts`, `components/InstallationUpdatesCoordinator.tsx`, `store/api/retentionApi.ts`, `app/settings.tsx`, `components/RetentionChoices.tsx`, `tests/retentionContact.test.js` et `tests/auditScreenCorrections.test.js`.
- Backend — `src/database/migrations`, `src/notifications/notifications.service.ts`, `src/sms-marketing/retention.controller.ts`, `retention.policy.ts`, module SMS et fichiers `sms.*` d’audience, validation, livraison, désinscription et tests.
- Admin — `app/(admin)/sms-marketing` et `lib/features/smsMarketing`.

## Vérifications et recette restante

Les vérifications du 27 décembre portent sur du code local et des fournisseurs simulés. Les suites se recoupent et leurs totaux ne s’additionnent pas.

- Mobile — 46 tests JavaScript existants et deux tests du nouveau contact réussis. ESLint ciblé réussi. Les tests couvrent notamment l’absence de suivi si la fonction est désactivée, la limitation des contacts et le changement de compte.
- Admin — 36 tests de marketing et de permissions réussis, contrôle TypeScript sans émission réussi. Aucun exécutable de lint installé dans ce dépôt pour cette passe.
- Backend — 109 tests SMS, HTTP et politiques réussis sur PostgreSQL 18 isolé. Les scénarios comprennent le jeton retiré, un second appareil actif, le retour et le retrait du consentement après réservation du message par le worker. Une autre passe de 68 tests couvrant notamment les reçus Expo, le masquage des traces et le modèle WhatsApp avec fournisseur simulé a réussi. Le pilote PostgreSQL a signalé une dépréciation liée aux requêtes concurrentes pendant les tests. ESLint a réussi sur `retention.controller.ts` et `retention.policy.ts`. La vérification du périmètre SMS élargi reste en échec, notamment sur le typage des retours de requêtes des modules existants.

En recette isolée, vérifier l’ouverture anonyme puis authentifiée, l’accord distinct par canal, une rotation de jeton suivie d’un ancien rejet, une reconnexion sur un second appareil puis l’export filtré et la prévisualisation sans envoi. Tester les écrans sur iOS, Android et navigateur avant activation. Aucun test physique, envoi externe, débit, déploiement ou migration d’une base partagée n’a été effectué pour ce lot.

## Seconde vérification backend du 27 décembre 2026

Les nouvelles branches de livraison héritaient de résultats SQL non typés. Dans `src/sms-marketing/sms.delivery.ts` et `sms.campaigns.ts`, les types précisent désormais les données lues, les autorisations et la distinction entre destinataire réservé, ignoré ou absent. Les tests `sms.policy.spec.ts` et `sms.postgres.spec.ts` vérifient la forme du corps simulé et la présence d’une réservation avant utilisation. Le choix du destinataire dans `src/notifications/notifications.service.ts` utilise des métadonnées typées. Les règles de campagne, les délais et les autorisations sont conservés.

Sur ces cinq fichiers, la comparaison du rapport ESLint avec les lignes ajoutées de `git diff -U0` passe de 58 signalements hors formatage à zéro, sans modifier les règles. Le lint des fichiers entiers reste en échec sur les lignes non modifiées. Les huit écarts de formatage relevés dans les ajouts du service de notifications ont été corrigés et contrôlés de nouveau lors de l’intégration. Les contrôles `git diff --check` ciblé et `tsc --noEmit --incremental false` du backend ont réussi. Les cinq suites SMS PostgreSQL, HTTP, politiques, reçus Expo PostgreSQL et service de notifications totalisent **157 tests réussis sur 157** en 59,8 s, fournisseurs simulés et PostgreSQL 18 jetable. Ce total recouvre les tests SMS précédents.

## Références fournisseur

La distinction entre retrait, expiration et erreur temporaire repose sur les [codes FCM](https://firebase.google.com/docs/cloud-messaging/error-codes), la [gestion des jetons](https://firebase.google.com/docs/cloud-messaging/manage-tokens) et les [reçus Expo](https://docs.expo.dev/push-notifications/sending-notifications/). Le connecteur de modèle suit la [politique WhatsApp Business](https://business.whatsapp.com/policy/) et l’[exemple officiel Meta](https://www.postman.com/meta/whatsapp-business-platform/request/o65u5m5/send-message-template-text).
