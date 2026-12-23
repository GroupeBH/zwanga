# Correctifs après la recette croisée du 20 décembre 2026

Cette intervention fait suite à la [recette initiale](recette-bout-en-bout-2026-12-20.md). Le rapport initial conserve les résultats obtenus avant correction. Le présent bilan couvre les modifications locales du mobile et les outils de test du dépôt voisin `zwanga-backend`. Aucune règle de paiement, aucun filtre GPS ni aucune route de production n’ont été modifiés. Aucun déploiement, envoi réel, débit réel ou changement de la base habituelle.

## Navigation conducteur

Les quatre commandes pouvaient grandir au-delà des 56 unités réservées sous le panneau. L’écran mesure désormais leur rangée seule, hors menu. Il transmet cette hauteur au panneau courant, aux réservations en attente et au menu. La première mise en page tient compte de l’échelle du texte. La taille minimale reste indépendante de la mesure pour permettre à la barre de rétrécir. Une mesure nulle ou invalide est ignorée. Les commandes, l’assistance, les confirmations et les zones de sécurité sont conservées.

Fichiers concernés dans le mobile

- `app/trip/navigate/[id].tsx`
- `features/driver-navigation/DriverNavigationControls.tsx`, `DriverNavigationTopPanel.tsx`, `driverNavigationLayout.ts` et `driverPendingBookingLayout.ts`
- `tests/driverNavigationCompact.test.js` et `tests/navigationHeaders.test.js`

La vérification Chrome par `scripts/check-active-navigation-preview.cjs` passe sur les 24 combinaisons de six états, deux largeurs et deux échelles de texte. Pour les douze cas en texte doublé, le chevauchement de 11 pixels CSS devient un dégagement de 6 pixels CSS. L’aperçu normal conserve 5 pixels CSS. Le rendu statique vérifie l’estimation initiale. Les tests JavaScript exercent séparément la mesure et sa propagation. Les dimensions natives de la navigation en course restent à vérifier sur appareils.

## Démarrage Android en développement

La reprise de `MainActivity` pendant l’initialisation de Dev Launcher avait provoqué une seconde création du contexte React. Les variantes `debug` et `debugOptimized` gèrent désormais les changements de densité et de plus petite largeur sans recréer l’activité pour ces deux motifs. Les options du manifeste principal sont conservées. Le manifeste de production reste inchangé.

- `android/app/src/debug/AndroidManifest.xml` et `android/app/src/debugOptimized/AndroidManifest.xml`
- `plugins/withAndroidDevLauncherResize.js` enregistré dans `app.plugin.js` pour les régénérations Expo
- `tests/androidDevLauncherResize.test.js` pour la cohérence avec les fichiers natifs, la réapplication du plugin et la préservation du manifeste principal

La compilation Gradle hors ligne de `:app:assembleDebug` pour x86_64 a réussi. Vérification du manifeste fusionné et installation sur un AVD temporaire Android 16. La résolution et la densité ont changé pendant le chargement, puis retrouvé leurs valeurs initiales. Même processus avant et après, écran d’introduction disponible, aucun crash ni ANR de Zwanga relevé sur cet essai. Android a signalé un blocage de son interface système sur le poste chargé. Le test ne mesure ni la fluidité ni la consommation. L’émulateur, Metro et ADB dédiés ont été arrêtés, le répertoire de l’AVD temporaire supprimé et l’ancien APK du poste restauré avec vérification d’empreinte. L’installation du correctif natif sur un autre appareil nécessite de reconstruire le client de développement.

## Tests du backend et de l’admin

Les chemins suivants sont relatifs à `zwanga-backend`. Les 14 échecs initiaux ont été rejoués sur des bases PostgreSQL temporaires. Les six suites corrigées totalisent 162 succès, dont un nouveau test de refus du débit sans accord du passager.

| Fichier sous `src/` | Correction et protection conservée |
| --- | --- |
| `tracking/performance-workflows.postgres.spec.ts` | Les observations valides avancent d’environ 22 mètres. Un saut de plus d’un kilomètre en une milliseconde doit être refusé sans modifier l’activité. Le retour arrière en cas de panne de file est exercé avec une position recevable. |
| `bookings/booking-financial-consistency-postgres.spec.ts` | Les migrations de rapprochement, de reprise et de revue sont appliquées au schéma vide de test. Les deux transactions historiques existent en base. La réservation conserve la première et la seconde part en revue. |
| `database/financial-recovery-postgres.spec.ts` | Un succès tardif après échec ou annulation conserve le statut en base et impose la revue manuelle. |
| `driver-settlements/paid-cash-subsidy-postgres.spec.ts` | Les paiements autorisés identifient le passager payeur. Le test négatif vérifie le refus sans confirmation et l’absence d’écriture de débit. |
| `admin/admin-user-referrals-postgres.spec.ts` | Le total attendu suit les profils effectivement créés pour les différents rôles. Les assertions de filtrage et de confidentialité restent actives. |
| `database/registration-phone-postgres.spec.ts` | Le test attend le refus générique de connexion d’un compte suspendu et vérifie l’absence de session et d’envoi. |

