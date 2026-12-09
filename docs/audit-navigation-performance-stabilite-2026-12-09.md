# Audit mobile : performance, stabilité et navigation — 9 décembre 2026

## Conclusion et périmètre

La navigation possède déjà des protections utiles contre les calculs GPS excessifs, les réponses tardives, les doubles actions et les superpositions de modals. Cette passe a néanmoins reproduit des défauts de fiabilité : conservation d'un ancien itinéraire, relances rapprochées du calcul et réaffichage de messages périmés. Des attentes natives sans borne ont aussi été identifiées et simulées. Les correctifs décrits ci-dessous ont été appliqués après l'accord de l'utilisateur.

**Cela ne certifie pas l'absence de crash ou de chauffe en production.** Aucun nouveau crash natif n'a été reproduit pendant cet audit. Il n'y a pas eu de nouvelle compilation release, de recette physique des correctifs, de mesure thermique contrôlée ni de consultation de Crashlytics, Play Vitals ou des rapports iOS de production. La conformité locale des Pods iOS reste en échec.

Périmètre approfondi : navigation conducteur/passager, itinéraires, carte, GPS, voix, overlays/modals, embarquement/dépose, stockage hors ligne et interfaces de paiement. Contrôles transversaux : démarrage/session, requêtes API, politiques énergétiques, protection des erreurs React et chaîne de validation. La suite complète couvre aussi les autres modules mobiles ; ce n'est pas une manipulation exhaustive de chaque écran et bouton, ni un nouvel audit intégral du backend/admin/partenaire. Le rapport du [5 décembre](audit-performance-stabilite-production-2026-12-05.md) constitue un historique, pas une certification de l'état actuel.

Aucun paiement, SMS, push, migration, modification de `.env`, déploiement ou changement de compte/course n'a été réalisé dans cette passe. Les défauts sont reproduits avec les vrais modules TypeScript, un cycle de hooks simulé et des entrées/sorties natives ou réseau simulées. Le poste est sous Windows, avec Node 24.11.0 ; le projet exige `>=24.22.1 <25` et `.nvmrc` indique 24.22.1.

## Défauts constatés et correctifs appliqués

### 1. P1 — Ancien itinéraire affiché après changement d'étape ou de destination

**Avant correction :** le passager réinitialisait les indicateurs de chargement lorsque la signature du trajet changeait, sans invalider la géométrie et l'estimation précédentes. En cas d'échec Directions, le hook conservait tout tracé ayant déjà deux points. Le conducteur avait une conservation similaire dans les branches d'erreur réseau/serveur. Conserver un tracé lors d'une panne temporaire est utile uniquement si la destination est inchangée.

**Impact :** carte dirigée vers l'ancien arrêt, ancien temps d'arrivée, et côté conducteur possibilité de conserver des instructions du segment précédent. C'est un défaut de guidage/fiabilité ; aucun crash natif n'a été démontré par ce scénario.

**Appliqué :** identité du tracé effectivement affiché, repli vers le bon point sans durée ni anciennes instructions lors du changement de contexte ; conservation du tracé routier pour une panne sur le même contexte ; rejet des callbacks conducteur devenus obsolètes. Validation des legs, durées et coordonnées des instructions avant leur exploitation. Un repli direct n'est pas présenté comme un itinéraire routier confirmé.

Fichiers : `hooks/passenger-navigation/usePassengerNavigationRoute.ts`, `hooks/driver-navigation/useDriverNavigationRoute.ts`, commentaire de `useDriverRouteContext.ts`. Tests : `passengerPickupRoute.test.js`, `driverRouteFailure.test.js`, `navigationAuditCorrections.test.js`.

### 2. P1 — Relances Directions trop fréquentes en situation d'échec

**Avant correction :** le délai de 30 secondes du passager dépendait de `routeFetchedRef`. Après une invalidation, un échec avec ancien tracé conservé laissait cet indicateur faux. Un nouveau GPS pouvait ainsi provoquer une nouvelle tentative immédiatement. Le diagnostic a enregistré deux appels successifs, avec un intervalle mesuré de 0 ms dans le simulateur JavaScript ; il ne mesure pas la fréquence réelle sur téléphone.

