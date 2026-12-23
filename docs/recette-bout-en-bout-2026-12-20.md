# Recette locale de Zwanga du 20 décembre 2026

**Avis de recette — différer la validation de la mise à jour.** Le parcours documents aboutit sur les trois couches. Un crash du lanceur Expo a été observé sur Android. En navigation conducteur, les commandes chevauchent le panneau en texte agrandi dans l’aperçu web. Quatorze assertions backend restent en échec dans les tests tels que livrés. Les contre-épreuves orientent vers des données ou des attentes de test obsolètes. Elles ne remplacent pas la correction des suites ni une validation sur appareils.

## Périmètre et méthode

Les essais portent sur les fichiers de travail du mobile, de l’API et de l’admin. Les bases Git sont respectivement `0249b9c`, `65f88ea` et `4a60a2e`. Les modifications locales présentes pendant la recette font partie du périmètre. Ces identifiants seuls ne reproduisent donc pas intégralement l’état testé.

Les tests utilisent Node 24.22.1, PostgreSQL 18 avec PostGIS et des instances Redis temporaires sur la boucle locale. Les comptes, dossiers, pièces, codes et écritures proviennent des jeux d’essai. Aucun déploiement, aucune migration sur la base habituelle, aucun débit, SMS ou push réel. Les simulations de prestataires vérifient la réaction du code local. La livraison et la disponibilité des prestataires restent à valider séparément.

## Bilan des exécutions

| Périmètre | Réussites | Échecs | Ignorés |
| --- | ---: | ---: | ---: |
| Mobile, contrôle de livraison | 5 036 | 0 | 1 |
| Mobile, intégration HTTP locale | 33 | 0 | 0 |
| Admin, suite de tests | 479 | 0 | 0 |
| Backend, Jest sur 586 suites | 8 200 | 14 | 3 |
| Navigation conducteur, rendu web | 12 | 12 | 0 |

Pour les 8 217 tests Jest du backend, chaque fichier est compté une fois, en retenant la passe la plus complète entre la série initiale, la série SQL et les essais navigateur. Le test de charge lancé séparément remplace son résultat ignoré. Six suites gardent des assertions en échec après reprise de la suite de recouvrement. Trois scénarios de compatibilité financière avec une ancienne version requièrent l’identifiant du code effectivement déployé, indisponible pour cette recette. Les variantes de diagnostic ne sont pas comptabilisées dans les réussites.

### Charge locale de la recherche de conducteurs

Le test de `sequential-dispatch.postgres.spec.ts` utilise 120 conducteurs fictifs, un historique de 211 000 notifications, PostgreSQL et Redis. Trois instances du service partagent le même processus Node et le même pool SQL. Les deux séries de 60 demandes précréées ont toutes généré une invitation persistée dès le premier passage.

| Traitements simultanés | Durée totale | Médiane par appel | 95ᵉ centile par appel | Maximum par appel |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 2 633 ms | 40 ms | 62 ms | 93 ms |
| 8 | 1 052 ms | 114 ms | 298 ms | 373 ms |

Le traitement parallèle réduit la durée du lot et augmente le délai individuel. Ces mesures ponctuelles sur le poste de développement s’arrêtent à l’écriture de l’invitation et de la boîte d’envoi en SQL. Le réseau HTTP, le GPS, la réception du push et l’affichage sur téléphone restent hors mesure.

## Parcours croisés

