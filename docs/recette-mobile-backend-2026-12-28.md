# Recette mobile et backend du 28 décembre 2026

**Décision de livraison** — La publication en production reste bloquée. Les parcours fonctionnels locaux passent. Il reste à valider les binaires natifs et la compatibilité de la mise à niveau avec le serveur en service.

## Version et méthode

Zwanga mobile 1.0.21, base Git `0939be5` et backend, base `71fc9bc`. Les deux répertoires incluent des modifications locales non commitées. Ces références seules ne permettent pas de reconstruire le contenu testé. Il faudra figer les deux révisions et rejouer les contrôles sur les candidats à livrer. Le poste Windows utilise Node 24.11.0, le dépôt demande 24.22.1.

Les tests ont utilisé des identités synthétiques, des bases PostgreSQL 18/PostGIS jetables et des instances Redis locales. Les appels mobiles TypeScript ont traversé HTTP, les contrôleurs Nest et le stockage quand le scénario le prévoit. Les tests de parcours utilisent des modules Nest assemblés pour chaque domaine. Le test de charge HTTP démarre le module applicatif complet avec les tâches planifiées désactivées. Aucun paiement, SMS, push, déploiement ni changement de données réelles. Aucun téléphone ou émulateur piloté.

## Résultats fonctionnels

| Contrôle | Résultat | Portée |
| --- | --- | --- |
| Contrôle mobile `scripts/check-release.cjs` | 5 256 réussis, 0 échec, 1 ignoré sur 5 257 | TypeScript, ESLint, contrôles des sources natives, tests JavaScript. Ruby absent pour le cas ignoré. |
| Parcours mobile et backend | 40/40 | 17 trajets et réservations, 8 financements, 9 commerce et 6 authentification. |
| Temps réel avec deux serveurs Nest et Redis | 2 embarquements et 2 déposes | 86 événements de position reçus, 8 invitations acquittées sur 8 par les clients simulés. |
| Documents | 6 groupes de vérifications réussis en supplément | Nouveau parcours avec rappel et ancien parcours contractuel. |
| Routes | 315/315 appels internes analysables concordants, 899 routes serveur recensées | Trois appels cartographiques externes exclus. Six tests supplémentaires vérifient dix variantes d’URL générées à l’exécution. Ce contrôle compare méthodes et chemins. |
| Compilation TypeScript serveur | Réussie | Sortie temporaire avec `tsconfig.build.json`. |
| Tests serveur Jest | 8 338 réussis, 3 conditionnels non exécutés sur 8 341 | 597 fichiers distincts, résultats consolidés après relances ciblées. |
| Contrôles complémentaires du backend | 195/195 | Architecture, scénarios de charge, règles CI et prérequis de livraison. |
| Exports Metro de production | Android et iOS réussis | Hermes, 3 732 et 3 735 modules respectivement, environ 13,5 Mo par bundle, configuration publique synthétique. |
| Compilation Android `:app:bundleRelease` | Réussie en local, AAB de 142 544 317 octets | Version 1.0.21, code local 137, cible API 36. Signature de développement, configuration de test, aucune soumission. |

Les chiffres par groupe ne doivent pas être additionnés. Les relances sur PostgreSQL et Redis, les deux suites avec navigateur local sans interface et le test de répartition ont couvert les cas d’abord désactivés par leur environnement. Les trois scénarios restants de `driver-finance-postgres.spec.ts` documentent des incompatibilités possibles entre deux versions. Ils demandent la révision Git identifiée depuis l’image réellement en service. Cette référence était indisponible. Une comparaison avec une révision choisie arbitrairement ne validerait pas le déploiement progressif.

### Parcours couverts

- **Trajets.** Réservation d’un trajet publié, invité sans compte, acceptation, contre-proposition, consentement, refus, mouvements GPS simulés, embarquement et dépose groupés, arrêt anticipé, reprise après refus de destination, dette conservée et remise en vente de la place. Les tests vérifient les accès, les conflits de capacité, les répétitions après perte de réponse et les événements persistés en attente d’envoi.
- **Authentification.** Inscription, validation des codes de test, compatibilité avec les anciens clients, changement de code secret, révocation et refus de réutilisation.
- **Documents.** Catalogue et dossier courant, pièce JPEG synthétique sans KYC, réutilisation du KYC approuvé, double soumission, accès par un tiers, modification périmée, annulation, historique et nouvelle demande. Le stockage externe, la preuve KYC et la lecture d’une URI native sont simulés. Le parcours antérieur conserve devis, pièces, échéancier, rendez-vous, replanification, ratification et solde simulé.
- **Commerce et financement.** Prix du catalogue, autorisations, montants, échéanciers, remise, ancien devis refusé, relecture du solde et absence de double débit après une réponse perdue. Les écritures sont limitées aux bases de test.

## Ajustements de la recette

