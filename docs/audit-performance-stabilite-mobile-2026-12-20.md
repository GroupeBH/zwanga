# Audit de performance et de stabilité mobile du 20 décembre 2026

## Avis pour la mise à jour

**Reporter la validation de la version de production.** Les deux bundles Hermes ont passé le contrôle d’intégrité. La vérification iOS échoue sur le verrouillage CocoaPods disponible et trois tests bloquent la publication. Les simulations révèlent aussi trois problèmes de suivi GPS et quatre exceptions de rendu du catalogue. Aucun binaire de distribution n’a pu être exécuté ici.

Le résultat concerne le projet mobile Zwanga, avec ses modifications locales, sur la base de `0249b9c`. La configuration JavaScript indique `1.0.20`. EAS gère les numéros de build à distance et les incrémente en production (`app.config.js` ligne 57, `eas.json` lignes 3 et 48). Il faut relier chaque incident à son numéro de build avant de l’attribuer à cette version.

| Priorité | Risque et niveau de preuve | Action de validation |
| --- | --- | --- |
| 1 | iOS. Échec du contrôle des dépendances natives et incertitude sur la remontée des crashs. | Résoudre les pods sur macOS, vérifier l’archive et la symbolication d’un incident de test. |
| 1 | Les trois tests de référence API échouent sur douze déclarations supprimées. | Valider leur retrait avec le contrat serveur et corriger les références ciblées de la section 6. |
| 1 | iOS et Android. Suivi figé ou qui tarde à démarrer, reproduit en JavaScript sous conditions simulées. | Corriger les trois scénarios GPS, puis les rejouer avec une course en cours et après verrouillage de l’écran. |
| 1 | Android. Trois démarrages sans réponse dans les journaux d’un ancien client de développement. | Reproduire le réveil après redémarrage sur le candidat signé et examiner le thread principal. |
| 2 | iOS et Android. Quatre exceptions JavaScript au rendu de la fiche produit avec des données incomplètes. | Rejeter les réponses inexploitables et conserver une action de nouvelle tentative dans l’écran. |
| 2 | iOS. Pression mémoire possible pendant l’import de grandes photos, activité GPS soutenue et régime thermique inconnu si le pont manque. | Profiler séparément les photos, l’accueil et la navigation avec Instruments. |

## 1. Vérification iOS

`node scripts/validate-ios-toolchain.cjs --config-only` accepte la configuration EAS. `node scripts/validate-ios-crashlytics.cjs` termine avec le code 1. Les versions résolues de `RNFBCrashlytics`, `FirebaseCrashlytics`, `SdkReactNative`, `DiditSDK/AutoDetection`, `ZwangaEnergy` et `ExpoImageManipulator` sont absentes du `ios/Podfile.lock` local. La phase de configuration Crashlytics est présente dans le projet Xcode. La réception effective des rapports et des symboles reste inconnue.

Le `Podfile` déclare le pont thermique et la variante Didit 4.9.1 (lignes 25 à 38). Une déclaration et une résolution CocoaPods sont deux étapes distinctes. Le hook de construction EAS invoque le validateur iOS (`package.json` ligne 13). Son résultat doit être revérifié sur les fichiers générés après installation des pods.

### Écarts supplémentaires détectés

La nouvelle commande `node scripts/audits/compare-ios-pods.cjs` interroge les outils locaux d’autolinking Expo et React Native, puis examine les versions de la section `PODS`. **10 des 65 noms distincts candidats** ne figurent pas dans le verrouillage. Le recoupement inclut des modules déjà signalés par le validateur. Les pods manuels et transitifs ne sont pas tous découverts par autolinking. Aucun de ces chiffres ne décrit directement l’archive du Store.

