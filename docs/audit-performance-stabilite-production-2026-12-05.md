# Audit de performance et de stabilité de Zwanga du 5 décembre 2026

## Conclusion

Le socle mobile passe sa validation statique et ses 4 612 tests exécutés, et les 17 tests connectés de crédit et de catalogue passent également. La publication ne peut toutefois pas être validée sur ces seuls résultats : la cohérence native iOS reste en échec, les recettes connectées réservation et authentification sont devenues obsolètes, et un défaut de fermeture du devis de destination est reproduit.

Aucun crash natif iOS ou Android n'a été reproduit pendant cette passe. Cela ne démontre pas leur absence en production. Les protections présentes limitent plusieurs causes plausibles de saturation, de réponses périmées et de blocage ; leur efficacité sur les appareils publiés reste à mesurer.

## Périmètre et méthode

Audit du dépôt mobile `zwanga` : démarrage, sessions, API, cache, GPS, cartes, notifications, audio, reprise hors ligne, navigation, images, diagnostics et chaîne de livraison. Les tests d'intégration sollicitent certains contrôleurs et services du dépôt voisin `zwanga-backend`, avec bases temporaires et fournisseurs externes neutralisés. Le test catalogue comprend aussi le rendu du catalogue public.

Ce périmètre ne constitue pas un audit exhaustif de tous les modules du backend, du portail admin, du portail partenaire, de l'infrastructure AWS ou des binaires distribués. Aucun paiement, SMS ou push réel, aucune migration de la base habituelle et aucun déploiement. Aucun changement fonctionnel de l'application pendant cette passe ; seuls le présent rapport, le journal et un diagnostic reproductible ont été ajoutés ou complétés.

Les mesures portent sur le code local, y compris les ajouts récents d'attente et de changement de destination. Les anciens résultats du 4 décembre ne sont pas utilisés pour certifier ce nouvel état. Node local : 24.11.0, différent de la plage `>=24.22.1 <25` déclarée par le projet.

## Résultats exécutés

| Contrôle | Résultat et portée |
| --- | --- |
| `node scripts/check-release.cjs` | Code de sortie 0. TypeScript, ESLint en mode erreurs, frontière réseau, parité des sources natives, compatibilité URI/Metro et taille des sources passent. 1 519 sources, aucune au-dessus de 400 lignes. |
| Suite incluse dans ce contrôle | 4 613 tests recensés : **4 612 réussis, 0 échec, 1 ignoré**. Durée des tests : 327,9 s. Le test ignoré exige Ruby ; il doit être exécuté sur la chaîne macOS. Ce ne sont pas 4 612 essais physiques. |
| Crédit et catalogue connectés | **17 réussis, 0 échec**, 101,9 s. HTTP, JWT/DTO, PostgreSQL, consentement, contrats, remboursement synthétique, invalidation des listes et rendu du catalogue. Pas de transaction monétaire réelle. |
| Réservation connectée | **10 échecs**, dus au montage obsolète du service dans le test. La suite intégrée s'arrête sur cet échec, comme prévu. Voir le diagnostic ci-dessous. |
| Authentification connectée | Échec au premier scénario : colonne `user_phone_identities.blockedAt` absente du schéma temporaire. Pas de réussite du parcours OTP complet lors de cette passe. |
| Dépendances Expo, contrôle local hors ligne | `expo install --check` retourne 0, « Dependencies are up to date ». Ce contrôle de versions n'est ni un audit de vulnérabilités distant ni une compilation native. |
| `check-native-sources.cjs` et contrôle Gradle Crashlytics | Réussis. Parité des sources/configuration uniquement. |
| `validate-ios-toolchain.cjs --config-only` | Réussi pour les images EAS fixées ; pas d'archive iOS construite. |
| `validate-ios-crashlytics.cjs` | Échec : Pods Crashlytics et Didit attendus absents du lock local. |
| `validate-android-native.cjs --auto` | Non validé : aucun APK/AAB release local à inspecter. Ce n'est pas la détection d'un défaut dans un artefact. |
| Patch GPS Expo | Contrôle réussi : tampon natif limité à 64 échantillons. |
| Écho de jeton push simulé | Android : 1 lecture native, 0 conversion Expo. iOS : 1 lecture native, 2 conversions Expo, 1 callback ; aucune boucle jusqu'au plafond du diagnostic. |