**Appliqué :** temporisation par identité d'itinéraire et date de tentative, indépendante du succès. Un autre arrêt peut être calculé immédiatement ; une même destination respecte 30 secondes, même après échec ou remise à zéro du drapeau. Une seule reprise différée est coalescée si nécessaire, afin qu'un conducteur stationnaire ne reste pas sans recalcul après le retour sur l'écran ; elle est annulée à la sortie, au changement de contexte ou hors ligne. Le verrou existant continue d'interdire deux requêtes simultanées pour la même identité.

**Après correction :** même reproduction, un seul appel ; le tracé précédent est remplacé et l'ancienne durée est effacée. Le test couvre aussi la reprise autorisée après 30 secondes. Cela réduit un risque de surcharge réseau/CPU ; aucune réduction de température en degrés n'est revendiquée.

### 3. P2 — Messages informatifs périmés réaffichés

**Avant correction :** `clearNotice` promouvait le prochain message en lui attribuant dix nouvelles secondes, sans vérifier sa date d'expiration initiale. Une information expirée depuis 50 secondes a été réaffichée dans la reproduction.

**Appliqué :** suppression des éléments expirés avant promotion ; un message encore valide conserve son échéance d'origine. La déduplication, la limite de 20 éléments et l'ordre restent présents. Les panneaux de confirmation, paiement et SOS ne sont pas supprimés par cette règle : elle concerne uniquement les informations temporaires.

Fichier : `features/navigation/rideOverlayStore.ts`. Tests : `rideNoticeDeduplication.test.js`, `rideOverlays.test.js`. Diagnostic reproductible : `node scripts/diagnostics/audit-navigation-risks-2026-12-09.cjs`.

### 4. P2 — Une réponse native TTS absente pouvait suspendre le guidage vocal

**Constat :** `NavigationSpeech.isSpeakingAsync()` attendait indéfiniment si le pont natif ne résolvait ni ne rejetait sa promesse. Le hook de guidage attend ce résultat avant de parler. Le scénario a été simulé ; ce n'est pas la preuve de la cause des incidents vocaux constatés sur les appareils.

**Appliqué :** attente bornée à 1,5 seconde ; une seule lecture native en vol, partagée entre les demandes. Après expiration, le code reprend son chemin de secours ; son résultat borné reste partagé tant que le natif ne répond pas, sans accumuler de timers ou de callbacks sur une promesse suspendue. Le délai ne répare pas un moteur vocal natif réellement défaillant et dépend de l'exécution du thread JavaScript.

Fichier : `utils/navigationSpeech.ts`. Tests : `navigationSpeechDeadline.test.js`, `rideAnnouncement.test.js`.

Correction complémentaire : `useDriverVoiceGuidance.ts` ne promet plus une dépose automatique ; le conducteur est invité à la confirmer une fois à l'arrêt. Aucun changement des droits ou validations serveur.

### 5. P1 conditionnel — Stockage bloqué et boutons de confirmation en attente

**Constat :** la chaîne sérialisant les écritures de l'outbox attendait sans délai limite le stockage natif. Une lecture ou écriture qui ne répond plus pouvait bloquer `hydrate`, les confirmations suivantes et le traitement de la file. Simulation par promesse native volontairement suspendue, pas incident physique reproduit.

**Appliqué :** nouveau `features/ride-recovery/rideStorageQueue.ts`, utilisé par `rideOutboxEngine.ts`. L'appelant reçoit une erreur explicite après 15 secondes. **Le verrou de l'opération native reste détenu jusqu'à sa vraie fin** : on ne lance pas une deuxième écriture sur une première simplement devenue lente. Les opérations expirées encore en attente ne démarrent pas ultérieurement. Une opération déjà commencée peut finir sa sauvegarde ; le message le précise. Les nouveaux essais sont refusés tant que l'opération bloquée n'a pas réellement terminé.

Précautions : sauvegarde durable avant accusé de réception, même identifiant lors d'un nouvel essai, pas de transmission financière, pas de suppression de confirmations, isolation par compte conservée. Une écriture terminant tardivement reste lisible et réutilisable ; le test vérifie qu'aucune deuxième confirmation n'est créée. Si le pont natif ne revient jamais, l'application affiche l'indisponibilité ; elle ne prétend pas avoir confirmé l'action.

Tests : `rideStorageDeadline.test.js`, `rideRecovery.test.js`. Une temporisation JavaScript ne peut pas garantir une réponse à l'heure exacte si le processus est suspendu par le système.

