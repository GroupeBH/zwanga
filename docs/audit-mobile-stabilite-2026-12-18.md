# Zwanga mobile · Audit avant mise à jour du 18 décembre 2026

> **Suivi du 18 décembre.** Ce rapport décrit l’état avant correction. Le [journal des correctifs](CHANGEMENTS_TECHNIQUES.md#2026-12-18--correctifs-après-laudit-de-stabilité-ios-et-android) donne les résultats actualisés. Les contrôles JavaScript et les intégrations isolées passent. La validation native reste ouverte.

**Avis de publication — différer la diffusion sur iOS et Android.** La vérification commune exécutée par EAS échoue. Le verrou CocoaPods actuel ne prouve pas l’intégration des modules iOS attendus. Aucun binaire de production correspondant aux sources auditées n’a été testé.

Périmètre du contrôle local sous Windows, sources de travail du 18 décembre incluant les changements non validés dans Git, base `0249b9c`, version déclarée `1.0.20`. La numérotation EAS est distante. Le prochain numéro de build et le contenu du prochain envoi restent à vérifier. L’audit ne modifie ni l’application ni les services. Aucune publication, installation sur appareil, transaction, notification ou migration d’une base existante.

## 1. Décision de publication

| Priorité | Constat soutenu par les contrôles | Condition de levée |
| --- | --- | --- |
| Bloquant pour les deux plateformes | `node scripts/check-release.cjs` termine avec le code 1. Le hook `eas-build-post-install` de `package.json` appelle ce script. | Corriger le périmètre de session et les tests ci-dessous. Relancer toute la chaîne sans simulation supplémentaire sur la version de Node attendue. |
| Bloquant pour la validation iOS | Le fichier `ios/Podfile.lock` suivi ne contient ni les pods Crashlytics attendus ni le pont Didit et sa variante attendue. | Résoudre les pods sur macOS, vérifier le verrou et les phases de l’archive puis tester KYC et symbolisation sur appareil. |
| Validation Android incomplète | Aucun AAB ou APK release dans les sorties examinées. L’APK disponible est un debug du 8 décembre. | Contrôler l’AAB, les APK distribués, la signature et le démarrage sur appareils 4 et 16 Kio. |
| Validation fonctionnelle incomplète | L’intégration de réservation échoue à la construction du module de test. | Corriger la composition du module de test puis réussir `node scripts/check-integration.cjs` sans adaptation. |
| Risques à corriger ou reproduire avant diffusion | Les écrans de contrat et de profil peuvent lever une exception avec une réponse invalide. Les pièces jointes et les retours GPS nécessitent des essais sous contrainte. | Ajouter des validations à l’entrée, tester les erreurs récupérables et réaliser la recette native de la section 5. |

## 2. Ce qui échoue et ce que les contre-tests démontrent

Le contrôle standard porte sur **5 011 tests, dont 5 001 réussis, 9 en échec, 1 ignoré et 0 annulé** en 831 s pour la partie tests. Les essais complémentaires ci-dessous recouvrent certaines suites. Ils ne s’ajoutent pas au décompte et ne rendent pas le contrôle standard vert.

| Échecs | Source et diagnostic | Action recommandée |
| --- | --- | --- |
| 2 | `tests/authNavigationSession.test.js` détecte sur les deux plateformes que `services/document-contract` manque dans `components/ProtectedAppStack.tsx` (groupe `hasSession`, lignes 34 et 69–85). L’écran lit un dossier par identifiant dans `app/services/document-contract.tsx`. Le contrôleur serveur `pro-services.controller.ts` exige encore une authentification et l’identité de session. | Déclarer cette route dans le groupe protégé. Tester lien direct hors session, changement de compte et déconnexion sur le contrat. Aucune fuite de dossier ni fermeture native démontrée. |
| 2 | Les vues de point de passage et de fin de course chargent `RideInformationAutoDismiss`. Les tests `navigationPassengersPanel` et `tripCompletionPresentation` chargent une dépendance native dans Node et rencontrent une erreur de syntaxe sur `typeof`. | Isoler le composant enfant dans les tests de texte et conserver une vérification dédiée du délai, du retour au premier plan et de l’accessibilité. |
| 3 | `tests/requestDetailModules.test.js` charge Expo Router via `hooks/request-detail/useScheduleConflictReturn.ts`. Node s’arrête sur le JSX avant les assertions de prix, KYC et démarrage. | Fournir le contexte du routeur dans ces tests et tester séparément les paramètres de retour après conflit. |
| 1 | `tests/sourceExtractions.test.js` détecte une empreinte différente pour `cancelPassengerTripInterruption`. Dans `store/api/booking/confirmDropoffByPassenger.endpoints.ts` ligne 71, le PUT accepte aussi `{ bookingId, requestId }`. Le contrôleur `bookings.controller.ts` transmet cet identifiant au service. Le cas historique avec identifiant seul reste pris en charge. | Revoir le changement de corps et d’invalidation du cache, vérifier le retrait d’une ancienne demande puis actualiser uniquement la référence approuvée. Les tests dédiés à l’annulation réussissent. |
| 1 | `tests/nativeRideRingValidation.test.js` dépasse les 30 s du processus Java lors de la passe complète. Seul, le test JVM réussit en 10,4 s. | Refaire le test dans la chaîne complète sur un hôte stable et mesurer compilation et exécution séparément en cas de récidive. Ce dépassement ne mesure aucun ANR Android. |

**Contre-test de l’interface.** Les quatre fichiers de tests concernés par les modales, les actions, la fin de course et l’annulation donnent 32/37 sans ajout. Avec un composant enfant factice et `useLocalSearchParams` renvoyant des paramètres vides dans le chargeur de test en mémoire, 37/37 passent. Cela isole cinq erreurs de chargement. Ce contrôle ne couvre ni le composant simulé ni une vraie navigation native.

**Intégrations locales isolées.** Sur PostgreSQL/PostGIS temporaire, la suite des réservations échoue pour les 10 scénarios avant leurs assertions. Le troisième paramètre de `BookingsController` n’est pas résolu. Les deux fournisseurs présents dans le backend, `DestinationExitQuotesService` et `DestinationExitQuoteRepository`, manquent dans `tests/helpers/bookingDomainProviders.cjs`. Leur ajout en mémoire au seul banc de test donne **10/10** avec les implémentations réelles. Les suites crédit et commerce donnent **17/17** et l’authentification locale **6/6**, sans envoi réel.

**Autres contrôles.** TypeScript, ESLint (erreurs), compatibilité de décodage URI, images Metro, cycle de vie du lanceur de développement, parité des sources natives, frontière réseau et limites de taille réussissent. Le contrôle de taille porte sur 1 601 sources. Le test de politique Ruby est ignoré faute de Ruby. Node local est en 24.11.0, en dessous de la plage `>=24.22.1 <25` du projet. La récupération de la version épinglée a expiré. Les résultats doivent être reproduits dans l’environnement de construction.

## 3. Risques de blocage ou d’échec à l’exécution

### Données du contrat et du profil — reproduit en JavaScript

La sonde locale `node scripts/audits/probe-release-resilience.cjs` exécute les fonctions de l’application avec des entrées synthétiques et les interfaces natives simulées. Les témoins valides passent. La sonde décrit les erreurs obtenues et son code de sortie seul ne certifie pas leur absence.

| Entrée injectée | Résultat observé | Prévention proposée |
| --- | --- | --- |
| Contrat sans empreinte, section au contenu nul ou liste de sections absente | Trois `TypeError` sur `slice`, `trimEnd` et `map` dans `app/services/document-contract.tsx` lignes 115–122. Le nouveau formulaire `features/pro-services/SignedDocumentRequest.tsx` lit également les sections. | Valider le modèle complet au chargement et avant signature. En cas de modèle incomplet, afficher une action de rechargement et permettre de quitter sans signer. |
| Catalogue sans liste de prix ou taux de crédit absent | Dans `features/pro-services/documentIntake.ts` lignes 14–24, `find` lève une exception ou la sélection renvoie un objet avec total non fini. Les étapes véhicule et sélection utilisent aussi directement `prices`. | Vérifier tableaux, champs, montants et taux entiers finis dans le domaine admis à la frontière de l’API. Refuser le récapitulatif et la signature si un montant est invalide. Aucun accord ou montant invalide envoyé par la sonde. |
| Note reçue sous forme de texte au lieu d’un nombre | `app/public-profile/[id].tsx` ligne 59 échoue sur `toFixed`. Le service utilisateur actuel renvoie un nombre. | Normaliser ou ignorer une note hors contrat dans `store/api/publicMemberApi.ts`. Garder le reste du profil consultable. |

Les entrées dégradées ne proviennent pas de la production. La protection `components/AppErrorBoundary.tsx`, montée dans `app/_layout.tsx`, peut remplacer l’interface en cas d’erreur de rendu. Recharger les mêmes données peut répéter l’erreur. Elle ne protège pas contre un épuisement de mémoire native ou un blocage du fil principal.

### Localisation — indisponibilité reproduite avec une inscription native suspendue

Dans `services/currentLocationRequest.ts` lignes 41–68 et 106–123, le verrou empêche d’empiler les abonnements. Sans cache utilisable et sans repli, la sonde annule une première lecture dont le fournisseur tarde à remettre l’abonnement. Les trois tentatives identiques suivantes retournent immédiatement une absence de position, avec une seule inscription native. Après résolution tardive, une deuxième inscription devient possible et les deux abonnements sont nettoyés. Le cas d’un fournisseur qui ne répond jamais reste à traiter.

Conserver la borne de concurrence. Distinguer l’attente du fournisseur d’une permission refusée, signaler l’indisponibilité à l’écran et vérifier une reprise bornée après réactivation du GPS ou retour de l’application. Contrôler le nombre d’abonnements après annulation. Cette sonde ne mesure ni la réception satellite ni le flux continu de navigation.

### Photos de justificatifs — risque mémoire à mesurer

- `features/pro-services/SignedDocumentRequest.tsx` lignes 91–107 libère le contexte et l’image et limite le grand côté à 1 800 pixels. Le sélecteur est appelé avant le redimensionnement avec une qualité de 0,9.
- Dans les dépendances Android installées, le chemin de compression de `MediaHandler.kt` et `CompressionImageExporter.kt` charge un bitmap via `ImageLoaderModule.kt` sans dimension cible explicite dans cet appel. Sur iOS, vérifier également le chargement initial dans `ImageManipulatorUtils.swift`. Un bitmap RGBA intégral de 8 000 × 6 000 pixels représenterait environ 183 Mio. Il s’agit d’un ordre de grandeur théorique. Aucun pic mémoire attribué à cette opération n’a été mesuré.
- Le contrôleur serveur `document-intake.controller.ts` limite les fichiers à 2 Mio par pièce et 10 fichiers. La compression JPEG à 0,8 ne garantit pas ce poids. Vérifier le poids après compression, adapter la résolution avant l’envoi et proposer le remplacement de la pièce sans perdre le reste du dossier.
- Si Android détruit l’activité pendant la sélection, la récupération globale du résultat en attente existe pour les photos de profil dans `features/profile/profilePhotoRecovery.ts`. L’étape de justificatifs garde son état en mémoire. Vérifier le risque de perte ou de présentation de la mauvaise image après recréation. Associer le résultat à son écran et sa pièce. Aucun transfert vers un autre dossier démontré.

## 4. Démarrage, intégration native et performance

### Export Hermes

Export Expo local hors ligne, avec un seul processus de transformation et les deux plateformes. Le contrôle de longueur de l’en-tête et de l’empreinte de fin de fichier des deux sorties réussit.

| Plateforme | Modules Metro | Taille du fichier Hermes | Format |
| --- | ---: | ---: | --- |
| Android | 3 679 | 13 139 455 octets | HBC 96 |
| iOS | 3 681 | 13 111 866 octets | HBC 96 |

Ces volumes concernent le code exporté. La taille d’installation, le temps de démarrage, le coût des imports et la mémoire résidente doivent être mesurés sur la version native. Le point d’entrée `index.ts` charge les tâches de notification, de localisation et Notifee avant le routeur. Tester aussi le démarrage sans écran actif. Les fichiers natifs examinés indiquent que les mises à jour Expo sont désactivées. Prévoir le contrôle de diffusion côté stores et valider ce paramètre dans les artefacts finaux.

### iOS

- `node scripts/validate-ios-toolchain.cjs --config-only` réussit. `node scripts/validate-ios-crashlytics.cjs` échoue sur le verrou disponible. `ios/Podfile` déclare Didit. La variante attendue est `DiditSDK/AutoDetection` avec `SdkReactNative` en 4.9.1. Le contrôle s’applique après installation des pods. Aucune archive macOS générée ici.
- Le verrou ne mentionne pas non plus `ZwangaEnergy` ni `RNFBMessaging`. `services/deviceEnergy.ts` tolère l’absence du pont et `services/iosFirebaseMessaging.ts` conditionne son chargement. Vérifier que l’archive expose bien le pont thermique, la réduction des animations et les intervalles prévus par `services/energyPolicy.ts`. Contrôler la messagerie si cette option est activée. Une absence dans le verrou ne prouve pas un échec dans une future archive.
- Exécuter `npm run prepare:ios-native` sur macOS, contrôler le diff du verrou généré, la phase Crashlytics et les dSYM de l’archive. `services/diagnostics.ts` tolère un module indisponible. Valider la réception et la symbolisation d’une erreur de test sur un canal isolé avant diffusion.

### Android

- La configuration Gradle Crashlytics passe. Le correctif de tampon GPS est présent, avec une borne de 64 échantillons. Les sources de notification correspondent aux sources natives générées. La sonde `node scripts/audits/probe-destination-quote-lifecycle.cjs` ne rouvre pas la fenêtre fermée et n’envoie pas de changement tardif dans son scénario.
- `node scripts/validate-android-native.cjs --auto` ne trouve aucun artefact release. Exécuter ce contrôle sur le fichier AAB final puis sur les APK produits pour chaque architecture avec `--abis=` adapté. Vérifier les bibliothèques ELF et l’alignement ZIP. `android/app/build.gradle` ligne 128 référence la signature debug par défaut pour une compilation locale release. Contrôler le certificat final et l’installation par mise à niveau sur un canal de test. La signature effective EAS n’a pas été inspectée.
- Lecture ADB sur un émulateur API 36 x86_64, pages de 4 Kio, ancien binaire **1.0.18 (176)**. Sur deux relevés sans parcours piloté, la mémoire PSS vaut environ 558 et 574 Mio. Au second relevé, Zwanga n’a pas le focus. Sur les 5 117 images cumulées du processus, 1 855 sont classées saccadées (36,25 %), avec un 95e centile de 101 ms. Le compteur ne progresse que d’une image entre les relevés.
- L’historique du paquet contient deux arrêts pour absence de réponse (ANR) le 11 décembre. Les données lues ne donnent pas de pile exploitable. Ni la cause, ni une fuite mémoire, ni le comportement de la prochaine version ne peuvent être déduits de ces valeurs. Ne pas les utiliser comme référence d’acceptation.

## 5. Recette à effectuer sur les binaires candidats

Comparer la version distribuée et la candidate dans les mêmes conditions, avec comptes de test et sans paiement ni envoi réel. Utiliser un iPhone et un iPad, un Android à mémoire limitée et un Android récent, avec vérification du mode 16 Kio. Enregistrer pour chaque essai la version exacte, le modèle, le système et le scénario. Recueillir uniquement des traces expurgées.

| Parcours | Manipulations | Résultat à vérifier |
| --- | --- | --- |
| Installation et session | Installation neuve puis mise à jour depuis la version distribuée. Démarrage à froid hors ligne puis connexion. Ouvrir un contrat par lien et changer de compte. | Démarrage jusqu’à une action disponible. Aucun écran vide permanent, dossier d’une autre session ou redirection en boucle. |
| Documents et profil | Créer et modifier un dossier, injecter une réponse incomplète, choisir plusieurs grandes photos, mettre l’application en arrière-plan, recréer l’activité Android, annuler le sélecteur. | Aucun plantage ou transfert entre écrans. Reprise explicite, prix valides et un seul envoi. |
| Course et position | Deux comptes de test, publication et demande, acceptation, embarquement, interruption et retrait, refus de destination, arrivée. Alterner GPS coupé, signal faible, verrouillage et reprise réseau. | Aucun état bloqué, modal dupliqué, abonnement résiduel ou nouvelle action déclenchée par une réponse tardive. |
| Notifications et KYC | Démarrer depuis une alerte simulée, répéter après révocation de permission, interrompre puis reprendre le KYC. | Repli utilisable si indisponible, lancement unique et retour à l’application. |
| Mémoire, fluidité et température | Mesurer au repos, après plusieurs cycles de carte et de sélection photo puis pendant une navigation prolongée. Comparer les mêmes gestes à la version témoin. | Examiner les piles de blocage et les allocations non libérées. Vérifier les transitions thermiques et l’arrêt des tâches inutiles. Interrompre en cas d’alerte thermique. |

**Décision finale à prendre après ces essais.** Exiger une chaîne de tests standard réussie, des archives identifiées et symbolisables et aucune anomalie bloquante reproductible dans la matrice. Contrôler les rapports de crash, sorties mémoire, ANR et blocages iOS par version. Suspendre l’élargissement de la diffusion en cas de régression. Aucune console de production, session iOS physique ou mesure de chauffe de la candidate n’a été consultée ici.