Aucun changement de logique métier, de migration ou de paramétrage de production.

- Mobile, `scripts/audits/run-isolated-e2e.cjs` active la base temporaire du contrôle KYC. `tests/integration/commerceBackendE2E.test.cjs` résout le module réel du catalogue web et contrôle son adresse locale avant la lecture. La première exécution avec l’ancien alias avait échoué. Les 40 scénarios ont été rejoués ensemble.
- `scripts/audits/probe-document-roundtrip.cjs` et `tests/integration/documentCallbackLocal.cjs` branchent le contrôleur du parcours avec rappel sur les requêtes mobiles. `scripts/audits/audit-api-contracts.cjs` expose les routes au nouveau test `tests/integration/mobileRoutes.test.cjs`.
- Backend, `src/database/resilience-postgres.spec.ts` complète le schéma réduit des trajets et réservations avec les colonnes réellement utilisées. Les cinq échecs ont été revérifiés dans une suite à 26/26. `src/app-updates/installation-update-delivery.spec.ts` vérifie aussi le motif d’invalidation des jetons FCM et Expo avec un format de test correct. Les deux échecs ont été revérifiés dans une suite à 5/5.
- Backend, `test/load/run.cjs` attendait zéro lecture SQL sur une liste en cache. Le serveur relit les identifiants encore visibles pour exclure les comptes et véhicules désactivés, les trajets privés, expirés ou sans place en cours. La nouvelle assertion exige une unique vérification de visibilité par lecture, sans relancer la recherche complète.
- Backend, `test/load/journeys/fixtures.cjs` omettait `DriverApproachDispatch1780000153000`, pourtant enregistrée dans le registre de migrations du serveur. Chaque réplique du premier essai a signalé l’absence de `approachCheckedPosition`. L’ajout de la migration au seul schéma jetable a rétabli le scénario avec les mêmes seuils. Vérifier cette migration sur la base cible avant mise à jour.

## Suivi en temps réel

Le profil `smoke` a simulé deux courses actives pendant 75 secondes avec deux répliques et des clients Socket.IO. Les deux réservations comptent un embarquement et une dépose en base. Les 43 événements par sens ont été reçus sans échec. Les bornes supérieures du 95e percentile de transmission sont de 100 et 200 ms selon le sens. Les deux demandes supplémentaires ont produit huit invitations, huit accusés de réception et aucun doublon par conducteur. Elles sont restées en attente, le scénario vérifiant la diffusion. Aucun paiement n’a été lancé. Les deux répliques terminent avec zéro erreur SQL, zéro erreur des tâches de fond et zéro tentative de connexion externe. Le nettoyage de la base éphémère est confirmé.

## Mesures de charge locales

`test/load/run.cjs` a utilisé la compilation du serveur testée, 1 000 comptes synthétiques, 10 000 trajets, 20 000 réservations et 50 000 notifications. Les dix phases ont produit **4 451 réponses HTTP 200 conformes pendant la compilation Android, puis 8 450 sur un second essai après compilation**, sans tentative de connexion externe. Les contrôles préalables, comptés à part, ont confirmé les trois relectures en cache, la limite de 30 appels suivis de 5 refus HTTP 429 et la rotation de session. Un seul des dix renouvellements simultanés du même jeton a réussi. L’ancien accès a reçu 401 et le nouveau 200. L’arrêt du serveur et le nettoyage des services de test ont été confirmés.

| Phase de charge | Débit par seconde après compilation | 95e percentile après compilation | 95e percentile pendant la compilation |
| --- | ---: | ---: | ---: |
| Mixte, 10 appels simultanés | 80 | 553 ms | 719 ms |
| Mixte, 30 appels simultanés | 77 | 806 ms | 932 ms |
| Mixte, 60 appels simultanés | 73 | 1 403 ms | 1 617 ms |
| Liste des trajets, 10 appels simultanés | 535 | 31 ms | 65 ms |
| Recherche géographique, 10 appels simultanés | 22 | 717 ms | 1 054 ms |
| Profil, 10 appels simultanés | 383 | 35 ms | 90 ms |
| Notifications, 10 appels simultanés | 364 | 34 ms | 73 ms |

Ces phases durent cinq secondes chacune, sur la boucle locale. La recherche géographique est le cas isolé le plus lent dans les deux essais. À 60 appels mixtes, le pool de 10 connexions a enregistré un pic de 77 attentes pendant la compilation et 92 après. Le débit plafonne alors que le temps de réponse augmente. Avant de dimensionner le serveur, refaire la mesure sur une machine dédiée avec des données représentatives et examiner le plan PostGIS et la concurrence SQL. Le test exclut le trafic Socket.IO, les tâches planifiées, les déclencheurs financiers, la latence du réseau mobile et l’endurance.

