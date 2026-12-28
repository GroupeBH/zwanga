# Audit mobile de production du 28 décembre 2026

> Les résultats ci-dessous décrivent la version avant correction. Les [correctifs du 28 décembre et leurs vérifications](CHANGEMENTS_TECHNIQUES.md#2026-12-28--correctifs-de-stabilité-mobile-après-audit) sont consignés dans le journal. Le contrôle de livraison local passe désormais. La validation des binaires iOS et Android reste ouverte.

**Décision recommandée — différer la publication.** Le contrôle de livraison échoue, le verrouillage iOS local est incomplet et trois défauts de fiabilité sont reproductibles en simulation. La carte Google sur iOS présente aussi un risque d’exception native à traiter en priorité. Aucun nouveau crash natif observé dans cette passe. La fréquence des incidents en production reste inconnue.

## Périmètre et méthode

État local de Zwanga 1.0.21, Expo 54, React Native 0.81.5, react-native-maps 1.20.1 et expo-location 19.0.8. Les vérifications incluent les modifications en cours dans la copie de travail. Elles ne caractérisent pas un numéro de build distribué. Windows, Node 24.11.0. Le projet et EAS production ciblent 24.22.1. Refaire les contrôles avec cette version avant livraison.

Revue du démarrage et des diagnostics, des cartes et suivis GPS, des alertes Android, de la navigation multi-passagers, du parcours documentaire et des contrôles de livraison. Les tests ont utilisé des données synthétiques et des interfaces natives simulées. Aucun appel aux services de production, envoi réel, signature, paiement, modification fonctionnelle ou déploiement. Aucun relevé de température, de mémoire native, de fluidité sur écran, de Crashlytics ou de statistiques des stores dans cette passe.

## À traiter avant la livraison

### 1. iOS — insertion de repères et de tracés Google Maps

**Risque de fermeture native, identifié dans les sources.** Le journal du 26 décembre rattache un précédent crash TestFlight à Apple Maps. Le contrôle de `scripts/patch-ios-map-insertion.cjs` réussit pour `AirMaps/AIRMap.m`. Il vérifie la vue reçue et borne l’indice. L’accueil conserve aussi l’ordre des repères visibles dans `components/home/HomeMap.tsx`.

Le fournisseur Google compilé par `ios/Podfile:59` a une autre implémentation. Dans `node_modules/react-native-maps/ios/AirGoogleMaps/AIRGoogleMap.m:191`, le tableau reçoit directement la vue et l’indice sans ces deux protections. Le montage différé dans `RCTLegacyViewManagerInteropComponentView.mm:246–255` peut transmettre une vue issue de `contentView` et l’indice enregistré auparavant. Une vue absente ou un indice dépassant la taille du tableau peut entraîner une exception Objective-C. La barrière React de `app/_layout.tsx` ne gère pas une telle exception.

Quatre usages explicites sont à vérifier sur iOS, en particulier `features/driver-navigation/DriverNavigationMap.tsx:37` lors d’un changement d’étape. Les autres se trouvent dans `features/request-detail/CollapsibleRouteMap.tsx:133`, `components/trip-request/HomeRequestMap.tsx:17` et `components/trip-request/RequestRoutePreview.tsx:74`. Aucune pile d’exception Google Maps n’a été recueillie.

**Action proposée.** Vérifier la vue avant toute modification de collection, borner l’insertion et contrôler la cohérence du retrait des objets Google Maps. Étendre le contrôle après installation à ce fournisseur ou valider une version compatible qui le corrige. Reconstruire le binaire. Sur iPhone et iPad, alterner navigation, retour, arrivée tardive du GPS et ajout ou retrait de passagers pendant un recalcul. Vérifier aussi la sélection du bon passager après chaque changement.

### 2. iOS et Android — accumulation de rappels après refus GPS

**Défaut reproduit.** La fonction `watchPositionAsync` de `expo-location/build/Location.js:73–80` enregistre le rappel avant d’attendre la réponse native. Si cette réponse est un rejet, l’appelant ne reçoit aucun objet permettant de se désinscrire. Le code installé ne retire pas le rappel dans cette branche. Les refus sont prévus dans `expo-location/ios/LocationModule.swift:55–56` et `expo-location/android/src/main/java/expo/modules/location/LocationModule.kt:169–190`. Le suivi de secours de `services/rideLocationStream.ts:96–116` réessaie après 15 secondes, au prochain passage du minuteur.

| Scénario simulé sur 600 secondes | Tentatives | Retraits | Rappels JS conservés après fermeture |
| --- | ---: | ---: | ---: |
| Inscription acceptée, aucun signal | 3 | 3 | 0 |
| Inscription toujours refusée | 38 | 0 | 38 |

Résultats identiques avec les deux indicateurs de plateforme. La sonde charge le JavaScript Expo réellement installé et le suivi Zwanga. Elle remplace le pont natif et l’horloge. Elle compte des références JS, sans mesurer des octets ni démontrer que 38 capteurs tournent. Sur une longue session, les références et les nouvelles tentatives peuvent accroître la charge et la mémoire.

**Action proposée.** Nettoyer les rappels de position et d’erreur en cas de rejet, y compris dans les autres usages de `watchPositionAsync`. Suspendre les nouvelles tentatives en cas de refus durable jusqu’à un changement de permission ou de disponibilité. Conserver la reprise des erreurs transitoires, l’unicité du suivi et la priorité donnée à la tâche native. Critère de sortie de la sonde stricte, zéro rappel après fermeture, succès et échec compris.

### 3. Documents — ouverture bloquée par le stockage sécurisé

**Défaut reproduit en simulant une lecture qui ne se termine pas.** Dans `features/pro-services/useDocumentAutosave.ts:9–13,84–91`, une même file sérialise les lectures, écritures et suppressions de tous les dossiers. `ServiceRequestForm.tsx:122–124` attend la fin du chargement. Après 60 secondes simulées, le premier écran indique toujours « Ouverture du dossier… ». Après fermeture et ouverture pour un autre compte, 60 secondes supplémentaires s’écoulent sans que la seconde lecture ait commencé. La libération de la première promesse débloque la seconde. Une erreur explicite de stockage est déjà traitée.

**Action proposée.** Isoler les files par compte et dossier, borner l’attente visible et proposer de réessayer ou de poursuivre sans restaurer. Neutraliser les résultats tardifs avant de permettre une saisie. Conserver l’ordre des écritures et des suppressions pour un même brouillon. Une ancienne écriture tardive ne doit jamais restaurer une demande envoyée.

### 4. Documents — réponse HTTP réussie au format inattendu

**Défauts de rendu et de navigation reproduits.** `store/api/proServicesApi.ts` déclare les types du catalogue et du dossier courant sans valider ces deux réponses à l’exécution. `app/services/new.tsx:26–58` suppose que le catalogue est une liste et le dossier renseigné ou explicitement nul. `app/services/edit.tsx:23` reprend la recherche dans le catalogue. La sonde exécute l’écran de création avec les hooks de lecture simulés.

| Réponse fournie au formulaire | Comportement observé |
| --- | --- |
| Catalogue normal et demande explicitement nulle | Ouverture du formulaire |
| Demande existante avec identifiant | Navigation vers le suivi |
| Catalogue enveloppé dans un objet ou contenant une entrée nulle | Deux exceptions TypeError au rendu |
| Dossier sans champ `request` | Aucune action disponible |
| Demande sans identifiant | « Suivre ma demande » ouvre `/services/undefined` |

Les méthodes `catalogue` et `currentDocumentCase` du serveur local dans `zwanga-backend/src/pro-services/pro-service.store.ts` renvoient les formats attendus dans les cas normaux. Ces réponses dégradées servent à tester la résistance aux incohérences. Une exception de rendu peut déclencher l’écran de récupération de l’application. Aucun arrêt du processus natif établi.

**Action proposée.** Valider les réponses dans la couche API et proposer « Réessayer » en cas d’incohérence. Interdire la création tant que l’absence de dossier actif n’est pas confirmée. Conserver le contrôle antérieur à l’envoi et la clé de reprise. Vérifier les routes `mine/document-identity` et `mine/document-callback` sur le serveur de recette avant de diffuser le nouveau formulaire.

## Contrôles de publication

| Contrôle | Résultat local | Suite |
| --- | --- | --- |
| `node scripts/check-release.cjs` | Échec. 5 237 tests, 5 235 réussites, un échec et un ignoré. Régression en 499 s | Rejouer sur la version Node du projet |
| Bienvenue | `tests/authWelcome.test.js:181` attend l’ancien domaine admin, `features/auth/AuthWelcome.tsx:56` ouvre l’accueil public. Échec confirmé en relance isolée, 12 sur 13 réussites | Vérifier les deux destinations dédiées `/terms` et `/privacy` du dépôt web et aligner le test sur le parcours retenu. Le test actuel bloque la livraison sans démontrer un crash |
| TypeScript, ESLint, limites réseau, compatibilité Metro, parité des sources natives, taille | Réussite. 1 642 sources sous la limite ou à la limite de 400 lignes | Ces contrôles ne compilent pas les applications |
| `node scripts/validate-ios-toolchain.cjs --config-only` | Configuration des images EAS valide. Test de cible minimale Ruby ignoré sous Windows | Relancer sur macOS avec Ruby |
| `node scripts/validate-ios-crashlytics.cjs` | Échec sur le verrouillage local. Crashlytics et Didit 4.9.1 non validés. ZwangaEnergy, ExpoImageManipulator, ExpoClipboard, ExpoSharing, ExpoNetwork, ExpoStoreReview, ChottuLink et RNSVG manquent au contrôle | Sur Mac, exécuter `npm run prepare:ios-native` et vérifier le verrouillage régénéré, l’archive, les symboles et la réception d’un événement de test. Le résultat local ne décrit pas les modules du binaire en magasin |
| Android | Configuration Gradle de Crashlytics valide en contexte production. Tampons GPS limités à 64 échantillons. Aucun APK ou AAB release disponible pour `node scripts/validate-android-native.cjs --auto` | Vérifier les bibliothèques natives, les APK générés depuis l’AAB et le fonctionnement en environnement 16 Ko |

## Performances et points à surveiller

Mesures de `node scripts/audit-mobile-energy.cjs` sous Node sur le poste de travail, pendant les tests. Une seule exécution, données simulées. Les centiles concernent les calculs JS, sans rendu graphique ni trafic radio réel.

| Travail | Médiane | 95e centile |
| --- | ---: | ---: |
| Indexation de 5 000 segments et 16 arrêts, 100 mesures | 1,39 ms | 3,63 ms |
| Projection et classement avec index réutilisé, 1 000 mesures | 0,026 ms | 0,086 ms |
| Lecture, validation et regroupement de 500 véhicules, 500 mesures | 1,51 ms | 3,21 ms |

- La sonde `scripts/audits/probe-mobile-performance.cjs` a réussi ses six scénarios. Sur 120 positions, la conservation du tracé donne une construction d’index contre 120 quand il est recopié. Préserver la référence du tracé entre deux recalculs. Le scénario de 5 000 points est une charge de test. Le décodage de navigation courant plafonne le tracé conducteur à 200 points et celui du passager à 180 sur iOS ou 250 sur Android.
- Sur 30 minutes simulées à un relevé par seconde et confirmation immédiate, la règle de disponibilité a sélectionné 40 envois à l’arrêt et 120 en mouvement. Sur 60 réveils simulés, six écritures de progression conducteur et une lecture d’approche passager. Ces chiffres ne mesurent ni la consommation électrique ni la chauffe.
- Les scénarios de `scripts/audits/probe-release-resilience.cjs` ont passé leurs contrôles de contrat, de note, de tarification et de libération tardive des abonnements. Les deux sondes ajoutées lors de cet audit isolent d’autres chemins d’erreur.
- Sur Android, `RideAlertAudioService.java:137–185` consulte les notifications actives et la politique sonore sur le thread principal avant la promotion du service. Le contrôle périodique audio est déjà déporté. Chronométrer le démarrage avec plusieurs alertes, écran verrouillé et retour au premier plan avant de modifier ce chemin. Aucun ANR reproduit.
- Le parcours de pièce d’identité borne la copie préparée à 1 800 pixels et 2 Mio, avec libération des références dans `features/pro-services/documentPhoto.ts`. Le sélecteur natif intervient avant cette réduction. Mesurer le pic mémoire lors de captures répétées, d’un refus caméra et d’une reprise Android après destruction de l’activité. Le mécanisme de récupération de `features/profile/profilePhotoRecovery.ts` est réservé au profil. Ne pas réattribuer automatiquement une image de document à un autre formulaire.

## Reproduction et validation finale

Les deux sondes suivantes sont indépendantes de la suite de livraison. En mode strict, cinq témoins réussissent et sept scénarios dégradés échouent, dont le même défaut GPS testé avec les deux plateformes. Les données réseau, les appels natifs et le temps sont simulés. Les sondes n’utilisent aucun compte réel.

```powershell
$env:ZWANGA_AUDIT_STRICT = '1'
node --test --test-reporter=spec scripts/audits/probe-location-registration.cjs scripts/audits/probe-document-admission.cjs
```

Après correction, exiger la réussite des douze scénarios stricts et du contrôle de livraison. Sur une version de recette compilée, suivre une course avec plusieurs réservations et un changement de place, couper puis rétablir GPS et réseau, verrouiller le téléphone et reprendre la navigation. Vérifier absence de double envoi, reprise du suivi, actions sur le bon passager et possibilité de terminer la course. Comparer mémoire, temps du thread principal et consommation au même parcours sur le build précédent. Contrôler les fermetures iOS avec piles symboliquées et rapports de pression mémoire, puis les crashs et ANR Android par version. Ne conclure à une amélioration thermique qu’après ces mesures.
