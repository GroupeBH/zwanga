# Correctifs de stabilité mobile du 20 décembre 2026

Le [rapport initial](audit-performance-stabilite-mobile-2026-12-20.md) reste le relevé avant intervention. Cette passe concerne le client mobile et les outils locaux de validation. Les essais utilisent des données synthétiques. Aucun changement sur le serveur, en base ou dans les magasins d’applications.

## Suivi conducteur et passager

- La lecture de la permission d’arrière-plan pouvait retarder la carte même avec un GPS utilisable. La navigation conducteur s’abonne dès que l’autorisation de premier plan et les services de localisation sont confirmés. Les lectures techniques du démarrage utilisent la limite existante de 8 s. Une demande d’autorisation à laquelle la personne doit répondre garde sa durée normale. Une réponse technique tardive ne relance pas le suivi de son propre chef.
- Les positions du flux partagé sont filtrées avant de fermer le secours ou de mémoriser l’heure. Une date future, des coordonnées non finies ou hors des bornes géographiques ne bloquent plus la prochaine position. Le démarrage ignore aussi le cache trop ancien ou trop imprécis et accepte une remise à l’heure du téléphone.
- En course visible, le contrôle périodique existant peut remplacer un abonnement de secours muet après 20 s, puis après 40 s supplémentaires. Il conserve le dernier abonnement jusqu’au retour d’une position ou à la fin de l’écoute. Il ignore les rappels obsolètes. Les points récents au même endroit restent valables. Aucun nouveau minuteur périodique et aucune ouverture automatique des réglages. Les recherches de proximité gardent leur propre cadence.
- Une indication discrète apparaît pendant la perte de signal puis disparaît au retour des positions. Le mode hors connexion reste prioritaire côté passager. Les autorisations, le contrôle de proximité, les confirmations d’embarquement et de dépose, le paiement et le SOS gardent leurs règles.

Fichiers concernés dans `services/` — `rideLocationFix.ts`, `rideLocationStream.ts`, `rideLocationBootstrap.ts`, `driverBackgroundLocationTask.ts` et `passengerBackgroundLocationTask.ts`. Le démarrage et l’interface passent par `components/ActiveRideLocationCoordinator.tsx`, `hooks/driver-navigation/useDriverLocationTracking.ts`, `hooks/passenger-navigation/usePassengerLocationSharing.ts`, `hooks/passenger-navigation/usePassengerNavigationController.ts`, `features/driver-navigation/navigationBooking.ts`, `features/driver-navigation/DriverNavigationTopPanel.tsx` et `features/passenger-navigation/PassengerNavigationHeader.tsx`.

## Démarrage des tâches et modules natifs

- Les tâches GPS chargeaient Redux et les interfaces de réservation et de trajet à l’enregistrement. `services/background/rideRequests.ts` résout ces dépendances au premier envoi ou à la première lecture utile, sans nouvelle attente entre la vérification de session et l’envoi. Les deux tâches GPS, `services/background/driverTripCompletion.ts` et `services/background/passengerTrackingReads.ts` utilisent ce chemin. Les enregistrements en tête de `index.ts`, les récepteurs Android, les alertes, les délais réseau et la libération des requêtes sont conservés.
- `utils/expoCapabilities.ts` consulte le registre facultatif avant de charger les modules de collage, de partage et de traitement photo sur mobile. Cela évite de faire échouer l’évaluation du module par Metro sur un ancien client. Le collage reste une action explicite, la saisie manuelle reste utilisable et un reçu ne crée aucun PDF quand le partage est absent. Les appels passent par `components/auth/OtpCodeInput.tsx`, `hooks/payment-history/usePaymentReceiptDownload.ts`, `features/driver-qr/DriverQrContent.tsx` et les utilitaires `shareDriverQr.ts`, `shareReferralLink.ts` et `shareReferralQr.ts`.
- Dans `package.json`, `npm run ios` enchaîne la préparation native existante sur Mac et le lancement Expo sans seconde installation des dépendances. `scripts/validate-ios-crashlytics.cjs` vérifie aussi les pods du presse-papiers, du partage, du réseau, des avis, des liens de parrainage et du SVG. Firebase Messaging reste conditionnel. Le contrôle après installation sur EAS est conservé. Le verrouillage CocoaPods n’a pas été réécrit à la main.