| Parcours | Ce qui a été exercé | Résultat et portée |
| --- | --- | --- |
| Documents | Publication réservée au profil habilité, identité vérifiée, aperçu, signature avec deux images, reprise après double envoi, confidentialité, liste et détail | Réussi avec les définitions RTK Query des deux clients, HTTP NestJS, rôles, validation, migrations et PostgreSQL. Un dossier incomplet et la lecture par un autre compte sont refusés. |
| Rendez-vous et financement | Nouveau créneau, refus d’une réponse périmée, confirmation, vérification des originaux, 12 échéances, financement, traitement, remise et remboursement | Réussi. Le montant concorde sur les deux clients. Le dossier reste actif après remise tant que le solde est dû et sort du suivi courant après remboursement. |
| Réservation | Proposition de prix, consentement, reprise après perte de réponse, concurrence sur les places, permissions, invalidation du cache et routage des notifications | 10 cas réussis. Réseau HTTP local, SQL, boîte d’envoi et logique du client. |
| Crédit et commerce | Éligibilité, commandes, prix, commentaire transmis, consultations du catalogue, écritures et protection contre les doublons | 8 cas crédit et 9 cas commerce réussis, dont un écran produit exercé avec des dépendances simulées. |
| Inscription et récupération | OTP, inscription multipart, connexion, anciens clients, réinitialisation, invalidation des sessions et rejet du rejeu | 6 cas réussis avec SQL, Redis et fournisseur simulé. |
| Admin et trajets | Modification sans décalage du départ, modification explicite dans trois fuseaux, états terminaux, prix convenu et prise en charge | Réussi sur le composant avec hooks simulés et validation du corps par le DTO du serveur. Aucune écriture de trajet dans cette sonde. |
| Admin et dossiers | Filtres, relecture à la réouverture, proposition et confirmation d’un rendez-vous, destination et reçu | Les cinq contrôles complémentaires passent. La réouverture relit le dossier et retrouve le statut confirmé. |
| Chrome et admin | Campagnes, tâches asynchrones, filtres financiers et téléchargements Excel et PDF | Les deux suites comptent 35 succès dont deux scénarios pilotés dans Chrome. Une erreur non bloquante pour les assertions est détaillée plus bas. |
| Chrome et identité | Vérification de pièces, décision motivée, confirmation, reprise après échec, indisponibilité du prestataire | Réussi sur le composant réel avec API synthétique. |

Les 33 cas de `scripts/check-integration.cjs` correspondent aux lignes réservation, crédit, commerce et authentification. Les autres contrôles utilisent des jeux distincts ou rejouent des scénarios. Les additionner donnerait un total trompeur.

## Écarts observés

### Affichage des commandes en navigation

À 320 × 568 et 390 × 760, la barre des commandes du conducteur laisse un espace de 5 pixels CSS avec la taille de texte normale. Quand le texte est doublé, elle empiète de 11 pixels CSS sur le panneau dans les six états testés à chaque largeur. Les 12 cas normaux passent, les 12 cas agrandis échouent. L’assistance reste visible, les actions testées sont accessibles et aucun débordement horizontal n’est mesuré. Il s’agit du rendu React Native Web sous Chrome avec des données synthétiques. Les polices et le moteur de disposition natifs peuvent donner des valeurs différentes.

Le calcul dans `features/driver-navigation/driverNavigationLayout.ts` réserve 56 unités. Dans `DriverNavigationControls.tsx`, la hauteur des commandes est automatique avec un minimum de 56. Mesurer la hauteur réelle et la répercuter dans la position du panneau et du menu, puis vérifier avec les réglages d’accessibilité Android et iOS.

### Profil utilisateur dans les tests de tâches asynchrones

Les journaux montrent des erreurs HTTP 500 pendant les essais des campagnes. Le fournisseur de test dans `zwanga-backend/src/background-jobs/jobs.e2e.spec.ts` omet `getProfileSummary` alors que `users.controller.ts` l’appelle. La méthode existe dans le vrai `users.service.ts`. Compléter le double de test et faire échouer le contrôle sur toute réponse 5xx inattendue. Le succès du scénario de campagne ne valide donc pas le chargement du profil dans ce montage.

### Vérification TypeScript du backend

La configuration de livraison `tsconfig.build.json` passe avec `--noEmit --incremental false`. Le contrôle élargi échoue avec 69 diagnostics dans 23 fichiers, dont 32 dans les spécifications sous `src`, 32 sous `test` et 5 sous `tmp`. Plusieurs objets de test ne suivent plus les types courants. Des entrées React sont également analysées sans la configuration JSX ni les alias de l’admin. Prévoir une configuration pour les scénarios navigateur et corriger les données de test incomplètes. Jest a exécuté les tests en transpilation isolée, ce qui ne vérifie pas ces types.

### Échecs de la passe PostgreSQL

Les résultats initiaux sont conservés. Les expériences ci-dessous changent uniquement les données ou les prérequis des tests en mémoire. Aucune correction du backend n’est incluse dans cette recette.

