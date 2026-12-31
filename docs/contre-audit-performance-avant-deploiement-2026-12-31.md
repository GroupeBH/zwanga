# Contre-audit de performance mobile avant déploiement

31 décembre 2026 · Zwanga 1.0.21 · Copie de travail basée sur `e3d8060` · Windows et Node 24.22.1

**Avis — différer la diffusion générale.** La vérification native iOS échoue. En réservation, la simulation reproduit un décalage entre le centre de la carte et le point transmis après de petits gestes. Les anomalies de suivi GPS, de durée d’itinéraire, de retrait de tracés et de relecture des offres du [premier audit](audit-performance-stabilite-production-2026-12-31.md) ne se reproduisent plus dans les scénarios locaux.

Le périmètre couvre le client mobile, les événements réseau simulés, les exports Hermes et des vérifications natives ciblées. Aucun changement du code de l’application ou du serveur, aucune réservation, aucun envoi réel et aucun déploiement. Aucune mesure sur appareil, charge du backend, trace des stores ou consultation de Crashlytics en production. Les mesures Node ne permettent pas de conclure sur la température, la mémoire native, les images perdues ou les taux de crash et de blocage.

## Ce qui doit être réglé avant diffusion

### 1. Vérifier les dépendances natives iOS sur Mac

La configuration des images EAS passe le contrôle. Le contrôle natif `scripts/validate-ios-crashlytics.cjs` échoue. Le verrou suivi par Git contient Expo 54.0.35 pour 54.0.38 attendu. Les entrées attendues pour Crashlytics, Didit et ZwangaEnergy manquent notamment au contrôle. Le manifeste d’installation local ne permet pas de confirmer la correspondance avec `ios/Podfile.lock`. Cela ne permet pas de déduire les modules présents dans une archive déjà distribuée.