## Mémoire et énergie

- Si le pont thermique iOS est absent, en erreur ou muet après 2 s, `services/deviceEnergy.ts` conserve les dernières restrictions connues et indique que la mesure est indisponible. `services/energyPolicy.ts` réduit les animations et espace la découverte automatique. L’absence de mesure seule ne ralentit pas la caméra ni le suivi en trajet. Un nouvel état valide rétablit le pilotage normal. Les états chaud et critique conservent leurs protections. Aucun changement de politique thermique Android ou web.
- La galerie de profil et celle des justificatifs d’achat ne demandent plus un premier réencodage au sélecteur. `features/profile/profilePhotoRecovery.ts` et `utils/profilePhoto.ts` demandent un décodage borné à 1 024 pixels pour le profil. `features/pro-services/documentPhoto.ts` et `CommerceProductScreen.tsx` réutilisent un décodage à 1 800 pixels pour les justificatifs. Les limites des copies JPEG sont de 5 Mio pour un achat et de 2 Mio pour le parcours documentaire. Les références natives sont libérées même en cas d’erreur. Seule la copie temporaire préparée pour l’achat est supprimée après la tentative d’envoi.
- Ces plafonds concernent le décodage demandé et le résultat produit. La mémoire du sélecteur, les éventuelles conversions du système et la température n’ont pas été mesurées sur appareil.

## Catalogue et cohérence des contrats

- `app/services/catalogue.tsx` conserve les cartes exploitables et propose de réessayer si une réponse est incomplète. `features/pro-services/commerceValidation.ts` et `CommerceProductScreen.tsx` vérifient avant affichage les prix, les formules, les pièces demandées et les champs utilisés par la fiche. Une exigence absente ne devient pas une liste vide. Les données invalides empêchent l’envoi.
- Le devis doit correspondre au produit, à sa révision, à la formule et au mode retenu. L’échéancier et l’acompte doivent retrouver le total annoncé. Une nouvelle empreinte de devis exige une nouvelle vérification du choix. `types/commerce.ts` expose les champs produit et révision déjà renvoyés par le backend local. Aucun montant de substitution, aucune modification du calcul serveur ou de la facturation.
- Les douze références obsolètes du rapport ont été retirées de `tests/fixtures/sourceExtractions.json` après vérification des suppressions côté mobile et des contrôleurs locaux. `store/api/README.md` reflète les chemins actifs. Les 112 empreintes restantes sont inchangées. Les sept tests du fichier `tests/sourceExtractions.test.js` passent. Le rapprochement statique local de `scripts/audits/audit-api-contracts.cjs` retrouve 300 déclarations mobiles sur 300. Il ne mesure ni l’état du serveur en ligne ni les réponses HTTP.

## Vérifications et limites

**Contrôle final réussi.** `node scripts/check-release.cjs` a terminé avec le code 0. TypeScript, ESLint, les contrôles de compatibilité Metro et de démarrage, les sources natives, la frontière réseau et la limite de taille des sources ont passé les vérifications. Sur 5 037 tests, 5 036 ont réussi, aucun n’a échoué et un a été ignoré faute de Ruby. Ce dernier concerne la conservation des cibles de déploiement iOS dans les règles CocoaPods. La partie régression a pris 518 secondes sur ce poste. Le contrôle de publication JavaScript ne valide pas la résolution CocoaPods ou le démarrage du binaire.

La sonde `scripts/audits/probe-mobile-performance.cjs` utilise une formule de test conforme au catalogue. Les quatre cas dégradés restent distincts du témoin.