| Modules absents du verrouillage | Parcours et conséquences si le binaire présente le même écart |
| --- | --- |
| `ExpoClipboard`, `ExpoSharing` | Import statique dans `components/auth/OtpCodeInput.tsx` ligne 3 et `hooks/payment-history/usePaymentReceiptDownload.ts` ligne 8. Le code installé appelle `requireNativeModule` dans `ExpoClipboard.ts` et `ExpoSharing.ts`. Le chargement du module peut lever une exception avant tout collage de code ou partage de reçu. Tester l’inscription, la récupération du PIN et l’historique. |
| `RNSVG` | Dessin du chargement de navigation, illustrations des documents et QR. Vérifier le rendu de `components/home/HomeRideLoaderVisual.tsx`, `features/pro-services/DocumentIllustration.tsx` et `app/professional-card.tsx` sur iPhone. |
| `SdkReactNative`, `ExpoImageManipulator` | Vérification d’identité et préparation de pièces. Les imports dynamiques sont protégés par les appelants (`hooks/useDiditKycFlow.ts` lignes 160–181, `features/pro-services/SignedDocumentRequest.tsx` lignes 90–101). Une fonction peut être indisponible malgré un démarrage normal. |
| `RNFBCrashlytics`, `RNFBMessaging` | `services/diagnostics.ts` lignes 10–19 désactive discrètement le rapporteur indisponible. L’utilisation de la messagerie Firebase iOS dépend aussi de son activation et de la présence native (`services/iosFirebaseMessaging.ts` lignes 7–16). |
| `ExpoNetwork`, `ExpoStoreReview`, `react-native-chottulink-sdk` | Observation réseau, avis et liens de parrainage. Tester la reconnexion et le chargement différé. Le suivi de l’état de l’application reste disponible en cas d’échec du chargement réseau (`services/nativeQueryListeners.ts` lignes 40–50). |

Cinq versions diffèrent également entre le fichier de verrouillage et les paquets locaux. Ce rapprochement est indicatif car le numéro de version d’un paquet et celui de son pod peuvent différer.

| Pod | Verrouillage | Paquet local |
| --- | --- | --- |
| Expo | 54.0.35 | 54.0.38 |
| ExpoAdapterGoogleSignIn | 16.1.2 | 16.1.4 |
| ExpoAsset | 12.0.13 | 12.0.14 |
| EXConstants | 18.0.13 | 18.0.14 |
| ExpoFileSystem | 19.0.23 | 19.0.24 |

**Avant diffusion**, exécuter `npm run prepare:ios-native` sur macOS avec la chaîne de compilation ciblée, relire le verrouillage produit, relancer les deux contrôles et comparer les résultats à une archive signée. Conserver la résolution générée par CocoaPods. Vérifier le chemin d’initialisation de Firebase dans `ios/zwanga/AppDelegate.swift` ligne 31, le chargement du bundle, les autorisations et le rendu des composants à froid. Un nouvel export JavaScript seul ne peut ajouter un module natif à une application déjà installée.

## 2. Trois interruptions du GPS reproduites hors appareil

La sonde `scripts/audits/probe-mobile-performance.cjs` exécute les modules TypeScript du projet. Elle remplace le système, les capteurs et le temps par des entrées contrôlées. Le premier scénario utilise le hook conducteur. Les deux autres utilisent l’abonnement commun du conducteur, du passager et du coordinateur de course.

| Déclencheur simulé | Observation et périmètre | Correction proposée |
| --- | --- | --- |
| Le droit de premier plan est accordé. La lecture du droit d’arrière-plan tarde 60 s. | Zéro abonnement et zéro dialogue dans le hook de navigation à 60 s. Un abonnement dès résolution de la lecture. `hooks/driver-navigation/useDriverLocationTracking.ts` lignes 67, 88, 116 et 143. Le coordinateur global a sa propre séquence. | Démarrer le suivi visible dès que le droit de premier plan et le service GPS sont confirmés. Borner les lectures techniques avec le mécanisme de 8 s existant. Laisser le temps nécessaire à la personne pour répondre à la demande système. Ignorer les retours après départ de l’écran. |
| Pas de position en cache, tâche native silencieuse et abonnement de secours créé sans aucun point. | Après 120 s, une seule inscription active, zéro point et aucune relance. Le retour d’une position de la tâche native libère le secours et livre un point. `services/rideLocationStream.ts` lignes 54–83, `services/rideLocationBootstrap.ts` lignes 16–35. | Surveiller l’âge du dernier point exploitable en plus de l’existence de l’abonnement. Indiquer la perte du signal. Appliquer une reprise limitée, espacée, avec arrêt de l’ancien abonnement et sans rouvrir les réglages. Tester aussi une immobilité légitime. |
| Le premier point de secours porte une date avancée de 5 min. Ensuite la tâche native envoie un point valide par seconde. | Le premier point est livré. **0 des 60 suivants** atteignent le consommateur. Après dépassement de l’heure future, la livraison reprend. `services/rideLocationBootstrap.ts` lignes 17–24 mémorise la date sans rejeter les dates futures. Le filtre de `services/rideLocationStream.ts` lignes 88–97 ne couvre pas le rappel de secours des lignes 66–68. | Contrôler coordonnées et horodatage avant de faire avancer la date mémorisée. Harmoniser les filtres des sources et tester une correction de l’horloge. Exiger qu’un premier point aberrant laisse passer le prochain point valide, sans accepter de positions anciennes. |