### 6. P2 — Test de contact obsolète après simplification du modal

Le contrôle initial échouait dans `requestPassengerContact.test.js:152` : le test recherchait « Message dans Zwanga », alors que le modal compact affiche « Message ». Les canaux et leurs gestionnaires restaient présents. Le test utilise maintenant les libellés d'accessibilité stables et vérifie toujours appel, WhatsApp, message interne et désactivation sans numéro. Aucun appel ni message réel envoyé.

## Performance et protections conservées

| Processus | Protection examinée | Limite de cette preuve |
| --- | --- | --- |
| Carte et géométrie | Coordonnées normalisées, polylines bornées, simplification de l'affichage, cache d'analyse limité ; commandes de caméra conditionnées à la disponibilité et au layout de la carte. | Ne garantit ni les FPS ni l'absence de crash du SDK Maps/Fabric sur un appareil réel. |
| GPS conducteur | Traitement d'affichage temporisé avant l'analyse, cadence adaptée lorsque stationnaire ou contraint thermiquement ; échantillons de sécurité et livraison serveur gardent leurs règles propres. | La continuité GPS native en veille et les politiques constructeur nécessitent un essai release. |
| GPS passager et sockets | Filtrage des positions invalides/périmées et des sauts impossibles ; reconnexion, secours REST et nettoyage des abonnements à la sortie. | L'audit simulé n'est pas un trajet GPS réel et ne mesure pas la latence de production. |
| Rafraîchissements | Lectures conditionnées à l'activité de l'écran ; temporisations et cache partagés ; politique énergétique appliquée aux informations d'affichage/découverte. | Il reste à mesurer le volume HTTP, CPU et réveils radio pendant une course longue. |
| Modals | Un overlay interactif prioritaire ; protection des dismissals iOS, nettoyage par portée ; SOS prioritaire. Les notifications temporaires sont distinctes des décisions obligatoires. | Les enfants suspendus peuvent rester montés intentionnellement ; leur visibilité ne prouve pas l'arrêt de tout effet. Profilage mémoire nécessaire. |
| Session/API | Délais HTTP, rafraîchissement partagé, contrôle de version de session avant de réutiliser une réponse, erreur réseau distincte d'une révocation. | Les tests locaux n'établissent pas la disponibilité du backend de production. |
| Embarquement/dépose | Outbox persistante, identifiants réutilisés, ordre par réservation, concurrence de transmission bornée ; invalidation de session et reprise conservées. | Une confirmation localement enregistrée n'est pas une confirmation serveur ; les écrans doivent garder cette distinction. |
| Paiement | Tests de confirmation explicite, blocage des doubles appuis et non-confirmation sur réponse incertaine conservés. | Aucun paiement réel, aucune certification du fournisseur ; aucun changement des règles financières. |
| Rendu React | `AppErrorBoundary` présente une récupération et remonte l'erreur ; reprise prévue en release. | Ne capture pas un OOM, un crash natif ou tous les traitements asynchrones. |
| Énergie | Pont iOS optionnel partagé, lectures bornées et absence de polling natif permanent ; cadence carte/découverte réduite selon l'état thermique. | `services/deviceEnergy.ts` n'expose ce pont que sur iOS : ne pas prétendre à une adaptation thermique native équivalente sur Android. |

### Mesure reproductible de géométrie

`node scripts/benchmark-driver-route.cjs` : 8 000 points, 500 positions synthétiques, sur le poste Node. Parcours comparatif ancien : **714 ms** ; analyse indexée, construction incluse : **6 ms**. Projections comptabilisées : 7 999 000 contre 18 992 ; un index construit, deux résultats conservés, aucun hit lié à une position répétée.

