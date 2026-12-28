# Correctifs après la recette mobile et backend du 28 décembre 2026

Cette passe complète la [recette initiale](recette-mobile-backend-2026-12-28.md). Elle concerne la recherche des trajets, la disponibilité du serveur et la préparation des paquets mobiles. Elle n’a déclenché aucun déploiement, appel à un prestataire, envoi réel ou paiement. Les données utilisées sont synthétiques.

## Recherche géographique

Sur une zone dense, l’ancienne sous-requête pouvait relire toute la table des véhicules pour chaque trajet candidat. Dans le backend, `src/trips/discovery-eligibility.ts` utilise désormais `EXISTS` pour la branche avec véhicule. PostgreSQL peut préparer une fois l’ensemble des petits parcs et utiliser la clé primaire pour un grand parc. La vérification du compte conducteur reste indépendante. Un trajet sans identifiant de véhicule reste admissible selon les autres critères. Un véhicule introuvable ou inactif reste exclu.

Le test `src/trips/trip-search-postgres.spec.ts` crée 5 000 trajets et 200 véhicules, dont 10 inactifs. Il compare les identifiants ordonnés de la page avec ceux de l’ancienne requête et détecte une lecture séquentielle répétée des véhicules. Il n’impose ni durée dépendante du poste ni choix d’index particulier.

Sur une base jetable, `EXPLAIN ANALYZE` a montré une seule lecture séquentielle des véhicules au lieu de 5 000. Le temps d’exécution de la page est passé de 150,9 à 37,0 ms. Sur le cas à 6 000 véhicules, l’accès par index est conservé et les deux durées sont proches, 46,4 et 47,4 ms. Aucune nouvelle infrastructure, modification d’index ou augmentation du pool SQL.

### Comparaison HTTP locale

Deux exécutions de `test/load/run.cjs` hors compilation Android, avec les mêmes volumes que la recette initiale et cinq secondes par phase. Le p95 est le délai dans lequel 95 % des requêtes de la phase ont reçu leur réponse.

| Phase | p95 avant | p95 après | Requêtes/s avant | Requêtes/s après |
| --- | ---: | ---: | ---: | ---: |
| Recherche géographique, 10 simultanées | 717 ms | 326 ms | 22 | 51 |
| Liste des trajets, 10 simultanées | 31 ms | 30 ms | 535 | 494 |
| Mixte, 1 requête à la fois | 110 ms | 149 ms | 33 | 22 |
| Mixte, 10 simultanées | 553 ms | 244 ms | 80 | 113 |
| Mixte, 30 simultanées | 806 ms | 502 ms | 77 | 109 |
| Mixte, 60 simultanées | 1 403 ms | 607 ms | 73 | 146 |
| Profil, 10 simultanées | 35 ms | 39 ms | 383 | 342 |
| Notifications, 10 simultanées | 34 ms | 44 ms | 364 | 355 |

Les dix phases après modification totalisent 9 138 réponses HTTP 200 conformes, zéro réponse invalide et zéro tentative de connexion externe. Arrêt des services et nettoyage confirmés. Les trois relectures en cache ont chacune vérifié la visibilité. Le test de limitation a obtenu 30 succès puis 5 refus. Un seul des 10 renouvellements simultanés a réussi.

À 60 requêtes mixtes simultanées, le pic d’attente du pool SQL est passé de 92 à 69. Il reste de la contention. La recherche géographique et les appels mixtes concurrents progressent. Les mesures du profil, des notifications et du scénario séquentiel ont varié dans l’autre sens. Ces essais courts sur un seul poste ne suffisent pas à attribuer ces écarts au changement SQL ou à prédire la capacité en production.

## Disponibilité du backend

Quand la recherche de conducteurs est activée, `src/health/health.controller.ts` vérifie dans la requête de disponibilité existante la présence et le type de base des colonnes de position et de date de l’approche. Une migration absente ou partielle rend `/health` indisponible avec un statut 503. Le contrôle de vie `/health/live` reste indépendant du stockage. Aucun démarrage ne lance de migration automatique.

`src/health/health.controller.spec.ts` vérifie les deux configurations. `src/trip-requests/dispatch/approach-dispatch.spec.ts` teste l’absence d’une colonne, la remise en état et le retour arrière sur PostgreSQL jetable. Avant la mise en service, vérifier `DriverApproachDispatch1780000153000` sur la base cible et le routage vers les instances prêtes.

## Préparation iOS

Le fichier `ios/Podfile.lock` présent sur ce poste est ancien. Il manque notamment Crashlytics, Didit, ZwangaEnergy et plusieurs modules Expo. Les versions d’Expo, de ses modules et des deux modules Google Sign-In divergent aussi des paquets installés. Ce fichier n’a pas été réécrit à la main.

