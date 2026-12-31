# Audit de performance et de stabilité mobile du 31 décembre 2026

> Ce rapport décrit l’état avant intervention. Le [journal des correctifs et contre-tests du 31 décembre](CHANGEMENTS_TECHNIQUES.md#31-décembre-2026--correctifs-de-stabilité-mobile-après-laudit) présente les résultats après modification. Les validations sur appareils restent à faire.

**Décision proposée — différer la diffusion générale.** Le suivi de secours iOS peut rester muet en pleine course. La carte Android conserve des objets après leur retrait. Une réponse dégradée du calcul d’itinéraire peut interrompre le rendu de la fiche. Je recommande de corriger ces points et de vérifier un binaire signé sur chaque plateforme avant d’élargir la diffusion. Le seul crash natif établi par un rapport Apple concerne un build antérieur.

## Portée des résultats

Copie locale de Zwanga 1.0.21, base Git `e3d8060` avec les modifications du retour à l’accueil et de la négociation. Windows, Node 24.22.1, Java 17, Expo 54.0.38, React Native 0.81.5, react-native-maps 1.20.1 et expo-location 19.0.8. L’audit couvre le démarrage, l’accueil, les cartes et le GPS, le cycle premier plan et arrière-plan, les alertes et les offres, la navigation, l’arrivée, les reprises, les pièces et la préparation des versions. Les parcours fonctionnels s’appuient sur la suite mobile et des simulations ciblées. Seule l’intégration des réponses d’itinéraire et de la liste d’activité a été recoupée avec les sources du backend local.

Aucun changement du fonctionnement de l’application, de ses dépendances, du serveur ou de la livraison. Aucun appel métier réel. Aucun appareil, profilage Instruments ou Perfetto, relevé de batterie, rapport récent des stores ou accès direct à Crashlytics dans cette passe. Les scénarios simulés ne permettent pas de chiffrer le taux de crash, les fermetures par manque de mémoire, les blocages Android (ANR) ou la température en production.

## Anomalies reproduites

### Priorité 1 — suivi GPS figé après interruption du flux iOS

**Scénario.** La localisation en arrière-plan est absente ou muette. Le conducteur garde la navigation ouverte. L’inscription au GPS de secours réussit puis le fournisseur termine le flux avec une erreur. Le signal revient après 90 secondes.

**Observation.** Sur dix minutes simulées, le témoin avec un flux ouvert reçoit 256 positions à partir de la 90e seconde. Après trois inscriptions interrompues, le cas dégradé reçoit zéro position. Le signal reste déclaré perdu. Dans les deux cas, une position ultérieure de la tâche principale est immédiatement acceptée. La sonde exécute le JavaScript installé d’Expo et le suivi Zwanga avec une horloge et un pont simulés. Le risque concerne les étapes liées à la position, notamment la détection de proximité. Le processus reste ouvert.

**Cause.** `expo-location/ios/Providers/LocationsStreamer.swift` termine la séquence lors de `didFailWithError` et `ios/LocationModule.swift:65–77` envoie `Expo.locationError`. Dans `services/rideLocationStream.ts:78–119`, le suivi gère le rejet initial, mais ne fournit pas le troisième argument de `watchPositionAsync` pour l’erreur ultérieure. Le dernier abonnement est conservé après les essais à 20 et 40 secondes. Cela convient à un récepteur encore à l’écoute dans un tunnel. Un flux déjà terminé ne fournira plus de mesure. `hooks/driver-navigation/useDriverLocationTracking.ts:104–141` autorise à juste titre le premier plan quand l’autorisation de fond manque.

**Correctif recommandé.** Distinguer silence et interruption explicite. Détacher uniquement l’abonnement de la génération concernée, réessayer avec délais croissants plafonnés, vérifier droits et services sans redemander la permission, interrompre les essais hors écran et au retour de la source principale. Tester également une erreur qui précède la résolution de la promesse native. Exiger la reprise sans changer d’écran, sans seconde source simultanée ni boucle rapide.

### Priorité 1 — rétention de tracés sur Android

**Scénario.** Une carte reste montée pendant que des segments apparaissent et disparaissent. Voir `features/driver-navigation/DriverNavigationMap.tsx:63–89`, `features/passenger-navigation/PassengerNavigationMap.tsx:131–155` et `features/demand-zones/DemandZonesMap.tsx:94–97`. Un simple changement de coordonnées sur le même objet ne suffit pas à reproduire ce défaut.

**Observation.** Dans la JVM, après 1, 10 puis 100 cycles de montage et de retrait sur une même carte vide, il reste respectivement 1, 10 et 100 entrées dans `polylineMap`. La sonde extrait les branches Java installées de `MapView` et les méthodes de `MapPolyline`. Les objets Google Maps et la collection native sont simulés. Cela démontre la conservation de références tant que la vue reste accessible. Le volume mémoire, le comportement après destruction de la carte et une éventuelle fermeture sous pression mémoire restent à mesurer.

**Cause et action.** Dans `react-native-maps/android/src/main/java/com/rnmaps/maps/MapView.java:125,769–771,830–849`, l’ajout renseigne une `HashMap` forte. Le retrait enlève le tracé de la liste et de Google Maps, sans effacer la clé du dictionnaire. Corriger au retrait dans une version compatible ou par un correctif reproductible après installation, contrôler aussi les autres familles de formes et les clics tardifs sur un objet retiré. Vérifier la stabilisation du nombre d’objets dans le profileur Android.

### Priorité 1 — exception de rendu si la durée reçue est invalide

Le contrat serveur local extrait normalement un nombre de secondes dans `zwanga-backend/src/google-maps/google-maps.service.ts:695`. Aucun cas de réponse invalide en production n’a été observé. Avec 600 secondes, le test rend correctement la fiche. Avec un objet `{ value: 600 }` ou une chaîne non numérique, il reproduit deux fois `RangeError: Invalid time value` dans la fiche passager.

`utils/routeApi.ts:218–230` conserve une durée non vide sans vérifier son type et la met en cache. `hooks/trip-detail/useTripDetailArrivalEstimate.ts:48–56` crée alors une date invalide. `features/trip-detail/PassengerTripSummary.tsx:53` appelle `toISOString()`, tout comme `TripSummary.tsx:106` côté conducteur. Ce dernier partage le risque par lecture du code. `components/AppErrorBoundary.tsx` peut remplacer l’écran par une erreur récupérable. Aucune fermeture native démontrée ici.

Valider les secondes et les mètres avant la mise en cache, utiliser une estimation de secours explicite ou une heure indisponible, puis vérifier que la date est représentable avant de l’afficher. Conserver l’itinéraire valide même si la durée manque.

### Priorité 2 — relectures excessives à chaque offre

Avec la liste d’activité déjà ouverte, une fiche absente du cache et des réponses rapides, une offre Socket.IO donne trois lectures de la fiche et deux de la liste dans la première seconde. Une seule fenêtre est nécessaire. Cette mesure utilise le middleware RTK Query, les définitions des requêtes et les effets mobiles avec une souscription simulée et des réponses en mémoire. Le nombre en réseau réel dépend des latences et des abonnements concurrents.

`hooks/useDisplayReads.ts:12–20` demande une lecture au montage. `components/PassengerRideResponseCoordinator.tsx:44–49` invalide aussi la commande. `hooks/notifications/useRideRealtime.ts:29–38` invalide une seconde fois après une seconde. La fiche et l’activité partagent le même identifiant dans `store/api/tripRequestApi.ts:123–135`. L’activité du backend local charge aussi les offres, véhicules et conducteurs dans `trip-requests.service.ts:1148–1169`.

Protéger une seule vérification fraîche par offre, partager la réponse avec l’écran et rafraîchir la liste une fois. Viser une lecture par ressource dans ce scénario. Conserver les contrôles du prix, du compte, du délai et des offres déjà refusées, ainsi que la récupération après reconnexion.

## Points à vérifier sur les binaires

- **iOS, bascule Conducteur vers Passager.** Le rapport TestFlight communiqué pour la version 1.0.21 (190) contient `EXC_CRASH (SIGABRT)` sur le fil principal dans `AIRMap insertReactSubview:atIndex:`. Les protections d’insertion Apple Maps et Google Maps du projet actuel passent le contrôle des sources. `components/home/HomeMap.tsx` stabilise l’ordre des repères. Refaire les bascules avec GPS tardif, dix repères, variations de classement, offre entrante, retour du verrouillage et réouverture de la carte sur une archive reconstruite. Le rapport ancien ne permet pas d’affirmer que le défaut persiste ou qu’il est résolu dans un build ultérieur.
- **iOS, cohérence native.** Le contrôle de configuration EAS seul réussit. `node scripts/validate-ios-crashlytics.cjs` échoue sur la copie locale. Le verrou indique notamment Expo 54.0.35 pour 54.0.38 attendu, des entrées manquent pour Crashlytics, Didit et ZwangaEnergy et le manifeste installé ne peut pas être validé. `ios/Podfile:25` prévoit le module thermique. `services/deviceEnergy.ts` prévoit une dégradation si le pont manque. Le contenu de l’archive distribuée demeure inconnu. Exécuter le [contrôle macOS manuel](VERIFICATION_AVANT_LIVRAISON.md), comparer le verrou, contrôler les symboles et la réception d’un incident de test autorisé avant la diffusion.
- **Android, service GPS.** Dans `expo-location/android/src/main/java/expo/modules/location/taskConsumers/LocationTaskConsumer.kt:59–69,194–230`, démarrage du service puis liaison asynchrone et promotion au premier plan. Le rappel tardif ne vérifie pas si la tâche a déjà été retirée. Aucun appel symétrique à `unbindService` trouvé dans ce module. `services/LocationTaskService.kt:34–63` arrête le service mais gère séparément sa promotion. Tester les bascules en ligne, début puis fin immédiate, déconnexion et extinction de l’écran. Relever les liaisons et notifications résiduelles, les démarrages refusés et les exceptions natives. Risque statique, sans ANR constaté.
- **Photos et mémoire.** En capture de secours KYC, `hooks/identity/useKycCaptureActions.ts:104–110` active le recadrage et une qualité de 0,6. Vérifier le pic de décodage sur Android dans `CompressionImageExporter.kt` et `ImageLoaderModule.kt`. La qualité JPEG ne fixe pas les dimensions en mémoire. À titre d’ordre de grandeur, une seule image de 4 000 × 3 000 pixels à quatre octets par pixel représente environ 46 Mio avant compression. Le parcours distinct des documents limite la copie préparée et libère les ressources via `features/pro-services/documentPhoto.ts`. Mesurer aussi le sélecteur et les retours après interruption sur iPhone.

## Mesures de performance

Les temps ci-dessous sont des mesures ponctuelles sous Node sur ce PC, avec une suite de tests en parallèle. Ils servent à comparer les chemins de calcul, sans prédire le temps d’une image sur téléphone.

| Scénario synthétique | Résultat local | Lecture |
| --- | --- | --- |
| 8 000 points, 500 positions conducteur | 1 769 ms sur le calcul de référence, 14 ms avec index | Conserver l’index et la référence de la route |
| Même charge côté passager | 4 260 ms sur le calcul de référence, 877 ms avec cache | Le calcul du tracé restant reste sensible aux grands tableaux |
| 120 positions, même tracé | 1 construction d’index en réutilisant le tableau, 120 en le recopiant | Surveiller les copies dans les rafraîchissements |
| 5 000 segments, 16 étapes | 95e centile de 2,83 ms pour construire et classer, 0,083 ms sur index conservé | Préserver l’analyse commune aux passagers |
| Affichage restant, 60 positions conducteur | 16,57 ms cumulées pour 200 points, 323,25 ms pour 5 000 | Le grand tracé est un test de charge. Préserver la géométrie précise des décisions et limiter les points d’affichage |
| 500 véhicules | 94 877 octets JSON et 2,19 ms au 95e centile pour lire, valider et grouper | Mesure hors transport et rendu des repères |
| Conducteur disponible, 30 minutes à 1 Hz | 40 envois à l’arrêt, 120 en mouvement, accusés immédiats | Le filtrage réduit les envois. Les réveils GPS restent à profiler |
| Attente et destination, 16 passagers | Modèle de 2 à 4 lectures par minute pour ces deux fonctions | Vérifier aussi la charge réelle des reprises et des invalidations |

## Vérifications et reproduction

- `node scripts/check-release.cjs` a réussi sous Node 24.22.1. Sur 5 290 tests, 5 289 ont réussi, aucun n’a échoué et un test Ruby de la cible minimale iOS a été ignoré. Ruby est absent des environnements Windows et Ubuntu consultés. TypeScript, ESLint, frontières réseau, taille et concordance des sources natives ont réussi. ESLint, taille et frontières réseau ont été relancés après ajout des sondes. La configuration Gradle Crashlytics passe le contrôle Android.
- Export local hors ligne avec Metro en mode production et Hermes. Android 3 736 modules, iOS 3 737 modules, environ 13,5 Mo de bytecode par plateforme. Aucun AAB ou IPA signé produit.
- Les 18 contrôles des trois sondes existantes passent, dont le nettoyage des rappels GPS après refus initial. La nouvelle sonde distingue une panne ultérieure après inscription réussie. Les six scénarios JavaScript supplémentaires comptent deux témoins réussis et quatre échecs en mode strict. Les deux durées invalides décrivent le même défaut. Le contrôle strict Java échoue également. Les nouvelles sondes sont indépendantes de la suite de livraison.

Pour rejouer les diagnostics hors ligne depuis le dépôt avec Node 24.22.1 et Java 17, les commandes suivantes affichent les mesures. Le mode strict rend les écarts bloquants pour les sondes concernées.

```powershell
node scripts/benchmark-driver-route.cjs
node scripts/benchmark-passenger-route.cjs
node scripts/audit-mobile-energy.cjs
$previousStrict = $env:ZWANGA_AUDIT_STRICT
try {
  $env:ZWANGA_AUDIT_STRICT = '1'
  node --test --test-reporter=spec scripts/audits/probe-location-registration.cjs scripts/audits/probe-document-admission.cjs scripts/audits/probe-mobile-performance.cjs
  node --test --test-reporter=spec scripts/audits/probe-mobile-production-2026-12-31.cjs
  node scripts/audits/probe-android-polyline-lifetime.cjs
} finally {
  $env:ZWANGA_AUDIT_STRICT = $previousStrict
}
```

## Recette avant ouverture progressive

1. Rejouer les sondes strictes après correction. Sur iPhone et iPad, vérifier le module thermique, le lancement à froid, les changements de mode et le retour de veille. Sur Android, comparer un appareil récent et un modèle à mémoire limitée.
2. Faire une course multi-passagers avec interruption GPS et réseau, reprise d’une offre simultanée au SOS ou au paiement, changement de destination, retour de veille et fin de trajet. Vérifier qu’aucune étape ni transaction n’est doublée et que la carte reste manipulable.
3. Sur une même carte, répéter les ajouts et retraits de tracés puis quitter l’écran. Suivre les instances encore vivantes après collecte, les abonnements GPS et les liaisons de service. Vérifier qu’ils retrouvent un niveau stable.
4. Comparer à matériel et luminosité identiques 30 minutes d’accueil disponible et 30 minutes de navigation. Mesurer la mémoire, les blocages du fil principal, les images lentes, les requêtes et l’état thermique avec Instruments et Android Studio. Corréler les traces symboliquées du build testé aux données Crashlytics et Android vitals avant d’étendre la diffusion.