| Test du backend | Observation initiale | Contre-épreuve locale et action recommandée |
| --- | --- | --- |
| `src/tracking/performance-workflows.postgres.spec.ts` | Quatre échecs. Les tests conducteur et passager simulent environ 1,1 km en 1 ms ou 2,2 km en environ une seconde. Le filtre SQL refuse ces coordonnées avant l’écriture en file. | Les quatre contrôles passent avec environ 22 m de déplacement. Conserver les contrôles de plausibilité et tester séparément le rejet des sauts, l’ordre des observations et le retour arrière lors d’une panne de file. |
| `src/bookings/booking-financial-consistency-postgres.spec.ts` | Un échec. La base créée par synchronisation TypeORM manque de la table `payment_settlement_jobs`. Une fois les tables créées, la deuxième tentative fictive viole la clé étrangère car son identifiant est généré sans transaction enregistrée. | La contre-épreuve utilise les instructions de migration des files et de la revue des paiements, avec une deuxième transaction synthétique persistée. La réservation reste liée au premier paiement et le second est signalé pour revue. Aligner la préparation de la base sur celle de la suite de reprise des paiements. |
| `src/admin/admin-user-referrals-postgres.spec.ts` | Un échec. Le test crée un filleul pour chacun des six rôles puis attend cinq résultats. | Le test passe avec une attente fondée sur le nombre de profils créés. Le filtre conducteur, la pagination et la confidentialité restent contrôlés. |
| `src/database/registration-phone-postgres.spec.ts` | Une attente de message ne correspond plus à la réponse générique du serveur pour un compte suspendu. | La connexion reste refusée. Les 69 contrôles de la suite passent si l’on attend le message générique. Conserver les vérifications d’absence de session et d’envoi. |
| `src/database/financial-recovery-postgres.spec.ts` | Deux cas attendent une validation automatique après un échec ou une annulation lors d’un retour tardif de succès. | Le serveur conserve le statut précédent et impose une revue manuelle. Ces deux vérifications passent quand le test contrôle aussi le motif `FLEXPAY_LATE_SUCCESS`. |
| `src/driver-settlements/paid-cash-subsidy-postgres.spec.ts` | Cinq cas tentent un règlement en jetons sans la confirmation désormais requise du passager. | Les contrôles passent quand la simulation fournit le passager payeur. Garder séparément le cas de refus sans confirmation. Ne pas affaiblir cette protection pour faire passer les tests. |

Le nettoyage d’une base temporaire après la suite de recouvrement a aussi rencontré une erreur Windows `EPERM`. Les 42 tests de cette suite passent lors d’une seconde exécution sans modification. Le dossier temporaire arrêté a été nettoyé.

## Essai Android et limites natives

Le seul APK disponible au départ contenait Hermes pour `armeabi-v7a`. La compilation Gradle 8.14.3 hors ligne de `:app:assembleDebug` pour `x86_64` a réussi. L’APK temporaire a été gardé séparément et l’ancien APK restauré avec vérification de son empreinte. Le bundle de développement Android est servi par Metro sur la boucle locale et reçu en HTTP 200. L’AVD de test vierge utilise Android 16 et un modèle Pixel 5. Aucun compte du poste ni profil d’émulateur existant n’a servi à ces essais.

- **Crash constaté sur la version de développement.** Pendant le chargement initial, un changement de résolution et de densité demandé par ADB a provoqué la recréation de `MainActivity`. Le processus s’est arrêté sur `IllegalArgumentException: App react context shouldn't be created before.` dans `DevLauncherAppLoader.kt:49`, via `ActivityThread.handleRelaunchActivity`. La trace implique le lanceur Expo de développement. Vérifier à nouveau le chargement avec changement de configuration, puis sur une version signée avant d’attribuer ce défaut à la production.
- **Deuxième lancement à dimensions fixes.** Les trois pages d’introduction ont été parcourues avec « Suivant » puis « Commencer ». L’écran de bienvenue ouvre « Se connecter ». Un appui sur « Continuer » sans numéro reste sur le formulaire. Les bascules entre connexion et inscription fonctionnent. Le retour après passage à l’arrière-plan conserve le processus et le formulaire de connexion. Aucune soumission d’identifiants ni de code depuis l’émulateur.
- La machine exécutait des essais SQL en parallèle. Au premier démarrage de l’AVD, Android a signalé des services système sans réponse. Le journal consulté ne signale aucun ANR attribué à `com.zwanga`. Cette session ne permet pas de caractériser les performances de démarrage, la chauffe ou la consommation de batterie.
- L’émulateur, Metro et le serveur ADB lancés pour la recette ont été arrêtés. Les services déjà présents ont été laissés en place.