L'exécution initiale PostgreSQL dans le bac à sable a échoué avant les scénarios : `could not create restricted token: error code 87`. L'exécution autorisée hors bac à sable a permis de démarrer les bases temporaires et de distinguer cette restriction locale des défauts de recette ci-dessous.

Traces locales : `.expo/audit-production-2026-12-05-release.log`, `-integration.log`, `-integration-unsandboxed.log`, `-commerce-integration.log`, `-auth-integration.log`, `-expo-versions.log` avec le même préfixe. Ces fichiers de travail ne remplacent pas une preuve de build ou de production.

## Points à traiter avant publication

### Priorité 1 Valider les dépendances natives iOS

Le contrôle de `ios/Podfile.lock` ne trouve pas les Pods Crashlytics attendus ni `SdkReactNative` et `DiditSDK/AutoDetection` compatibles avec Didit 4.9.1. La configuration JavaScript ne suffit donc pas à établir que le KYC et les diagnostics sont présents dans l'archive.

**Protection existante :** `scripts/validate-ios-crashlytics.cjs` refuse cet état ; `scripts/prepare-ios-native.cjs` exige l'outillage macOS. `services/diagnostics.ts` rend le rapporteur facultatif au démarrage : son indisponibilité ne doit pas empêcher l'interface de s'ouvrir, mais peut rendre les erreurs invisibles à la supervision.

**Action :** exécuter la préparation native sur macOS, résoudre les Pods et conserver le lock réellement généré ; construire l'archive release, tester le KYC, vérifier la remontée d'un diagnostic synthétique avec ses symboles. Ne pas modifier artificiellement le lock ni retirer le contrôle. Ce constat local ne prouve pas que l'IPA publiée possède le même défaut.

### Priorité 1 Réparer la recette de réservation sans neutraliser les services

`tests/helpers/bookingBackendFixture.cjs:78` construit directement `new BookingsService(...)` avec une ancienne liste d'arguments. Le service actuel requiert notamment `CreateBookingService` et `TypeOrmBookingCreationRepository` (`../zwanga-backend/src/bookings/bookings.service.ts:186`). À la création, `this.creation.execute` est appelé sans dépendance initialisée, provoquant le HTTP 500 observé dans les dix tests.

Le module applicatif déclare ces fournisseurs dans `bookings.module.ts`. L'échec prouve donc une recette désynchronisée, pas l'absence de fournisseur dans le serveur de production.

**Action :** construire le graphe réel des commandes et dépôts via l'injection Nest dans la recette, neutraliser uniquement les intégrations externes, puis relancer la suite. Conserver les assertions sur les autorisations, les prix et les notifications ; ne pas remplacer `create` par un résultat simulé pour faire passer les tests.

### Priorité 1 Appliquer les migrations requises dans la recette OTP

`tests/integration/authOtpLocal.cjs:65` applique les migrations d'identité téléphonique et de réservation des numéros supprimés, mais pas `1780000150000-AccountDeletionPhonePolicy.ts`. Or `../zwanga-backend/src/users/deleted-phone.policy.ts:23` lit désormais `blockedAt`, ajouté par cette migration. L'inscription échoue avant de valider le scénario OTP.

**Action :** mettre à jour le schéma jetable et sa séquence de migrations, puis retester inscription, connexion, réinitialisation, comptes bloqués/supprimés et rotation de session. Vérifier séparément l'ordre des migrations de livraison. Aucune conclusion sur l'état de la base de production : elle n'a pas été consultée.

### Priorité 2 Respecter la fermeture du devis en cours de calcul

Dans `hooks/destination-change/usePassengerDestinationChange.ts:119`, `closeDraft` efface le devis sans invalider la requête de calcul. Sa réponse tardive, encore considérée comme courante par `isCurrent`, recrée le devis dans `loadQuote`.

Le bouton « Garder ma destination » reste accessible pendant le calcul dans `features/destination-change/DestinationChangeQuoteSheet.tsx`. Reproduction : sélectionner un lieu, laisser le calcul en attente, fermer, puis livrer la réponse. Résultat : le devis fermé réapparaît. Aucun changement de destination n'est envoyé automatiquement.

**Diagnostic :** `node scripts/audits/probe-destination-quote-lifecycle.cjs`, utilisant le vrai hook via `hookHarness` et une réponse différée synthétique. Résultat : `closedBeforeResponse=true`, `reopenedAfterResponse=true`, `sentDestinationChange=false`.

**Action :** associer un identifiant à chaque calcul, l'invalider à la fermeture et ignorer la réponse devenue obsolète ; ajouter le test fermeture pendant requête, puis réouverture et nouveau calcul. Conserver l'exigence d'une confirmation explicite du prix.