Ces scénarios peuvent donner l’impression que la carte est figée. Ils n’établissent ni une saturation du thread principal ni la perte de toutes les positions côté serveur. Les dates futures sont également acceptées dans `features/driver-navigation/navigationBooking.ts` lignes 68–81 et 109–122. Le filtre plus strict de `utils/navigation/coordinateModel.ts` lignes 152–161 offre un point de comparaison. Pour les droits, examiner aussi `services/driverBackgroundLocationTask.ts` lignes 210–249, `services/passengerBackgroundLocationTask.ts` lignes 312–322 et `components/ActiveRideLocationCoordinator.tsx` lignes 207–218.

## 3. Démarrages Android sans réponse

**Mesure sur émulateur, en lecture seule.** L’appareil virtuel Android API 36 x86_64 utilise des pages de 4 Kio. Le paquet Zwanga installé est un client de développement `1.0.18` (176), installé avant les dernières modifications. Aucune réinstallation, réinitialisation, interaction avec un compte ou ouverture manuelle de l’application pendant cette mesure.

`dumpsys activity exit-info`, les événements `am_proc_start` et les rapports système `data_app_anr` concordent sur trois arrêts du 20 décembre, en arrière-plan, avec le motif `failed to complete startup`. Les horaires sont ceux de l’émulateur en UTC. Le système était très chargé pendant les compilations sur l’hôte.

| Arrêt UTC | Origine du lancement | CPU total de l’émulateur dans la fenêtre du rapport | Thread principal capturé |
| --- | --- | --- | --- |
| 05 h 27 min 45 s | `TaskBroadcastReceiver` d’Expo | 97 % | Pas de pile principale exploitable pour cet arrêt |
| 05 h 28 min 29 s | `RebootBroadcastReceiver` de Notifee | 95 % | ART dans `DexFileVerifier` et `openDexFileNative` pendant le chargement des classes |
| 05 h 28 min 59 s | `RebootBroadcastReceiver` de Notifee | 94 % | `FirebaseInitProvider` en cours d’initialisation des composants Firebase Sessions |

Le pourcentage concerne toute la machine Android virtuelle. Les piles montrent les opérations en cours à l’instant de capture. Elles ne prouvent pas que Firebase, Expo ou Notifee sont à l’origine du dépassement. Les deux piles exploitables se situent avant le rendu de la première route React. Le processus suivant, lancé via `NotificationAlarmReceiver`, était vivant lors du relevé, sans vue attachée. La mémoire mesurée alors (PSS 133 253 Kio) ne représente pas la consommation d’un trajet. Aucun échantillon de fluidité d’écran exploitable.

**Prochain test.** Sur le binaire de distribution, comparer un lancement normal, un réveil de tâche et un redémarrage avec notifications programmées. Refaire les mesures sur hôte au repos puis en charge, et sur Android ARM64 physique. Tracer les étapes avant `Application.onCreate`, l’initialisation des fournisseurs, le premier rendu et l’entrée interactive. Préserver les enregistrements de tâches en tête de `index.ts` et la collecte des erreurs. Une suppression aveugle des récepteurs ferait perdre des alertes.

## 4. Exception au rendu d’un produit

`app/services/catalogue/[id].tsx` monte `features/pro-services/CommerceProductScreen.tsx`. `store/api/commerceApi.ts` lignes 10–12 fournit les types du produit et du devis sans validation spécifique de la structure à la réception. La sonde exécute la vraie fonction de rendu avec des dépendances isolées et un devis en chargement. Le produit témoin donne un rendu. Les quatre variantes suivantes lèvent chacune un `TypeError`.

| Réponse synthétique | Lecture qui échoue |
| --- | --- |
| `prices` absent | `p.prices.plans` ligne 24 |
| `prices.plans` absent | lecture de l’élément zéro ligne 24 |
| `details.requiredEvidence` absent | lecture de `length` ligne 108 |
| `details.requiredEvidence` contenant une entrée nulle | appel à `replace` ligne 109 |