Aucun test sur iPhone, iPad ou Android physique. Il reste à jouer une course authentifiée entre deux appareils, avec changements de réseau, GPS, appels, retour d’arrière-plan, notifications et récupération après fermeture du processus. Les archives signées, le lancement iOS, les permissions et la carte native ne sont pas validés ici.

## Contrats API et contrôles complémentaires

Sur 844 routes serveur relevées, les 300 appels internes analysables du mobile et les 282 de l’admin trouvent une méthode et un chemin compatibles. Trois appels mobiles externes sont hors comparaison. Les 6 expressions dynamiques du mobile et les 11 de l’admin ont fait l’objet d’une sonde locale complémentaire. Les 39 variantes construites avec les fonctions de requête trouvent une route, notamment pour les arrêts, les offres partagées, les opérations mobiles et les actions de dossier. Cette comparaison porte sur méthode et chemin. Elle ne couvre pas toutes les valeurs possibles des URL libres, les permissions ni les corps de réponse.

- Mobile. `node scripts/check-release.cjs` réussit, avec TypeScript, ESLint, les contrôles réseau et 5 036 tests réussis sur 5 037. Une vérification Ruby est ignorée faute d’interpréteur. L’export Expo de production a généré les deux fichiers Hermes. Leur en-tête et leur taille déclarée sont cohérents, avec 90 chemins de ressources distincts présents et non vides par plateforme. Android pèse 13 179 638 octets et iOS 13 149 362 octets pour le seul fichier de bytecode.
- Admin. Les 479 tests passent ainsi que TypeScript sans émission. Les composants navigateur testés ont été compilés séparément, hors application Next complète.
- Backend. La première passe Jest donne 6 127 réussites et 2 090 tests non exécutés sans services dédiés. Les passes avec PostgreSQL et Redis du bilan reprennent ces scénarios et recoupent les suites navigateur. Les tests d’architecture, d’outillage et de préparation des parcours donnent 288 succès et un contrôle de fins de ligne ignoré sous Windows. Le contrôle ignoré sous Windows passe lors de la reprise des six tests de syntaxe shell sous WSL. Six contrôles supplémentaires du navigateur et de l’état des workers passent.

## Reproduction et changements limités aux contrôles

- Nouveau script [probe-document-roundtrip.cjs](../scripts/audits/probe-document-roundtrip.cjs). Depuis la racine mobile, exécuter `node scripts/audits/probe-document-roundtrip.cjs "C:/Program Files/PostgreSQL/18/bin"` en adaptant le chemin local. Il nécessite les trois dépôts voisins avec leurs dépendances. Il crée une base temporaire, un serveur HTTP de test et des jetons à durée limitée. Il exerce les définitions de requêtes des clients, les contrôleurs et la logique métier. Le transport authentifié de test remplace les sessions des applications. Le stockage des pièces et le passage du temps au rendez-vous sont simulés. La vérification forcée des détails est distincte de la sonde de réouverture du cache admin.
- [preview-active-navigation.cjs](../scripts/preview-active-navigation.cjs) isole les nouvelles dépendances natives et les accès réseau qui empêchaient le rendu statique hors Expo. Les demandes d’arrêt, le changement de destination, les encaissements et le partage ne sont pas pilotés dans cet aperçu. [check-active-navigation-preview.cjs](../scripts/check-active-navigation-preview.cjs) mesure l’écart avec les commandes et exécute les 24 cas avant de signaler les échecs. Les critères de contrôle sont conservés. Lancer `node scripts/check-active-navigation-preview.cjs "C:/Program Files/Google/Chrome/Application/chrome.exe"` avec le chemin du navigateur installé. Le rapport et les captures sont générés sous `.expo/active-navigation-preview`.
- Aucun changement du fonctionnement mobile, des règles métier du serveur, des contrôles financiers ni des écrans admin. Les essais complémentaires sur les jeux de données sont séparés des résultats du code existant.