### Priorité 2 Aligner les environnements de validation

Le poste utilise Node 24.11.0 alors que `package.json` demande `>=24.22.1 <25`. Les réussites locales restent utiles, mais ne certifient pas la version exigée. Le contrôle mobile vert n'exécute pas la recette HTTP/PostgreSQL : `check-release.cjs` découvre les `.test.js`, tandis que les intégrations `.test.cjs` ont leur propre commande.

**Action :** exécuter les deux contrôles dans la chaîne de livraison avec la version déclarée et conserver leurs résultats séparés. Faire échouer la livraison si la recette connectée n'est pas exécutée ou échoue. Ne pas interpréter le nombre de tests mobiles comme une couverture exhaustive des parcours backend.

## Protections contre les causes de crash et de blocage

| Zone | Protection vérifiée dans les sources | Risque résiduel ou mesure nécessaire |
| --- | --- | --- |
| Erreurs React | `components/AppErrorBoundary.tsx` affiche une récupération ; en release, le bouton remonte l'interface plutôt que d'appeler un redémarrage de développement. | Une frontière React n'intercepte pas les crashs natifs, les arrêts mémoire ou tous les traitements asynchrones. Tester une erreur de rendu et la récupération sur build release. |
| Sessions et réponses tardives | `baseApi.ts` et `tokenRefresh.ts` : version de session, refus des réponses d'un ancien compte, rafraîchissement partagé, une reprise après 401, temporisation des échecs. | Tester perte réseau au renouvellement, déconnexion pendant requête et retour au premier plan sur téléphone. |
| Délais réseau | Lectures 20 s ; mutations critiques 60 s ; réconciliation distincte d'une relance aveugle. | Un délai expiré ne prouve pas l'absence d'enregistrement serveur. Conserver les protections de consentement et de double paiement. |
| Confirmations hors ligne | `rideOutboxEngine.ts` : écriture durable avant acquittement, clés d'événement, ordre par réservation, deux envois concurrents maximum, file limitée à 100 événements, séparation par compte. | Mesurer stockage lent ou plein, arrêt du processus et reconnexion. Ne jamais présenter « enregistré localement » comme « confirmé serveur ». |
| Données hors ligne | Snapshots séparés par compte, six maximum, taille bornée, durée 72 h ; refus définitifs 401/403/404/410 non masqués par le cache. | Un snapshot n'est pas une position temps réel ; poursuivre les essais après révocation et fin de course. |
| GPS et sockets | Tampon GPS natif 64, lot JavaScript 10 ; positions socket validées, lots limités à 256 ; reconnexion par séries de cinq avec délai et aléa. | Android économie d'énergie, révocation d'autorisation, iOS en veille et changement Wi-Fi/mobile exigent des essais physiques. |
| Cartes | `routeApi.ts` : cache borné à 64 ; `safePolyline.ts` limite la chaîne à 100 000 caractères, le décodage à 10 000 points et les aperçus à 512 ; validation des coordonnées. | La mémoire du moteur natif et la fluidité des gestes ne se déduisent pas du benchmark JavaScript. |
| Audio Android | Préparation asynchrone, service non redémarré automatiquement (`START_NOT_STICKY`), fin bornée et exceptions de démarrage gérées ; retrait ciblé des services audio Expo inutilisés. | Inspecter le manifeste final puis tester redémarrage, téléphone verrouillé, interruption par appel et refus des permissions. |
| Notifications iOS | Nouveau traitement sérialisé/dédupliqué de l'APNs, réutilisation du jeton natif, délai et résultats obsolètes ignorés. | Diagnostic simulé réussi ; rotation APNs, réseau absent et changement de compte restent à tester sur archive physique. |
| Photos et longues listes | Photo de profil réduite à 1 024 pixels sur le plus grand côté, ressources du manipulateur libérées ; liste de discussion virtualisée et fenêtres bornées. | Tester des photos très grandes sur appareil à faible mémoire : réduire l'image finale ne garantit pas une faible allocation lors du décodage initial. |