Un écart de contrat API peut ainsi interrompre l’écran avant toute action de l’utilisateur. `components/AppErrorBoundary.tsx` peut intercepter une exception de rendu et afficher son écran de récupération. La sonde ne démontre ni un arrêt du processus natif ni l’existence de ces réponses en production.

**Correction proposée.** Vérifier le produit et le devis à la réception, y compris les échéances lues ligne 93. En cas de données incomplètes, afficher une indisponibilité locale avec nouvelle tentative, désactiver l’envoi et conserver le refus tant que le devis manque. Ne jamais inventer un tarif ni supprimer une exigence documentaire par défaut. Ajouter des tests de non-régression pour les quatre entrées.

## 5. Énergie, mémoire et cartes sur iPhone et iPad

### Localisation active et température

- `services/background/driverGpsProfile.ts` lignes 51–58 et `services/background/passengerGpsProfile.ts` lignes 86–96 demandent une précision élevée en trajet, une distance minimale de zéro mètre et l’absence de pause automatique. L’attente passager passe en précision équilibrée. La fenêtre de préparation peut commencer deux heures avant le départ (`constants/rideProgress.ts` lignes 9–19).
- Dans la version installée d’Expo Location, `ios/TaskConsumers/EXLocationTaskConsumer.m` lignes 143–161 autorise immédiatement la livraison des positions quand l’app est active. Le délai différé de 2 s ne limite alors pas les rappels. Une cadence configurée à 8 s ne permet pas de déduire la cadence réelle de l’iPhone. Les mesures GPS, les calculs d’affichage et les envois réseau ont des cadences distinctes.
- La découverte de conducteurs filtre déjà le traitement iOS sur 15 s (`services/nearbyDriverLocation.ts` lignes 213–217). Le suivi conducteur traite les informations de sécurité avant de limiter les mises à jour de carte (`features/driver-navigation/driverLocationListener.ts` lignes 92–136). Conserver cette séparation.
- Sans `ZwangaEnergy`, `services/deviceEnergy.ts` lignes 8–24 conserve l’état initial inconnu. `services/energyPolicy.ts` lignes 14–22 n’applique alors aucune réduction thermique dynamique. En état critique, la politique prévoit la suspension de la découverte facultative, des mouvements réduits et une carte de navigation espacée à 4 s quand la situation le permet. `features/driver-navigation/rideDisplayEnergy.ts` lignes 8–15 maintient 2 s près d’un arrêt ou avec un GPS incertain. Ce choix protège les avertissements de proximité.

**Mesure à réaliser.** Comparer le nombre de rappels natifs, les points acceptés, les mises à jour de carte, les requêtes, la charge CPU et l’état thermique sur les mêmes étapes de trajet. Vérifier qu’à la fin de la course seuls les services encore justifiés restent actifs. Éviter de ralentir globalement les positions nécessaires à l’embarquement, à l’arrivée et à l’alerte de paiement.

### Photos haute définition

La galerie de profil (`features/profile/profilePhotoRecovery.ts` lignes 16–20) utilise une qualité de 0,65 et la fiche produit (`features/pro-services/CommerceProductScreen.tsx` lignes 35–45) de 0,8. Dans `expo-image-picker/ios/MediaHandler.swift` lignes 123–128 et 175–192, ces options empêchent la copie directe d’un fichier de la galerie. Le traitement peut créer des données originales, une `UIImage` et une nouvelle représentation encodée. Le contrôle des 5 Mio du produit intervient après le retour du sélecteur.

Une image hypothétique de 8 064 × 6 048 pixels à quatre octets par pixel représente environ **186 Mio** pour une seule surface entièrement décodée. C’est un ordre de grandeur théorique. La mémoire maximale réelle et une éventuelle terminaison par iOS demeurent à mesurer.

Le parcours de pièce documentaire limite déjà la préparation à 1 800 pixels et le fichier à 2 Mio, avec libération des ressources (`features/pro-services/documentPhoto.ts` lignes 12–45). Évaluer la même stratégie de décodage réduit pour le profil et les achats, avec gestion de l’orientation, des formats, de l’annulation et de la lisibilité. Sur iOS, vérifier le chemin de copie du sélecteur et le pic du décodeur. Sur Android, inclure la recréation d’activité après sélection.

### Géométrie du trajet

Mesures locales sur Node 24.22.1 sous Windows. Cinq exécutions, dix positions de chauffe par variante, puis soixante positions. Les médianes portent sur le **lot de 60 calculs**, sans React Native, GPS, réseau ou dessin Google Maps. La suite de tests tournait en parallèle. Les durées varient avec l’hôte et n’indiquent pas le temps d’une image sur iPhone.