Le test de répartition a créé une invitation durable pour chacune des 60 demandes précréées avec 120 conducteurs synthétiques, trois instances du service dans un processus Node et un pool SQL. Avec huit traitements concurrents, le 95e percentile par traitement est de 568 ms et le lot termine en 1,31 s. En série, ces valeurs sont de 80 ms et 4,10 s. Ces durées couvrent l’enregistrement en base et la mise en attente des notifications. Les délais réseau, GPS, push et d’affichage sur téléphone restent inconnus. La compilation Android a pu influencer les mesures locales.

## Validation du paquet Android

La compilation Gradle hors ligne a utilisé les sources React Native corrigées, le cache local et un seul worker Gradle. Les premiers essais ont échoué sous Windows car `nmake` était absent du terminal puis CMake interprétait les antislashs du chemin JSI comme des séquences d’échappement. Pour cette exécution, l’environnement Visual C++ x64 a été chargé et les chemins ont été normalisés par un script Gradle temporaire, pour Hermes hôte et Android. Les téléversements étaient désactivés. Ces adaptations ne modifient pas les sources du projet ni la chaîne EAS.

- `scripts/validate-android-native.cjs` a validé les bibliothèques ELF de l’AAB et de l’APK universel pour arm64-v8a, armeabi-v7a, x86 et x86_64. `bundletool` 1.18.1 valide la structure de l’AAB et indique `PAGE_ALIGNMENT_16K`. L’APK universel passe `zipalign -c -P 16 4`.
- `jarsigner` valide l’intégrité de l’AAB avec l’avertissement attendu pour le certificat local. L’APK universel a été généré sans signature pour inspection. Ces deux artefacts temporaires sont impropres à la publication. Les numéros attribués par EAS restent à vérifier.
- La première compilation D8 a signalé des avertissements sur les tables de pile de Google Play Services Auth 21.5.0. Ils n’ont pas empêché la construction du paquet. Vérifier la connexion Google sur une version signée, ainsi que le démarrage sur un appareil en mode pages de 16 Ko.

## Contrôles avant publication

1. **iOS.** Le contrôle de configuration passe. `node scripts/validate-ios-crashlytics.cjs` échoue sur les dépendances CocoaPods locales. Crashlytics, Didit 4.9.1, ZwangaEnergy, plusieurs modules Expo, ChottuLink et RNSVG sont absents ou non résolus dans le fichier de verrouillage. Sur macOS, lancer `npm run prepare:ios-native` avec Xcode et CocoaPods, vérifier le verrou généré, les symboles, puis l’archive signée et TestFlight. Ne pas modifier le verrou à la main.
2. **Appareils.** Rejouer la connexion, les changements de rôle sur la carte, le GPS en arrière-plan, les interruptions réseau, les confirmations simultanées, la création d’un dossier avec une vraie photo de test et la reprise après fermeture. Contrôler la mémoire, la température et les rapports de crash. Aucun résultat JavaScript ne garantit l’absence de crash ou d’échauffement.
3. **Serveur.** Vérifier les migrations et le retour arrière sur une copie isolée de la version en service, avec les anciens clients. Contrôler le suivi temps réel sur deux appareils en préproduction. Les services externes, le routage réel des notifications et les signatures des stores restent hors de cette recette.

## Reproduction locale

Depuis le dépôt mobile, avec les dépôts voisins, les dépendances installées, PostgreSQL avec PostGIS et Redis disponibles, remplacer `<bin-postgresql>` par le répertoire absolu des exécutables.

```text
node scripts/check-release.cjs
node --test tests/integration/mobileRoutes.test.cjs
node scripts/audits/run-isolated-e2e.cjs integration "<bin-postgresql>"
node scripts/audits/probe-document-roundtrip.cjs "<bin-postgresql>"
node scripts/audits/run-isolated-e2e.cjs postgres-runtime "<bin-postgresql>"
node scripts/audits/run-isolated-e2e.cjs sequential "<bin-postgresql>"
node scripts/validate-ios-toolchain.cjs --config-only
node scripts/validate-ios-crashlytics.cjs
```

Le mode `postgres-runtime` utilise la transpilation isolée avec ts-jest. La compilation TypeScript de production a été vérifiée séparément. Côté serveur, les tests Jest hors PostgreSQL, les exécuteurs Redis, les scénarios navigateur et la charge bornée complètent ces commandes. Les journaux bruts restent locaux.

Pour les tests réseau, utiliser la compilation fraîche du serveur dans `dist`. Les 1 210 fichiers JavaScript de la compilation temporaire de cette recette ont été comparés à ceux de `dist` avant le test Socket.IO. Depuis `zwanga-backend`, avec des bases locales jetables et Redis disponibles, la première commande utilise cinq secondes par phase sous PowerShell.

```powershell
$env:LOAD_TEST_STAGE_SECONDS = '5'
node test/load/run.cjs
node test/load/journeys/run.cjs smoke --execute-local --profile-tracking
```