- `scripts/validate-ios-crashlytics.cjs` conserve les gardes de symboles, de cartes, de géolocalisation et de vérification d’identité. Après installation, il compare les versions résolues aux paquets installés et le verrou au manifeste des Pods. La messagerie FCM reste conditionnelle. Les tests sont dans `tests/iosCrashlytics.test.js`.
- Sur macOS, `npm run prepare:ios-native` exécute désormais une seconde installation en [mode verrouillé CocoaPods](https://guides.cocoapods.org/terminal/commands.html#pod_install) après les contrôles. Toute modification requise du verrou interrompt la préparation. Fichiers concernés, `scripts/prepare-ios-native.cjs` et `tests/prepareIosNative.test.js`.
- `eas.json` sépare les caches iOS de développement et de production avec de nouvelles clés. [EAS restaure le cache avant l’installation des Pods](https://docs.expo.dev/build-reference/ios-builds/). Le contrôle après installation prépare uniquement la copie vérifiée `dist/ios-native/Podfile.lock`. [Les artefacts EAS peuvent aussi être recueillis après échec](https://docs.expo.dev/eas/json#buildartifactpaths). La présence d’une copie ne prouve donc pas la réussite de l’archive.

Les quatre profils passent le schéma EAS local. Les 29 tests ciblés de la chaîne iOS passent sous Node, avec des installations simulées. Le contrôle du verrou réel échoue encore, comme attendu sur cette copie Windows sans Pods installés. Il reste à régénérer puis versionner le verrou sur macOS, ou à récupérer la copie d’un build EAS réussi de la même révision et à la contrôler sur macOS. Vérifier aussi l’archive signée, les symboles et TestFlight.

## Compilation Android locale

Les chemins Windows transmis à CMake faisaient échouer la compilation de Hermes. `scripts/patch-react-native-hermes-tarball.cjs` normalise les trois arguments JSI et Hermes sous Windows lors de l’installation des dépendances. Il accepte une installation déjà corrigée pour le nom d’archive et s’arrête si la structure amont change. Les trois tests de `tests/hermesTarballPatch.test.js` passent.

`npm run check:android:windows` charge les outils Visual C++ x64 dans un processus enfant et utilise la distribution Gradle déclarée par le projet, déjà installée en cache. Le lanceur standard avait tenté de télécharger Gradle malgré le mode hors ligne. Les tâches de publication et de téléversement sont désactivées dans ce contrôle local. `app.config.js` respecte la désactivation explicite du chargement des fichiers locaux. L’ordre habituel de chargement est conservé dans les autres cas. Scripts concernés, `scripts/audits/check-android-windows.cmd` et `scripts/audits/android-cached-plugin.init.gradle`. Le paquet utilise une adresse fictive et une signature locale. Il ne doit pas être publié.

La compilation incrémentale `:app:bundleRelease` a réussi en 11 min 57 s, avec 80 tâches exécutées et 1 304 à jour. Les deux AAB locaux, celui de la recette avec contournement temporaire et celui obtenu avec la commande pérenne, sont identiques après comparaison SHA-256. `bundletool` 1.18.1 valide la structure et retourne `PAGE_ALIGNMENT_16K`. La génération de l’APK universel a nécessité de préciser le chemin de `aapt2` du SDK Android 36.0.0. Les contrôles ELF de l’AAB et de l’APK passent pour arm64-v8a, armeabi-v7a, x86 et x86_64. `zipalign -c -P 16 4` passe sur l’APK universel non signé et `jarsigner` confirme l’intégrité de l’AAB de test. Ces résultats ne couvrent ni une construction à froid ni le lancement sur un appareil à pages de 16 Ko.

## Vérifications et limites

La compilation TypeScript de production du serveur et 85 tests de six suites backend passent. Les 40 parcours mobile vers backend ont été rejoués avec succès sur des bases jetables, dont 17 pour les trajets et réservations, 8 pour le financement, 9 pour le commerce et 6 pour l’authentification.

Le contrôle complémentaire `scripts/audits/probe-document-roundtrip.cjs` a réussi ses six groupes de vérifications. Ils couvrent le dépôt de pièces synthétiques, la réutilisation du KYC, la répétition d’un envoi, les droits d’accès, les modifications concurrentes, l’annulation et la création d’une nouvelle demande. L’ancien parcours avec contrat et rendez-vous passe également jusqu’au règlement simulé. Les pièces et les services externes restent simulés.

Les six tests de routes dynamiques passent. Les 1 210 fichiers JavaScript utilisés par le test temps réel concordent avec la compilation du serveur corrigé. Sur deux instances Nest et Redis, le profil `smoke` a enregistré deux embarquements et deux déposes. Les clients simulés ont reçu les 43 événements de position dans chaque sens, avec une borne supérieure du p95 de 100 ms dans chaque sens. Les huit invitations ont été acquittées, sans doublon par conducteur. Les deux serveurs ont terminé sans erreur SQL ni erreur de traitement en arrière-plan. Le nettoyage de la base jetable est confirmé.

Le premier contrôle de régression a détecté dans `tests/androidBuildPerformance.test.js` une assertion qui attendait encore l’ancien profil iOS. Elle vérifie désormais explicitement le cache iOS et le seul fichier exporté en plus de l’image et de la cible physique. Les contrôles Android de ressources, de cache et de distribution restent inchangés. Les 37 tests ciblés des deux plateformes passent ensemble.

Après correction, `node scripts/check-release.cjs` termine avec succès sur une nouvelle exécution complète. TypeScript, ESLint, les contrôles de compatibilité, de sources natives, de réseau et de taille passent. Sur 5 261 tests, 5 260 passent, aucun n’échoue et le test Ruby de la politique de cible iOS est ignoré faute de Ruby. Les tests ciblés sont inclus dans ce total.

La compatibilité avec le serveur en service reste à contrôler avec la révision exacte de son image. Les trois diagnostics financiers conditionnels de la recette initiale n’ont pas été forcés. Le poste utilise Node 24.11.0, la version épinglée est 24.22.1. Aucun essai physique iOS ou Android. La stabilité et la température en conditions réelles restent à mesurer.