| Parcours et nombre de points | Médiane par lot | Min. à max. |
| --- | ---: | ---: |
| Passager iOS, 180 | 7,57 ms | 4,28 à 17,49 ms |
| Conducteur, 200 | 14,00 ms | 12,69 à 32,93 ms |
| Passager Android, 250 | 14,20 ms | 3,77 à 28,42 ms |

Les limites pour le tracé décodé proviennent de `hooks/driver-navigation/useDriverRouteFormatting.ts` lignes 7–10 et `features/passenger-navigation/navigationModel.ts` lignes 7 et 37–38. Le test compare aussi les deux calculs à taille égale et obtient les mêmes distances à moins d’un centimètre sur les cas simulés.

Un test de charge séparé utilise directement 5 000 points, au-delà de ces plafonds d’affichage. Sur 120 positions, `utils/navigation/routeAnalysis.ts` réutilise l’index avec un même tableau (1 construction, 2 656 segments examinés). Une copie par position provoque 120 constructions et 57 763 examens. Ce contre-exemple mesure l’intérêt de garder une référence stable, sans démontrer que l’application recopie systématiquement la route.

Le calcul conducteur (`hooks/driver-navigation/useDriverNavigationPresentation.ts` lignes 77–143) refiltre la géométrie et recalcule les projections. Le passager réutilise un index. `utils/navigation/routeProgress.ts` lignes 223–243 reconstruit la partie restante et recalcule sa distance. Il vaut mieux profiler les appels à la carte avant d’optimiser ces calculs. Ne pas diminuer la précision du tracé détaillé qui sert à vérifier la distance de réservation.

## 6. Contrôles réalisés et limites

| Contrôle | Résultat local |
| --- | --- |
| `node scripts/check-release.cjs` | Échec de la suite de régression. Sur 5 026 tests, 5 022 réussites, 3 échecs et 1 test Ruby ignoré faute d’interpréteur. TypeScript, ESLint, contrôles de compatibilité, cohérence des sources natives, frontière réseau et taille des sources validés (1 603 fichiers, aucun au-dessus de 400 lignes). |
| `node --test scripts/audits/probe-mobile-performance.cjs` | Six scénarios exécutés cinq fois. Les assertions contrôlent les témoins, la reprise ou la cohérence des distances. Les observations signalent les anomalies même si la sonde termine avec succès. |
| Contrôles ciblés | ESLint passe sur les deux nouveaux scripts. `probe-release-resilience.cjs` ne reproduit plus les anciennes exceptions du contrat et de la note, et rejette un tarif invalide. `probe-destination-quote-lifecycle.cjs` confirme qu’une réponse tardive ne rouvre pas le devis fermé. |
| `expo export --platform ios --platform android --dump-assetmap --max-workers 2 --clear` | Export hors ligne réussi avec un cache de travail neuf. 3 695 modules et 13 136 154 octets de bytecode sur iOS. 3 693 modules et 13 165 590 octets sur Android. En-tête Hermes 96, longueur et empreinte finale cohérents pour les deux fichiers. |
| Ressources de l’export | 90 chemins de ressources distincts par plateforme. 6 582 755 octets sur iOS et 5 302 806 sur Android. Sur 81 images matricielles inspectées, la plus grande fait 1 254 × 1 254 pixels. Ces données excluent les téléchargements et les photos des utilisateurs. |
| Compilation et diagnostic natifs | Configuration Gradle Crashlytics valide. Aucun APK ou AAB de production trouvé par `node scripts/validate-android-native.cjs --auto`. Un ancien APK local de développement du 8 décembre passe le contrôle ELF pour sa seule architecture `armeabi-v7a`. Aucune validation de l’ARM64 de distribution, des pages de 16 Kio ou d’une archive iOS. |

### Cause des trois échecs de régression

La commande `node --test tests/sourceExtractions.test.js` reproduit les trois échecs sur sept tests. La comparaison porte sur le code des déclarations RTK Query, sans requête HTTP. Le hook EAS de post-installation appelle le contrôle de publication.

| Interface | Déclarations présentes et conformes | Références restantes sans déclaration |
| --- | ---: | --- |
| `tripApi` | 27 | `bookTrip` |
| `bookingApi` | 31 | Aucune |
| `tripRequestApi` | 19 | Aucune |
| `safetyApi` | 13 | 10 opérations de l’ancienne famille `/safety/trip-security/*` |
| `userApi` | 22 | `getUserById` |