L’erreur 500 des campagnes venait du double de service incomplet dans `src/background-jobs/jobs.e2e.spec.ts`. Il fournit le profil synthétique depuis la base de test avec des champs limités. `test/jobs-e2e/browser.cjs` collecte les codes HTTP 5xx. Le scénario des campagnes vérifie que cette liste est vide. Les composants de production de l’admin restent inchangés.

### Contrôles TypeScript

Les 69 diagnostics initiaux concernaient des données de test, des entrées React et des fichiers de travail temporaires. La configuration `tsconfig.json` laisse les fichiers temporaires hors compilation. Les trois entrées React passent dans `tsconfig.browser-tests.json`, qui reprend les dépendances, le JSX, les alias et les types CSS de l’admin voisin. Exécuter les deux contrôles depuis le dépôt serveur avec les dépendances des deux dépôts installées.

```sh
node node_modules/typescript/bin/tsc --noEmit --incremental false
node node_modules/typescript/bin/tsc --noEmit -p tsconfig.browser-tests.json
```

Les deux contrôles réussissent. Les tests utilisent des entités et énumérations conformes, des signatures de doublures explicites, le gestionnaire de file des imports et un client Redis dédié. Fichiers de tests concernés en complément des suites précédentes

- `src/background-jobs/jobs.redis.spec.ts`, `src/users/profile-name/profile-name-review.postgres.spec.ts`, `src/users/legacy-kyc.spec.ts`
- `src/bookings/arrival-terminology.spec.ts`, `src/bookings/booking-subsidy.policy.spec.ts`, `src/bookings/commands/create-booking.service.spec.ts`, `src/bookings/destination-changes/destination-recovery-postgres.spec.ts`, `src/bookings/progression/automatic-ride-progress.service.spec.ts`
- `src/financing/contracts/credit-activation.policy.spec.ts`, `src/notifications/expo-receipt-result.spec.ts`, `src/notifications/expo-receipts.postgres.spec.ts`
- `src/pro-services/document-pricing.spec.ts`, `src/pro-services/document-tariffs-publication.spec.ts`, `src/sms-marketing/sms.policy.spec.ts`, `src/store-management/store-postgres.spec.ts`
- `src/trips/trip-lifecycle.spec.ts`, `src/trips/trip-reprogram.spec.ts`, `test/counter-offer-postgres.ts`

## Portée de la validation

- Les 26 suites backend ciblées donnent 681 tests réussis, aucun échec et aucun test ignoré. Le décompte retient la dernière exécution de chaque fichier, dont les six suites PostgreSQL ci-dessus et les 182 tests de diffusion et de contre-offres. Les 586 suites du rapport initial n’ont pas toutes été relancées.
- Dans ce total, les deux suites des campagnes et des états financiers comptent 35 réussites avec les scénarios Chrome. Le parcours de vérification d’identité sur données simulées passe également. Le navigateur exerce les composants admin ciblés. L’application Next complète et le service d’identité réel restent hors périmètre.
- Les 33 tests HTTP de `scripts/check-integration.cjs` passent avec PostgreSQL et Redis jetables. Ils couvrent 10 cas de réservation, 8 de crédit, 9 de commerce et 6 d’authentification. La sonde `scripts/audits/probe-document-roundtrip.cjs` confirme la signature, la reprise après double envoi, le cloisonnement des comptes, le changement de rendez-vous, le traitement et le remboursement simulé.
- Les 24 tests JavaScript ciblés du mobile et les 24 aperçus statiques Chrome passent. Ces deux contrôles exercent des aspects distincts. Les tests JavaScript ciblés font partie de la suite mobile.
- `node scripts/check-release.cjs` réussit avec TypeScript, ESLint et les contrôles du projet. Sur 5 039 tests, 5 038 passent, aucun n’échoue et un est ignoré. Le test du réglage minimal de version iOS dans `tests/iosDeploymentTarget.test.js` requiert Ruby, absent du poste et de son environnement WSL.
- L’export Expo de production a produit les fichiers Hermes Android de 13 181 499 octets et iOS de 13 150 589 octets. Les en-têtes et les tailles déclarées concordent. Les 90 chemins de ressources distincts référencés par plateforme pointent vers des fichiers non vides.

Les résultats ci-dessus sont locaux. La validation native iOS, les appareils physiques Android, une course authentifiée entre deux téléphones, les archives signées et les mesures de chauffe restent à réaliser.