Exécuter la [vérification macOS manuelle](VERIFICATION_AVANT_LIVRAISON.md#2-vérification-manuelle-de-cocoapods) sur la révision candidate avec Xcode 26. Examiner puis intégrer le verrou généré sur Mac si nécessaire. Refaire la double installation et valider les symboles et la remontée des incidents sur un build de recette. Le contrôle de sources des insertions Apple Maps et Google Maps a réussi. Le crash `AIRMap insertReactSubview:atIndex:` du précédent rapport TestFlight 1.0.21 (190) reste à retester sur un iPhone avec la nouvelle archive.

### 2. Garantir que le point validé correspond au repère

La nouvelle sonde `scripts/audits/probe-booking-pickup-performance.cjs` exécute le vrai hook et les gestionnaires de la carte avec des événements et un géocodage simulés. Les deux configurations JS iOS et Android donnent les mêmes résultats. La sonde stricte est indépendante du contrôle de livraison.

| Scénario | Résultat observé | Priorité proposée |
| --- | --- | --- |
| Route disponible à l’ouverture puis un geste de 16,7 m | Centre initial correct, aucun recentrage supplémentaire à l’ouverture. Le nouveau point est transmis | Témoin réussi |
| Trois glissements successifs de 5,56 m vers le nord | Aucun nouveau géocodage. Le rappel de validation reçoit le point de départ, à 16,68 m du dernier centre signalé | Haute pour la fiabilité de la prise en charge |
| Tracé reçu après ouverture sans position connue | La région initiale reste celle par défaut puis une animation ramène la cible sur le bon point. L’écart nord-sud de 13,56 km dépend du jeu synthétique | Moyenne pour la fluidité et la lisibilité |
| 30 ajustements espacés de 100 ms, confirmations pendant l’attente et double appui final | Une seule recherche d’adresse et une seule validation, avec le dernier point | Témoin réussi |

**Petits gestes.** `components/location-picker/LocationPickerMap.tsx` (102–123) filtre les mouvements de moins de 0,0001 degré par axe et met à jour son dernier centre à chaque fin de mouvement, même sans prévenir le formulaire. `hooks/location-picker/useLocationPicker.ts` (365–390) réutilise aussi `samePickerPoint` de `features/location-picker/locationPickerModel.ts`. La somme de plusieurs petits gestes peut donc être ignorée. Le contrôle des 100 m s’applique toujours aux coordonnées transmises. Le test n’a créé aucune réservation. Traiter le centre final d’un geste volontaire avec une tolérance plus fine, conserver le filtre sur les animations automatiques et temporiser uniquement la recherche d’adresse. Vérifier aussi les deux côtés du seuil de 100 m.

**Arrivée tardive du tracé.** Quand le modal est déjà affiché, `components/LocationPickerModal.tsx` (121–124) active la carte dès que le chargement se termine. `LocationPickerMap.tsx` (31–39, 74–100) mémorise la région avant que l’effet de `useLocationPicker.ts` (121–125) ait propagé la suggestion. Fournir la suggestion dès le premier rendu activé ou attendre sa disponibilité avant de créer la carte. Préserver le choix manuel et le mode invité. Le déplacement de la caméra est demandé dans la simulation. Son caractère visible et le coût des tuiles restent à mesurer sur téléphone.

### 3. Figer la révision à tester

La copie locale inclut des modifications non validées dans Git. Au moment du contrôle, `scripts/patch-android-ride-lifecycle.cjs`, `utils/routes/routeMetrics.ts`, `features/arrival-payment/passengerRideExit.ts` et `features/request-detail/RidePriceProposal.tsx` sont non suivis. Les scripts d’installation et les imports modifiés en dépendent. Un envoi partiel peut donc casser l’installation ou le bundle. Vérifier la liste des fichiers de la révision candidate et relancer la validation depuis une copie propre avec `npm ci --strict-peer-deps`. Aucun fichier n’a été ajouté à l’index par l’audit.

## Mesures de performance

Séries locales lancées successivement après la fin des tests généraux. Les temps excluent le rendu natif, le réseau et les capteurs. Le 95ᵉ centile (p95) indique le temps sous lequel se situent 95 % des observations. Pour le placement, 100 mesures après 10 passages de préparation par taille. Les données sont synthétiques.

| Calcul | Résultat | Interprétation |
| --- | --- | --- |
| Validation du tracé et proposition du repère, 200 / 5 000 / 10 000 points | Médianes 0,040 / 0,593 / 1,487 ms. p95 0,089 / 1,145 / 3,362 ms | Coût à l’ouverture, hors géocodage. À 10 001 points, le tracé est rejeté |
| 120 rendus du sélecteur sur 5 000 points | 1 recherche du point proche avec le même tableau, 120 avec une nouvelle copie à chaque rendu | Conserver la référence fournie par `useTripDetailRouteCoordinates`. La copie systématique est un scénario de stress |
| Navigation conducteur, 8 000 points et 500 positions | 1 747 ms pour la méthode de référence, 12 ms avec l’index, construction comprise | 18 992 projections au lieu de 7 999 000 dans le scénario synthétique |
| Navigation passager, même taille | 2 884 ms pour la méthode de référence, 606 ms avec le calcul actuel | Le découpage du tracé restant conserve un coût sur les grandes géométries |
| 5 000 segments et 16 arrêts | Construction p95 1,61 ms, projection et classement sur l’index conservé p95 0,041 ms | Réutiliser l’index lorsque seul le véhicule bouge |
| Affichage du tracé restant sur 60 positions | Conducteur à 200 points, 22,33 ms au total. Passager à 180 et 250 points, 4,87 et 4,51 ms | Calculs JS seuls. Les limites ordinaires sont dans `useDriverRouteFormatting.ts` et `features/passenger-navigation/navigationModel.ts` |
| Même boucle forcée à 5 000 points | 341,06 ms conducteur, 68,51 ms passager | Charge extrême injectée directement dans les fonctions, hors des limites normales de navigation |
| Lecture, validation et regroupement de 500 véhicules | 94 877 octets de JSON avant compression, p95 2,11 ms | Exclut le dessin des repères |
| Disponibilité sur 30 min à 1 position/s avec accusés immédiats | 40 envois à l’arrêt et 120 en mouvement | Les envois ne mesurent ni l’activité radio réelle ni la consommation du GPS |

La sonde passe au rendu de réservation l’intégralité des 10 000 points autorisés. Leur sérialisation JSON de référence représente 571 219 octets. La taille réellement transférée à la carte et le pic de mémoire sont inconnus. Profiler l’ouverture de la carte sur appareil avant d’optimiser le dessin. Toute éventuelle simplification doit préserver les virages et laisser la validation des 100 m sur le tracé détaillé.

La charge du poste a fait varier les temps. Par exemple, le p95 du placement sur 10 000 points est passé de 8,68 ms pendant la suite de tests à 3,36 ms après celle-ci, à code inchangé. Les différences de temps avec le premier audit ne prouvent donc pas à elles seules une régression ou un gain en production.

## Vérification des correctifs et de la livraison

| Contrôle | Résultat local et limite |
| --- | --- |
| `node scripts/check-release.cjs` | 5 311 tests, 5 310 réussis, 0 échec et 1 ignoré faute de Ruby pour la politique de version iOS minimale. TypeScript, ESLint, correctifs après installation, cohérence des sources natives, taille et frontières réseau validés. ESLint de la nouvelle sonde, taille et frontières revérifiés après son ajout |
| Quatre sondes existantes | 24 contrôles réussis. Couvre notamment les interruptions du GPS, les offres et les réponses incomplètes des parcours de documents |
| Coupure simulée du flux de secours iOS pendant 90 s | 7 tentatives, 255 positions reçues après reprise, un seul abonnement restant puis aucun au retour du flux principal |
| Durées d’itinéraire mal formées | Les deux entrées dégradées et la durée témoin permettent de rendre la fiche simulée |
| Offre Socket.IO avec la liste active et la fiche absente du cache | Une lecture de la fiche et une de la liste, contre cinq appels cumulés dans le scénario initial. Aucun trafic réel |
| Android, retrait des tracés | 0 entrée conservée à 1, 10 et 100 retraits, contre 100 au dernier contrôle initial. Branches Java installées exécutées avec des doublures dans la JVM |
| Android, cycle du GPS | Annulation, chevauchement, relais, doublon, refus et révocation réussis sur la classe Kotlin compilée avec des dépendances Android simulées |
| Android, Gradle et Crashlytics | Configuration Crashlytics valide. Le premier essai hors ligne n’a pas résolu le plugin Foojay. Après résolution en ligne, les tâches Release de `expo-location` et `react-native-maps` réussissent avec les sorties en cache (`UP-TO-DATE`). Aucune recompilation complète ni production d’AAB |
| Export de production Metro et Hermes | Android 3 737 modules et 13 515 775 octets de bytecode. iOS 3 739 modules et 13 485 674 octets. 98 ressources totalisant 6 585 760 octets dans le dossier commun. Aucun IPA ni test de démarrage natif |
| Nouvelle sonde de réservation en mode strict | 4 réussites et 4 échecs sur 8 contrôles. Deux écarts reproduits chacun dans les deux configurations de plateforme. Résultats identiques sur deux exécutions strictes |
| iOS natif | Échec du contrôle local du verrou et du manifeste. Installation CocoaPods et essai d’une archive signée en attente |

## Rejouer les mesures

Exécuter les commandes depuis le dépôt mobile avec les dépendances installées, Node 24.22.1 et Java 17. L’essai du service Android nécessite les classes Release de `expo-location`. L’option stricte de la sonde de réservation signale les écarts par un code de sortie non nul. Le mode ordinaire affiche ces écarts pour le diagnostic.

```powershell
node scripts/check-release.cjs
node scripts/benchmark-driver-route.cjs
node scripts/benchmark-passenger-route.cjs
node scripts/audit-mobile-energy.cjs
node scripts/validate-ios-toolchain.cjs --config-only
node scripts/validate-ios-crashlytics.cjs
node scripts/validate-android-crashlytics.js
node node_modules/expo/bin/cli export --platform android --platform ios --max-workers 2 --output-dir (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
$previousStrict = $env:ZWANGA_AUDIT_STRICT
try {
  $env:ZWANGA_AUDIT_STRICT = '1'
  node --test --test-reporter=tap --test-concurrency=1 scripts/audits/probe-location-registration.cjs scripts/audits/probe-document-admission.cjs scripts/audits/probe-mobile-performance.cjs scripts/audits/probe-mobile-production-2026-12-31.cjs
  node scripts/audits/probe-android-polyline-lifetime.cjs
  node scripts/audits/probe-android-location-lifecycle.cjs
  node --test --test-reporter=tap scripts/audits/probe-booking-pickup-performance.cjs
} finally {
  $env:ZWANGA_AUDIT_STRICT = $previousStrict
}
```

## Critères proposés avant ouverture au public

1. Obtenir une installation reproductible de la révision complète et un contrôle CocoaPods réussi sur Mac. Vérifier les deux archives signées sur le backend de recette.
2. Faire passer les huit contrôles stricts du repère puis vérifier les petits gestes, l’absence de GPS, les routes tardives et les virages sur iPhone et Android. Comparer le repère à la coordonnée reçue dans la réservation de test.
3. Sur iPhone, répéter les bascules Conducteur / Passager avec des marqueurs qui changent et une offre entrante. Sur Android, alterner disponibilité, début et fin immédiate, révocation GPS et retour au premier plan. Vérifier les abonnements, les cartes libérées et les incidents natifs.
4. Comparer sur les mêmes appareils la version précédente et la candidate pendant 30 minutes de disponibilité puis 30 minutes de navigation. Utiliser notamment le Vivo pour la comparaison thermique Android. Avec Instruments et Android Studio, relever le temps de trame, la mémoire après les changements de carte, l’état thermique et les interruptions du suivi. Commencer par un groupe de test restreint et consulter les incidents par build avant d’élargir la diffusion.