Les 112 déclarations restantes ont les empreintes attendues, sans ajout ni modification. Les douze écarts correspondent à des retraits documentés dans le [journal du 18 décembre](CHANGEMENTS_TECHNIQUES.md) et dans [l’audit des interactions](audit-interactions-mobile-backend-admin-2026-12-18.md). La recherche locale n’a trouvé aucun appel actif à ces anciennes opérations. Le détail du trajet utilise `useCreateBookingMutation`, les profils utilisent `useGetPublicUserInfoQuery` et les définitions d’alertes restent présentes. Cette analyse statique ne valide pas le serveur déployé.

Après confirmation des retraits, retirer uniquement ces douze entrées de `tests/fixtures/sourceExtractions.json`, mettre à jour les deux anciennes mentions dans `store/api/README.md`, puis rejouer le test ciblé et le contrôle complet. Les références et le code métier restent inchangés durant cet audit.

**Démarrage et reprise.** Le chargement initial dispose déjà d’un délai de 8 s et d’une possibilité de réessayer (`hooks/auth/useAuthBootstrap.ts`, `components/ReduxProvider.tsx`). Une opération native d’accès au stockage qui ne se termine jamais reste partagée entre les tentatives. Tester le redémarrage avant le premier déverrouillage et la reprise après déverrouillage. Conserver la protection contre les restaurations concurrentes. Les lectures d’entrée dans une course ont un délai de 25 s (`services/entryRecovery.ts`, `constants/network.ts`). La perception de blocage peut précéder ces échéances.

**Périmètre.** Inspection locale et simulations uniquement, complétées par la consultation des historiques système de l’émulateur Android. Pas d’exécution sur appareil physique, pas de session Xcode, pas de consultation des rapports de production, pas de modification d’un compte, d’une base ou d’une configuration native. Aucun déploiement, paiement ou envoi réel. Le temps de fabrication des bundles sur le poste ne mesure pas le démarrage de l’application.

## 7. Protocole de validation native proposé

| Essai sur le même candidat de distribution | Mesures et résultat recherché |
| --- | --- |
| iPhone à mémoire limitée, iPhone récent et iPad. Démarrage à froid, session expirée, code de vérification, retour depuis la caméra, partage de reçu en portrait et paysage. | Comparer le temps jusqu’au premier écran utilisable, les blocages du thread principal, les erreurs de module et les rapports de fermeture. Confirmer que chaque erreur récupérable garde une action de retour. |
| Accueil pendant 10 min puis navigation pendant 30 min avec prise en charge, arrêt, changement de destination, dépose et retour à l’accueil. Répéter en mode économie d’énergie. | Avec Instruments, relever CPU, allocations, mémoire résidente, pics, état thermique, positions reçues et animations. Comparer avec la version précédente sur le même appareil, luminosité et état de charge comparables. Contrôler aussi les cinq minutes après la fin de course. |
| GPS coupé puis réactivé, point futur, signal intermittent, retour d’arrière-plan, permission de fond refusée, réseau lent puis hors ligne. | Vérifier la reprise du marqueur sur une position valide, l’absence de double abonnement ou de boucle de demande de permission et la conservation du bon état de course. Ne pas déclencher de paiement réel. |
| Photos HEIC et JPEG haute définition. Dix sélections et annulations successives dans le profil, les produits et les documents. | Mesurer le pic et la mémoire après retour au repos. Rechercher les terminaisons mémoire iOS, les erreurs de décodage Android et une éventuelle hausse persistante. |
| Android ARM64 physique et environnement 16 Kio. Lancement à froid, redémarrage, réveil de notification de test, rotation et retour après destruction du processus. | Contrôler l’AAB et les APK générés, puis relever les temps du thread principal, les événements ANR et les arrêts de processus. Comparer les piles aux trois observations d’émulateur. |
| Suivi post-distribution limité aux testeurs | Associer version, build, modèle et OS aux rapports symboliqués. Vérifier les incidents iOS, les ANR et les fermetures Android dans les consoles de diagnostic. Exclure coordonnées, pièces, identifiants personnels et jetons des traces. |

Les deux scripts d’audit sont autonomes. Ils n’entrent pas dans le code livré à l’utilisateur et ne changent pas les contrôles de publication. Les correctifs proposés restent à implémenter après cet audit.
