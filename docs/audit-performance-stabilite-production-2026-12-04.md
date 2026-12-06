# Audit de performance et de stabilité mobile du 4 décembre 2026

## Suivi des correctifs du 4 décembre 2026

À la demande de l'utilisateur, les deux correctifs réalisables sur ce poste ont été appliqués après l'audit initial :

- **Push iOS :** `services/pushNotifications.ts` réutilise le jeton APNs reçu dans l'événement. `services/iosPushTokenRefresh.ts` déduplique les événements, sérialise les conversions, conserve seulement la dernière rotation en attente, borne chaque tentative à 30 s et ignore les résultats devenus obsolètes. Les écritures tardives après fermeture sont évitées tant qu'elles n'ont pas déjà été engagées auprès du stockage natif. Le transport Firebase iOS et le comportement Android sont conservés.
- **Validation Windows :** `scripts/check-release.cjs` transmet à Node le motif court `tests/**/*.test.js`, sans expansion par le shell, et affiche les erreurs de lancement, signaux et codes d'échec. `tests/releaseGateWindows.test.js` vérifie l'égalité avec la découverte précédente, l'exécution de tests imbriqués dans un dossier avec espaces et la propagation d'un échec réel. Cette utilisation des motifs est documentée par [Node.js](https://nodejs.org/download/release/v24.0.2/docs/api/test.html#running-tests-from-the-command-line).
- **Régressions ciblées :** 50 tests réussis, aucun échec ni test ignoré, dans `iosPushTokenRefresh`, `pushPermissions`, `pushRegistration`, `releaseGateWindows` et `releaseAuditFixes`. Le nouveau scénario couvre doublons, rotations concurrentes, permissions refusées, réseau défaillant, expiration, désabonnement pendant la conversion ou la lecture du stockage, callback rejeté et transport Firebase.
- **Diagnostic après correction :** `scripts/audits/probe-push-token-echo.cjs` reproduit désormais aussi l'option Expo `devicePushToken`. Une initialisation produit une seule lecture native sur chaque plateforme, sans atteindre la limite artificielle. iOS effectue deux conversions simulées (initialisation et événement), mais la seconde ne relit pas le jeton natif et ne crée plus de boucle.
- **Point natif iOS restant :** `prepare-ios-native.cjs` refuse normalement Windows et le contrôle du lock demeure en échec. Aucun lock CocoaPods n'a été fabriqué ou modifié manuellement. Exécuter `npm run prepare:ios-native` sur macOS puis produire et tester l'archive reste nécessaire.

Le résultat final de la validation globale est consigné dans l'entrée « Correctifs de l'audit de stabilité » du journal technique. Aucun déploiement, paiement, SMS ou push réel n'a été effectué. Les constats et chiffres suivants décrivent l'état **avant ces correctifs** ; ils restent conservés comme preuves de l'audit initial.

## Conclusion initiale

La version locale présente une boucle reproductible dans le renouvellement des jetons push iOS utilisant Expo/APNs. Le contrôle des dépendances natives iOS échoue également, et la commande globale de tests ne peut pas lancer ses tests sous Windows. Ces trois points doivent être traités avant de considérer cette révision comme prête pour une publication.

Aucun crash sur un binaire de production Android ou iOS n'a été reproduit pendant cet audit. Les 293 tests ciblés réussis valident des comportements de code et des protections, pas l'absence de crash, de chauffe ou de consommation excessive sur téléphone.

## Périmètre et méthode

- Dépôt mobile `zwanga` : démarrage, notifications, audio, localisation, navigation cartographique, connexions temps réel, instrumentation et chaîne de validation native.
- Analyse des sources TypeScript, plugins, sources natives Android et dépendances installées pertinentes ; contrôles statiques, tests automatisés ciblés et reproduction bornée avec entrées natives simulées.
- Exécution locale Windows avec Node 24.11.0. Le dépôt demande Node `>=24.22.1 <25` : cette différence doit être éliminée pour la validation de livraison.
- Aucun backend, administrateur, compte réel, paiement, SMS ou push réel sollicité. Pas de modification de configuration d'environnement, de compilation native ou de déploiement.
- Les métriques Crashlytics, Android Vitals, App Store Connect, les traces ANR et les rapports de terminaison mémoire iOS de production n'ont pas été consultés. Aucun taux de crash réel ne peut donc être déduit de cet audit.

Les priorités ci-dessous désignent l'ordre de traitement, pas une preuve de crash déjà survenu : P1 avant publication ; P2 fiabilisation de la validation.

## Anomalies démontrées

### P1 Boucle de renouvellement push sur le chemin iOS Expo

**Fichiers :** `services/pushNotifications.ts:173`, `services/pushNotifications.ts:197`, `services/iosFirebaseMessaging.ts:8`, `hooks/auth/usePushRegistration.ts:122`.

Le listener `subscribeToFcmRefresh` redemande un jeton avec `obtainFcmToken`. Le filtre d'écho existe uniquement pour Android. Sur iOS, lorsque le chemin Firebase n'est pas activé/disponible, cette demande passe par `getExpoPushTokenAsync` sans fournir le jeton APNs reçu dans l'événement.

Dans la dépendance installée, `getExpoPushTokenAsync` appelle alors `getDevicePushTokenAsync` (`node_modules/expo-notifications/build/getExpoPushTokenAsync.js:46`). Le code iOS `PushTokenModule.swift:50` réémet un événement lors de `didRegister`. Cet événement relance le listener : le traitement peut continuer même lorsque le jeton n'a pas changé.

**Reproduction :** `node scripts/audits/probe-push-token-echo.cjs` charge le vrai service TypeScript et simule la réémission native, sans accès réseau. Une seule demande initiale produit :

| Chemin simulé | Lectures du jeton | Échos | Appels du callback |
| --- | ---: | ---: | ---: |
| Android | 1 | 1 | 0 |
| iOS Expo/APNs | 12 | 11 | 11 |

La limite artificielle de 12 arrête le diagnostic ; ce n'est pas une limite présente dans l'application. Les tests existants couvrent l'écho Android, mais pas cet écho sur le chemin iOS.

**Impact :** enregistrements APNs et conversions Expo répétés, donc travail natif/JavaScript et trafic supplémentaires possibles. Le hook d'enregistrement possède des protections contre les doublons serveur ; cela n'interrompt pas la boucle amont de récupération du jeton. Ralentissement et consommation de ressources sont des risques crédibles ; un ANR, un arrêt mémoire ou une chauffe en production ne sont pas démontrés par ce test.

**Condition :** le constat vise le transport Expo/APNs. Il ne prouve pas une boucle sur le transport Firebase iOS activé et opérationnel. La configuration distante du build publié n'a pas été vérifiée.

**Correctif recommandé, non appliqué :** réutiliser le `devicePushToken` fourni par l'événement pour la conversion Expo, dédupliquer également les événements iOS, sérialiser les conversions et ignorer leurs résultats après désabonnement. Conserver les vraies rotations, le changement de compte et les refus d'autorisation. Ajouter les tests écho identique, rotation, concurrence et désabonnement, puis observer une archive iOS sur appareil.

L'avertissement de la [documentation Expo sur PushTokenListener](https://docs.expo.dev/versions/latest/sdk/notifications/#pushtokenlistenertoken) décrit ce risque de boucle. La démonstration ci-dessus repose sur la dépendance locale, pas sur l'hypothèse qu'une documentation plus récente corresponde exactement au SDK installé.

### P1 État natif iOS non validable avec le lock actuel

**Fichiers :** `ios/Podfile.lock`, `scripts/validate-ios-crashlytics.cjs:26`, `scripts/prepare-ios-native.cjs`, `services/diagnostics.ts:10`.

`node scripts/validate-ios-crashlytics.cjs` retourne **1** : les entrées résolues `RNFBCrashlytics`, `FirebaseCrashlytics`, `SdkReactNative` et `DiditSDK/AutoDetection` attendues ne sont pas présentes dans le lock inspecté. Le SDK Didit installé attend la version native 4.9.1. Le lock est versionné dans le dépôt.

**Impact :** cette copie du projet natif ne démontre pas la cohérence du KYC et de la collecte de crashs avec les dépendances JavaScript actuelles. La préparation/compilation iOS peut être bloquée ; une intégration native incomplète peut rendre les fonctions concernées indisponibles. L'instrumentation JavaScript se désactive silencieusement si son module natif ne peut pas être chargé, afin de préserver le démarrage.

**Limite importante :** ce constat ne décrit pas nécessairement l'IPA publiée ni le résultat d'un futur `pod install` sur EAS. L'absence d'une entrée dans le lock local n'est pas une preuve de crash de l'application en production. Le garde-fou de build doit rester actif.

**Action recommandée, non appliquée :** sur macOS avec l'outillage fixé par le projet, exécuter `npm run prepare:ios-native`, examiner et conserver le lock généré, puis compiler une archive release. Vérifier le parcours KYC et la réception d'un événement de diagnostic avec ses symboles sur une version de test. Ne pas modifier le lock manuellement pour faire passer le contrôle.

### P2 La suite globale ne démarre plus sous Windows

**Fichier :** `scripts/check-release.cjs:26` et `:31`.

Le script fournit les chemins absolus des **523 fichiers de tests** à un seul processus. La représentation mesurée de la commande atteint **37 012 caractères**. L'essai direct de lancement renvoie `status: null` et `error.code: ENAMETOOLONG` sur ce poste.

Le garde-fou retourne un échec, mais ne journalise pas `result.error`. Son dernier message visible est donc « Regression tests », sans explication. Les tests ne sont pas exécutés par cette commande ; leur absence de résultat ne doit pas être interprétée comme un succès.

**Impact :** validation globale locale indisponible et diagnostic trompeur. Ce défaut ne provoque pas un crash mobile et ne prouve pas un échec identique sur les machines EAS Linux/macOS.

**Correctif recommandé, non appliqué :** lancer la découverte des tests sans développer des centaines de chemins absolus dans la ligne de commande, ou utiliser des lots bornés avec agrégation stricte des échecs. Afficher les erreurs de lancement, signaux et expirations. Tester le lanceur sur Windows et sur CI sans retirer de tests ni affaiblir les contrôles.

## Protections déjà présentes

Ces observations sont des points positifs de conception et de tests, non des certifications des binaires publiés.

| Zone | Protection inspectée | Vérification encore nécessaire en release |
| --- | --- | --- |
| Démarrage | Délais, nouvelle tentative, réponses tardives ignorées, nettoyage des listeners ; tests `startupSession` | Démarrages à froid, session expirée, stockage lent et réseau absent sur appareils |
| Audio Android | Lecture asynchrone sur worker, durée bornée, libération à la fermeture, démarrage de service protégé ; `RideAlertAudioService` et `RideAlertAudioSession` | Interruptions audio, verrouillage, restrictions constructeur, répétition des alertes |
| Services audio Expo | Le plugin `withUnusedExpoAudioServicesRemoved` retire précisément les deux services audio inutilisés ; conserve les composants nécessaires aux notifications et au GPS | Contrôler le manifeste fusionné du paquet release et le redémarrage Android ; ne pas supposer que l'ancien binaire contient le correctif |
| Localisation | Buffers natifs bornés à 64 positions, lots et envois contrôlés, session propriétaire, délais et reprise ; `driverBackgroundLocationTask`, `locationBatch`, `nearbyDriverLocation` | Trajet long écran éteint, permission révoquée, perte réseau et récupération, économie d'énergie |
| Carte | Bornes de décodage de polyline, coordonnées normalisées, géométrie stabilisée, commandes liées au cycle de vie de la carte | Pan/zoom, montage/démontage rapide, cartes multiples et grands itinéraires sur appareils peu puissants |
| Calcul de trajectoire | Index réutilisé et résultats retenus bornés dans `utils/navigation/routeAnalysis.ts` | Coût CPU et temps de trame réels pendant navigation |
| Temps réel | Reconnexion par rafales finies : 5 essais, temporisation variable et plafond de 10 s ; `socketConnectionPolicy.ts` | Coupures répétées et changement de compte sans écouteurs dupliqués |
| Diagnostic | Collecte release non bloquante et erreurs attendues distinguées des erreurs inattendues | Réception effective, symboles iOS/Android et association à la bonne version |

## Mesures et contrôles exécutés

### Contrôles de code

La commande `node scripts/check-release.cjs` a franchi avec succès les étapes suivantes avant l'échec de lancement des tests : compatibilité du décodeur URI, compatibilité Metro/image-size, parité des sources natives, TypeScript `--noEmit`, ESLint en mode erreurs, frontière réseau et taille des sources. **1 500 sources contrôlées ; aucune au-dessus de 400 lignes.** Cette borne aide au découpage, mais ne mesure pas à elle seule la complexité.

Les contrôles suivants ont également été exécutés :

| Commande | Résultat et portée |
| --- | --- |
| `node scripts/validate-ios-toolchain.cjs --config-only` | Configuration d'images EAS conforme ; pas de compilation Xcode |
| `node scripts/validate-ios-crashlytics.cjs` | Échec 1, dépendances natives décrites ci-dessus |
| `node scripts/validate-android-crashlytics.js` | Configuration Gradle conforme ; réception d'un rapport réel non vérifiée |
| `node scripts/patch-expo-location-batches.cjs --check` | Patch présent, buffer borné à 64 positions et intervalle numérique préservé |
| `node scripts/validate-android-native.cjs --auto` | Échec 1 : aucun artefact release local à contrôler ; ce n'est pas un APK déclaré défectueux |
| `node scripts/audits/probe-push-token-echo.cjs` | Boucle iOS simulée reproduite, contrôle Android stable ; aucun appel réseau |
| ESLint du script de diagnostic ajouté | Sans erreur ni avertissement |

### Tests ciblés

**293 tests réussis, 0 échec, 0 ignoré**, sur deux lots lancés avec `node --test --test-concurrency=1`. Il s'agit de tests Node avec simulations et, pour certains contrôles natifs, de petits harnais JVM isolés. Ce ne sont pas 293 parcours exécutés sur Android/iPhone.

Premier lot : **166 tests**, environ 26 s. Fichiers sous `tests/`, suffixe `.test.js` : `pushPermissions`, `pushRegistration`, `performancePolicy`, `performanceGpsPlaces`, `performanceReadScheduling`, `nativeSourceParity`, `androidUnusedAudioServices`, `iosCrashlytics`, `iosToolchain`, `backgroundLocationReliability`, `navigationLifecycle`, `navigationCamera`, `rideAudioReliability`, `backgroundRideAudio`, `entryDiagnostics`, `driverGpsLifecycle`, `socketLifecycle`.

Second lot : **127 tests**, environ 15,5 s. Fichiers : `androidNativeArtifact`, `androidCrashlytics`, `androidBuildPerformance`, `backgroundRideAudioNative`, `diditNativeFlow`, `diditSdkVersion`, `foregroundNativeWatchdog`, `nativeLocationBatchPatch`, `locationNativeDeadline`, `startupSession`, `prepareIosNative`, `nativeStoreReviewCoordinator`, `nativeStoreReviewRepository`, `nativeStoreReviewPolicy`, `androidRideHandoffLatency`, `homeMapPriorities`, `tripMapModal`.

Les traces locales sont dans `.expo/audit-production-2026-12-04-release.log`, `.expo/audit-production-2026-12-04-targeted.log` et `.expo/audit-production-2026-12-04-native-policies.log`. Elles sont des sorties temporaires locales ; les résultats utiles sont consignés ici. La suite intégrale et les intégrations backend ne sont pas validées par ces lots.

### Calcul géométrique

Dernier passage de `node scripts/benchmark-driver-route.cjs` : itinéraire synthétique de **8 000 points**, **500 positions GPS**, sur Node.

- Calcul comparatif sans index : **756 ms**, **7 999 000 projections de segments**.
- Chemin indexé, construction comprise : **8 ms**, **18 992 projections**.
- Un index construit, 500 requêtes et deux résultats retenus ; aucun cache hit de coordonnées répétées dans cette mesure.

Ces valeurs démontrent l'intérêt de l'index pour ce cas synthétique. Elles ne mesurent ni FPS, ni temps d'ouverture, ni consommation GPS, ni batterie, ni mémoire de l'application native. Le temps de chaque passe varie avec la charge du poste.

## Risques de production restant à qualifier

### Android

L'absence de paquet release empêche de vérifier les bibliothèques réellement embarquées, leurs ABI et leur alignement, notamment sur appareils à pages mémoire de 16 Ko. Les tests du validateur utilisent des archives synthétiques : ils ne certifient pas un APK/AAB réel.

Le prochain candidat doit subir le contrôle natif du dépôt, puis celui des APK issus de l'AAB, et des essais sur Android avec pages de 16 Ko. Tester aussi les services de premier plan après redémarrage, l'application en arrière-plan, les autorisations retirées et les notifications plein écran refusées. Ces zones peuvent provoquer des échecs natifs ou des ANR si la configuration réellement embarquée diverge des sources ; aucun de ces crashs n'est établi ici.

### iOS

Après préparation des Pods, tester une archive signée : KYC caméra, notifications Expo/APNs et Firebase selon le profil, synthèse vocale avec interruption téléphonique, GPS écran verrouillé et retour de veille. Observer également les terminaisons mémoire et watchdog, pas seulement les exceptions JavaScript.

### Cartes et sessions longues

Faire une session de 45 à 60 minutes avec un itinéraire long, plusieurs passagers, mises à jour GPS, arrière-plan et reconnexions. Mesurer mémoire, CPU, fluidité et récupération après fermeture de la navigation. Comparer plusieurs passages sur le même appareil et le même scénario : une augmentation mémoire persistante après repos est un signal à investiguer, pas une fuite démontrée par un seul pic.

## Maintenabilité et plan de traitement

1. **Corriger le renouvellement push iOS**, avec une régression reproduisant l'écho natif réel. Ne pas remplacer le scénario par un mock qui retourne uniquement un jeton sans émettre d'événement.
2. **Rétablir la validation globale Windows**, en conservant tous les tests et en explicitant les erreurs de lancement. Relancer ensuite la suite entière avec la version Node attendue.
3. **Réconcilier le projet iOS sur macOS**, sans édition manuelle du lock ni neutralisation du garde-fou. Produire et tester l'archive.
4. **Valider les artefacts Android et la télémétrie des deux plateformes**, avant d'assimiler les contrôles de source à une validation de livraison.
5. **Conserver une matrice de recette native répétable** couvrant froid/chaud, en ligne/hors ligne, permissions, appels audio, veille, faible mémoire et session longue. Fixer les budgets de performance à partir d'une première mesure release sur appareils représentatifs.

Le découpage des sources, les politiques de reconnexion et les tests existants constituent une base utile. La principale fragilité de validation est la distance entre les simulations JavaScript et les effets natifs : les 166 premiers tests passaient malgré la boucle iOS, car l'écho correspondant n'était pas simulé. Les tests de source et les harnais isolés doivent rester complétés par des essais de binaires réels.

## Changements réalisés pendant cet audit

Ajout de ce rapport et de `scripts/audits/probe-push-token-echo.cjs`, puis référence dans `docs/CHANGEMENTS_TECHNIQUES.md`. Le script n'envoie aucune notification et ne modifie aucune donnée ; il borne les événements simulés et nettoie ses abonnements. Aucun correctif fonctionnel, changement de dépendance, modification native ou déploiement n'a été effectué. Les changements préexistants du répertoire de travail sont conservés.