| Simulation locale | Avant | Après |
| --- | --- | --- |
| Lecture de la permission d’arrière-plan encore bloquée après 60 s | Aucun abonnement conducteur | Un abonnement, sans dialogue supplémentaire |
| Secours sans point pendant 120 s | Aucun renouvellement | Deux remplacements, un seul abonnement actif, libéré au retour de la tâche native |
| Premier point avancé de 5 minutes | 0 position valide sur 60 livrée ensuite | Point futur écarté et 60 positions valides sur 60 livrées |
| Fiche produit sans prix, formules ou pièces valides | 4 exceptions au rendu | 4 rendus sans exception, envoi bloqué et nouvelle tentative accessible |

Les tests ciblés couvrent également la sortie d’écran, le retour au premier plan, l’immobilité, le changement d’heure, la reprise thermique, les justificatifs, la perte d’un module natif, les devis incohérents, les tâches à froid et les lectures sans abonnement persistant. Une première passe a mis en évidence un retard de la carte d’accueil sans pont thermique. Après correction, les 44 tests d’accueil et d’énergie ont réussi avec les intervalles de caméra existants.

Sous Windows avec Node 24.22.1, les six simulations de `scripts/audits/probe-mobile-performance.cjs` ont réussi. Les sondes `probe-release-resilience.cjs` et `probe-destination-quote-lifecycle.cjs` se sont terminées avec le code 0. Les tests de GPS, de partage et d’énergie utilisent des substituts aux modules natifs. Les exports Expo de production ont utilisé le cache Metro local.

| Export Hermes | Taille en octets | Ressources référencées et présentes | Vérification du bytecode |
| --- | ---: | ---: | --- |
| iOS | 13 149 364 | 90 | Version 96, longueur et empreinte conformes |
| Android | 13 179 639 | 90 | Version 96, longueur et empreinte conformes |

Tests modifiés dans `tests/` selon le parcours couvert

- GPS et navigation — `backgroundLocationReliability`, `driverLocationPermissionForeground`, `rideLocationBootstrap`, `rideLocationStream` et `navigationHeaders`.
- iOS et énergie — `iosCrashlytics`, `iosToolchain` et `deviceEnergy`.
- Saisie et partage — `otpCodeInput`, `otpDelivery`, `paymentReceiptSharing`, `auditScreenCorrections`, `driverQrScreen`, `driverQrShare` et `referralQrShare`.
- Photos et catalogue — `performancePolicy`, `documentIntake`, `documentPhoto`, `commerceFlow` et `commerceCatalogueScreen`.

### Contrôles natifs à terminer avant diffusion

1. Sur macOS, lancer `npm run prepare:ios-native` puis `node scripts/audits/compare-ios-pods.cjs`. Examiner le verrouillage généré et archiver une version signée. Sous Windows, la configuration de la chaîne iOS passe, mais le contrôle du verrouillage existant échoue encore sur Crashlytics, Didit, ZwangaEnergy et plusieurs modules Expo et React Native. Le rapprochement automatique retrouve 10 noms absents sur 65 candidats et 5 différences de version à examiner. Cette comparaison ne couvre pas tous les pods indirects ou manuels. Vérifier les symboles et la réception d’un incident de test.
2. Sur iPhone et iPad, mesurer la mémoire pendant les imports HEIC et JPEG, vérifier leur orientation, profiler l’énergie sur une course, puis rejouer les transitions écran verrouillé et réseau instable.
3. La configuration Gradle de Crashlytics passe. Aucun APK ou AAB de distribution disponible pour `node scripts/validate-android-native.cjs --auto`. Sur Android ARM64, tester l’ouverture à froid, les réveils avec notifications programmées, le redémarrage, le GPS et les pages de 16 Kio. Les trois blocages de l’ancien émulateur incluaient des piles antérieures à JavaScript. Le chargement différé ne prouve pas leur disparition.

Aucun lancement sur appareil physique, envoi de notification, SMS, paiement ou déploiement pendant cette intervention.