C'est une mesure CPU de ce seul algorithme. Elle ne représente ni le temps d'une frame mobile, ni la performance globale, ni un gain thermique iPhone/Vivo. Les performances doivent être mesurées dans un build release, pas sous Metro : [guide officiel React Native](https://reactnative.dev/docs/performance).

Contrôle passager distinct, `node scripts/benchmark-passenger-route.cjs` : 8 000 points, 500 positions synthétiques ; parcours comparatif **2 175 ms**, analyse actuelle construction incluse **814 ms**, un index, deux résultats conservés et 500 réutilisations du cache. Ce scénario inclut le calcul du tracé restant et n'est pas directement comparable au benchmark conducteur. Les deux confirment l'intérêt des optimisations de géométrie existantes sur PC, pas leur effet thermique sur téléphone.

## Crashs et plantages iOS/Android : risques résiduels

1. **iOS — contrôle natif encore bloquant.** `validate-ios-crashlytics.cjs` ne trouve pas dans le lock local les Pods Crashlytics et Didit attendus. Résoudre les Pods et produire l'archive sur macOS, puis vérifier KYC et diagnostics symboliqués. Ne pas fabriquer le lock ni désactiver le contrôle. Cet état local ne prouve pas que l'IPA déjà distribuée est identique.
2. **Saturation CPU / thread principal.** La boucle Directions est corrigée localement, mais cartes, animations, notifications et décodeurs restent à profiler ensemble. Android qualifie notamment d'ANR une entrée sans réponse dans le délai système ; une attente de promesse JavaScript n'est pas automatiquement un ANR natif. [Android — ANR](https://developer.android.com/topic/performance/issues/anr).
3. **iOS watchdog.** Une opération native bloquant longuement le thread principal peut conduire à une terminaison système. Il faut un rapport et une trace temporelle pour l'attribuer à Zwanga, pas uniquement un écran figé. [Apple — watchdog](https://developer.apple.com/documentation/xcode/addressing-watchdog-terminations).
4. **Pression mémoire.** Images, tuiles, polylines et interfaces encore montées sont des points à mesurer sur les sessions longues. Aucun profil d'allocation n'a confirmé une fuite dans cette passe. Une fermeture iOS peut être due à la pression mémoire et nécessiter un rapport jetsam plutôt qu'une stack de crash classique. [Apple — jetsam](https://developer.apple.com/documentation/xcode/identifying-high-memory-use-with-jetsam-event-reports).
5. **Services Android / notifications / autorisations.** Parité des sources natives réussie, mais aucun APK/AAB de production nouvellement compilé et exécuté. Tester boot, permissions retirées, démarrage/reprise du service GPS et audio, verrouillage et limites d'arrière-plan sur les versions ciblées. Les attentes courtes repérées dans `RideCardDelivery` appartiennent aux chemins de publication FCM/WorkManager ; leur simple présence ne démontre pas un blocage du thread UI.
6. **Chauffe iOS et Android.** Aucune mesure nouvelle ne permet d'attribuer les signalements iOS à une cause unique. Conserver le **Vivo comme référence Android thermique**, le **TECNO comme compatibilité basse performance**, et un vrai iPhone/iPad pour iOS. Ne pas comparer les températures USB/dev à une recette batterie/release ni poursuivre en cas d'alerte thermique ou de chauffe préoccupante.
7. **Reproductibilité de livraison.** Runtime local inférieur à la version Node déclarée ; relancer les contrôles dans l'environnement prévu. Les succès JavaScript ne remplacent pas les recettes HTTP/PostgreSQL isolées ni la validation des artefacts signés.

## Vérifications de cette passe

| Contrôle | Résultat |
| --- | --- |
| Suite complète avant cette correction | 4 715 recensés : 4 713 réussis, 1 échec de libellé contact, 1 ignoré. Résultat local déjà produit dans cette session. |
| Sous-ensemble d'audit initial, relancé | 180 tests : 179 réussis, le même échec de contact. |
| Routes passager / notices / contact / présentation / voix | 49 tests réussis après correction. |
| Outbox / stockage bloqué / voix bornée / annonces | 66 tests réussis après correction. |
| Routes conducteur : changement, panne, réponses périmées et données invalides | 3 tests réussis. |
| Diagnostic itinéraire/messages | Un appel au lieu de deux, ancien tracé non conservé, information expirée non promue. |
| TypeScript intermédiaire | Réussi ; contrôle final intégré ci-dessous. |
| Parité native | Réussie, sources uniquement. |
| Configuration iOS / Crashlytics Android | Images EAS figées et configuration Gradle conformes ; aucune compilation native. |
| Validation Pods iOS | En échec : dépendances natives attendues absentes du lock local. |
| Contrôle complet final | Réussi, code de sortie 0 : TypeScript, ESLint en mode erreurs, frontière réseau, parité native, compatibilités URI/Metro/dev-launcher, taille des sources et suite complète. **4 726 tests : 4 725 réussis, 0 échec, 1 ignoré**, 406,4 s pour la suite. |
| Sources | 1 534 sources contrôlées, aucune au-dessus de 400 lignes. `git diff --check` ne signale pas d'erreur d'espacement sur les fichiers de travail concernés. |
| Derniers ajustements voix / reprise sans mouvement | Sous-ensemble supplémentaire de 48 tests réussi, TypeScript et ESLint ciblé réussis. Inclus aussi dans le contrôle final. |

Les sous-ensembles se recoupent avec la suite complète : ne pas additionner leurs nombres pour annoncer une couverture supplémentaire. Traces de travail : `.expo/audit-navigation-20261209-release.log` (première passe verte : 4 724 réussis et 1 ignoré), puis `.expo/audit-navigation-20261209-final.log` (état final). Le second contrôle invoque le même `runGate` de `scripts/check-release.cjs`, avec une concurrence de tests de 4 au lieu de 2, sans supprimer de contrôle. Le test ignoré concerne la politique Ruby des cibles iOS : il exige Ruby/macOS. Les tests locaux ne certifient pas chaque interaction physique, les artefacts natifs ou tous les états backend.

## Recette native nécessaire avant les stores

- Construire avec la version Node attendue ; vérifier les Pods réels et les diagnostics iOS ; contrôler l'APK/AAB signé Android et les symboles.
- Sur Vivo puis iPhone/iPad physiques en release : approche, embarquement, changement d'arrêt/destination, dépose et écran de paiement ; double appui, fermeture/réouverture et plusieurs passagers.
- Injecter erreur Directions, perte de réseau, réponse tardive, GPS absent, permissions retirées, téléphone verrouillé et interruption audio ; vérifier qu'une ancienne route, voix ou information ne revient pas.
- Tester le stockage lent/plein et le redémarrage après une sauvegarde incertaine : même identifiant, aucun double accusé ou débit, état serveur faisant autorité.
- Session prolongée carte/voix/GPS avec mesures CPU, mémoire, temps de frame et énergie, puis période au repos. Contrôler l'absence de croissance continue de mémoire et le retour au calme ; ne pas inventer de seuil thermique universel.
- Vérifier les modals avec grandes polices et petits écrans, notamment accès à la dépose et à l'encaissement, sans masquer le suivi.
- Corréler enfin les incidents réels avec le build exact et les rapports symboliqués de production avant de conclure sur les crashs utilisateurs.

## Maintenabilité et suite recommandée

Les correctifs restent localisés, utilisent les gardes déjà présentes et disposent de tests comportementaux. Amélioration différée : représenter explicitement l'état de route (`routière`, `indicative`, `indisponible`) plutôt que de le déduire d'une durée positive ; mutualiser la politique des identités/reprises Directions ; instrumenter des compteurs agrégés et sans localisation pour les échecs/reprises. Ne pas refondre les états de paiement ou de confirmation dans le même changement que ces optimisations.

Les ajustements d'interface déjà en cours avant l'audit (contact compact, panneau d'encaissement, durée inconnue non affichée, ligne indicative, état du trajet actif malgré la demande expirée) restent dans l'arbre de travail. Ils sont inclus dans les contrôles JavaScript, pas présentés comme validés sur les deux téléphones avec ce nouvel état.

Fichiers de ces ajustements : `features/navigation/routeMetricLabel.ts` et `NavigationContactModal.tsx` ; `features/driver-navigation/DriverNavigationTopPanel.tsx`, `DriverNavigationGuidance.tsx`, `DriverNavigationMap.tsx` ; `features/passenger-navigation/PassengerNavigationInfoCard.tsx`, `PassengerNavigationMap.tsx` et `hooks/passenger-navigation/usePassengerNavigationPresentation.ts` ; `features/ride-recovery/RideRecoveryControl.tsx`, `rideRecoveryPresentation.ts` ; `features/trip-request/assignedTripNavigation.ts` et `app/request/[id].tsx`. Tests associés : `navigationAuditCorrections.test.js` et `driverNavigationCompact.test.js`. Les demandes expirées ne réouvrent pas une course terminée : il faut toujours un trajet réellement en cours, associé au compte et à la réservation vérifiés.