Android interdit notamment le lancement d'un service de lecture média depuis `BOOT_COMPLETED` pour les applications ciblant Android 15 ou ultérieur. Il faut contrôler le manifeste et les chemins du binaire final, pas seulement la présence d'un plugin dans le dépôt. [Documentation Android](https://developer.android.com/about/versions/15/changes/foreground-service-types)

Les appels système de notification restent en partie sous `NativeRideDelivery.LOCK` dans `RideCardDelivery.java`, y compris un chemin rappelé sur le thread principal. C'est un point à profiler sous charge et sous contention, pas un ANR démontré. Les attentes explicites observées ont déjà été déplacées hors du verrou sur un worker. Une éventuelle extraction supplémentaire des appels système doit préserver la vérification d'identité et éviter de publier une alerte après déconnexion.

## Performance mesurée et limites

`node scripts/benchmark-driver-route.cjs` sur une trace synthétique de 8 000 points et 500 positions : ancien calcul **1 287 ms**, indexation comprise **12 ms** ; projections de segments **7 999 000 contre 18 992**. Ce résultat valide un gain algorithmique sur Node, pas un débit d'images, une température ou une autonomie sur téléphone.

L'audit ne dispose pas de mesure native de mémoire maximale, de temps de démarrage p95, de saccades, de consommation GPS ou de durée des appels Binder. Avant publication, relever ces mesures sur un appareil Android peu puissant et un iPhone représentatif, dans un build release et après une course de 30 à 60 minutes. Comparer à une version de référence sur les mêmes appareils et conditions ; aucun seuil de consommation n'est présenté ici comme déjà atteint.

## Hypothèses examinées et écartées

- **Devis envoyé à l'ancienne réservation :** reproduit uniquement en réutilisant directement le hook sans remontage. L'écran réel utilise `key={model.data.bookingId}` sur son panneau (`app/booking/navigate/[id].tsx:127`) ; ce défaut n'est donc pas démontré dans le parcours actuel. Un contrôle d'identité du devis dans le hook reste une amélioration défensive utile si celui-ci est réutilisé.
- **Cache itinéraire non borné :** le code historique `utils/routeHelpers.ts` en contient un, mais ses fonctions de requête n'ont pas d'appelant applicatif trouvé ; les appels actifs passent par `utils/routeApi.ts`, borné. À simplifier pour éviter une réutilisation future, pas une fuite mémoire active démontrée.
- **Logs répétés de tâche déjà enregistrée :** deux chemins appellent l'enregistrement (`NotificationHandler` et `usePushRegistration`). Le contrôle de tâche existante empêche un réenregistrement séquentiel ; les logs seuls ne prouvent pas plusieurs tâches natives. Un appel partagé en cours et des logs réservés au diagnostic réduiraient le bruit et la concurrence.

## Vérifications physiques indispensables

1. Construire les archives release avec leurs dépendances résolues, contrôler le manifeste Android, exécuter le test Ruby sur macOS et confirmer la symbolication des rapports.
2. Démarrer à froid et à chaud, avec session expirée, stockage lent, absence de réseau, grande police et permissions refusées. L'utilisateur doit pouvoir réessayer sans écran bloqué.
3. Répéter carte, sélecteur d'adresse, ouverture/fermeture de modales, profil et galerie ; observer la mémoire après plusieurs cycles et après retour à l'accueil.
4. Effectuer un trajet avec plusieurs passagers, confirmations, changement de destination et arrêt temporaire ; couper puis rétablir le réseau pendant chaque mutation importante. Vérifier la réconciliation et l'absence de doublons.
5. Verrouiller le téléphone, passer un appel, changer de réseau, activer l'économie d'énergie et révoquer la localisation pendant le suivi. Contrôler les positions serveur et la voix, pas seulement les icônes de permission.
6. Vérifier les alertes Android après redémarrage et sous restrictions système, puis les événements APNs et les retours au premier plan iOS. Aucun lancement intempestif ne doit être conclu corrigé sans reproduction de ce scénario.
7. Exploiter les rapports Crashlytics/Android Vitals et les données de blocage Xcode par version et appareil. Les traces de blocage et les outils de performance Apple permettent d'identifier le travail qui immobilise le thread principal. [Documentation Apple](https://developer.apple.com/documentation/xcode/analyzing-responsiveness-issues-in-your-shipping-app)

## Ordre de traitement conseillé

Réparer les deux recettes connectées et le cycle de vie du devis ; aligner Node ; résoudre et vérifier les Pods iOS ; exécuter les contrôles d'artefacts et la matrice physique. Ensuite seulement, décider de la publication à partir des résultats, puis surveiller une diffusion progressive. Les contrôles existants doivent rester bloquants : ne pas masquer une migration manquante, ignorer une suite en échec ou retirer une validation native.
