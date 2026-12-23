# Zwanga mobile · Charge et risque de chauffe, 23 décembre 2026

> Les résultats ci-dessous décrivent le code avant correction. Voir le [bilan des correctifs et les nouvelles mesures](correctifs-thermiques-mobile-2026-12-23.md) pour le comportement actuel du script.

## Décision pour la prochaine version

**La tenue thermique sur iPhone reste à valider.** Le risque le plus crédible pendant un trajet long est le cumul du GPS précis, du rendu de la carte, des écritures de suivi et des réveils réseau. Deux traitements se reproduisent indépendamment de l’affichage. La persistance conducteur suit les variations de coordonnées même loin du terminus. La vérification vocale d’approche du passager continue de lire la réservation après l’embarquement.

Je recommande de traiter ces deux points en premier, puis de comparer deux builds Release sur les mêmes téléphones. Le statut thermique du téléphone, le temps CPU dans Hermes, la consommation de la puce GPS, le travail GPU et la batterie n’ont pas été mesurés ici. Aucun incident historique n’est attribué à cette version sur la seule base du code.

## Périmètre et méthode

État local modifié à partir de `9407964` pour le mobile, version déclarée `1.0.21`, et `9561144` pour le backend. Les numéros distribués sont gérés à distance par EAS. Examen réalisé sur Windows, avec Node 24.11.0. Aucune intervention sur un compte, un appareil ou une base de production.

Le balayage statique de 1 627 fichiers JS, TS, natifs et plugins dans `app`, `components`, `config`, `constants`, `contexts`, `features`, `hooks`, `native`, `plugins`, `services`, `store` et `utils` a orienté la revue manuelle. Il relève 27 sites `setInterval`, 7 appels `Animated.loop`, 3 sites `watchPositionAsync`, 3 inscriptions GPS natives, 9 références aux précisions GPS élevées et 2 créations Socket.IO. Ces nombres comptent des occurrences dans le code. L’activation dépend de l’écran, du rôle, des permissions, de la session et des données reçues. La revue a également couvert les requêtes RTK Query, les cartes, l’audio, les tâches différées et la configuration CocoaPods.

### Expériences reproductibles

Exécuter `node scripts/audit-mobile-energy.cjs` depuis la racine du mobile. Le script charge les fonctions TypeScript du projet, simule les coordonnées, le stockage et les lectures réseau, et n’envoie rien. Les deux rôles sont indépendants.

| Expérience | Résultat local | Interprétation |
|---|---:|---|
| 60 positions distinctes à 1 Hz, 5 m de déplacement par seconde, terminus distant | 60 appels à l’écriture de session conducteur | Les coordonnées renouvelées font échouer la déduplication par égalité. Le nombre d’écritures physiques dépend du stockage natif. |
| 60 réveils à 1 Hz en arrière-plan, passager déjà embarqué | 12 lectures simulées de réservation | Le contrôle d’embarquement intervient après la lecture. Il n’y a pas d’appel au trajet dans ce cas. |
| Conducteur disponible pendant 30 min, un point exploitable par seconde et réponse immédiate | 40 envois admissibles à l’arrêt, 120 en mouvement | Mesure de la politique d’envoi, activation comprise. La livraison native, la précision, le bruit et le réseau changent la cadence réelle. |
| 500 véhicules synthétiques et identifiants de 64 caractères | 94 877 octets de JSON avant compression | Le regroupement limite les marqueurs natifs. Il intervient après la réception du tableau complet. |

Les temps suivants proviennent du dernier passage local, après 30 itérations de chauffe du moteur JavaScript par cas. Les entrées sont synthétiques. Le parcours de 25 km est rectiligne, les 16 arrêts sont distincts et les véhicules sont distribués sur la carte. Les temps excluent chargement de modules, carte native, composants React, réseau et disque.

| Calcul local | Itérations | Médiane | 95e percentile |
|---|---:|---:|---:|
| Construction de l’index de 5 000 segments et projection de 16 arrêts | 100 | 0,505 ms | 0,842 ms |
| Position et choix du prochain arrêt avec index réutilisé | 1 000 | 0,011 ms | 0,022 ms |
| Décodage, validation et regroupement de 500 véhicules | 500 | 0,601 ms | 1,158 ms |

Sur un autre passage avec tests concurrents, le 95e percentile de la dernière ligne est monté à 6,443 ms. Le classement du prochain arrêt est peu coûteux dans cette simulation. Une géométrie dense avec voies qui se croisent, des cartes affichées par iOS et les vitesses d’un appareil réel nécessitent des mesures distinctes.

## Causes probables et actions proposées

### Priorité 1 · Trajet actif et téléphone verrouillé

1. **Acquisition GPS et réveils iOS.** `services/background/driverGpsProfile.ts:51` et `passengerGpsProfile.ts:86` utilisent la précision haute en course, un déplacement minimal nul, un regroupement demandé de 2 s et désactivent la pause automatique. L’intervalle d’envoi de fond visé est de 8 s. Dans la copie installée de `expo-location`, `ios/TaskConsumers/EXLocationTaskConsumer.m:143-161` transmet directement les positions au premier plan. Espacer uniquement les envois ne suffit donc pas à maîtriser les réveils natifs. Vérifier la cadence réelle en roulant et à l’arrêt, notamment le recouvrement avec le secours de `services/rideLocationStream.ts:76-116` après 8 s de silence. Conserver la précision aux prises en charge, aux déposes et aux alertes. Tester d’abord la réduction des traitements facultatifs par point.
2. **Écritures conducteur.** `services/driverBackgroundLocationTask.ts` appelle `evaluateBackgroundTripEnd` même si le réseau vient de dédupliquer l’envoi. `services/background/driverTripCompletion.ts:97` actualise la dernière position et `services/driverBackgroundLocationSession.ts:125,159` persiste toute session différente. Le test existant sur positions identiques ne couvre pas la dérive du GPS. Proposer un dernier point en mémoire et une sauvegarde espacée loin de la dépose. Écrire immédiatement tout changement de phase, proximité du terminus, intention de fin ou bascule de session. Tester la reprise après arrêt brutal, la traversée rapide et la perte du réseau avant changement de cadence.
3. **Réveil vocal après embarquement.** `services/passengerBackgroundLocationTask.ts:285` appelle `checkBackgroundPassengerApproach` avec chaque lot actif. Dans `services/background/passengerApproachWakeup.ts:18-37`, la fenêtre de 5 s limite les appels mais `getBookingSnapshot` précède la vérification de l’embarquement. `passengerTrackingReads.ts` force le rafraîchissement. Avant embarquement, deux lectures sont possibles par contrôle. Après embarquement confirmé, fermer la veille d’approche pour cette réservation et cette session. La réactiver sur correction serveur, changement de réservation ou reconnexion avec état incertain. Maintenir le suivi de sécurité et les annonces d’arrivée. Vérifier que les lectures réservées à l’approche tombent à zéro une fois l’embarquement acquis.

### Priorité 2 · Conducteur disponible et recherche de véhicule

- **Conducteur immobile.** La tâche `services/nearbyDriverLocation.ts:165-190` utilise une précision équilibrée et un seuil de 50 m sur iOS. Le contrôle de premier plan complète une position absente, avec une cadence normale de 45 s à l’arrêt. À partir de 360 s sans callback natif, `nearbyDriverLocationHealth.ts` peut déclencher une réinscription lors du contrôle suivant, même si les lectures ponctuelles fonctionnent. Un véhicule immobile peut légitimement ne pas franchir 50 m. Compter les réinscriptions et comparer immobilité réelle, permission révoquée et GPS silencieux avant d’adapter cette récupération. Sur Android le seuil est de 0 m. Vérifier aussi le coût du service de premier plan à l’arrêt.
- **Demande de trajet visible.** `features/request-detail/RequestSearchScreen.tsx` suit la position locale en continu, y compris si la position de l’organisateur d’un trajet invité est masquée. La balise `RequestPickupBeacon.tsx` anime deux ondes via `useRequestPickupRipple.ts` toutes les 2,4 s tant que la recherche est visible, sous réserve de la préférence d’accessibilité. Ces chemins ne consultent pas directement la pression thermique. Prévoir une position ponctuelle si la carte n’utilise pas le déplacement du demandeur, une balise fixe en économie et un test comparatif GPU. Préserver la position du point de prise en charge.
- **Carte Socket.IO.** La connexion des alertes est partagée. Les lectures HTTP périodiques s’arrêtent dès réception d’une trame exploitable. Le serveur lit au plus une fois par cycle de 10 s et par abonné actif, avec 12 lectures simultanées maximum par instance. Un changement du seul horodatage d’un véhicule modifie la signature de la trame. Avec une zone dense, le serveur peut donc renvoyer les 500 véhicules. Mesurer les octets et le temps de rendu sur réseau mobile. Si le coût est significatif, tester des mises à jour différentielles avec resynchronisation complète à la reconnexion, retrait explicite et expiration locale. Conserver l’autorisation du propriétaire à chaque lecture.
- **Réservations multiples.** `features/ride-waiting/DriverRideWaiting.tsx` et `features/destination-change/DriverDestinationChangeRequests.tsx` créent chacun une lecture par réservation concernée. Les politiques de `rideWaitingModel.ts:192` et `destinationChangeModel.ts:175` bornent séparément les fréquences. Préférer un état groupé du trajet, invalidé sur événement et relu périodiquement en secours. Vérifier les délais de réponse aux urgences en cas de perte du socket.

| Passagers tous embarqués | Lectures théoriques par minute, sans arrêt ouvert | Avec arrêt ouvert |
|---:|---:|---:|
| 1 | 4 | 6 |
| 4 | 16 | 24 |
| 8 | 32 | 40 |
| 16, scénario de charge | 46,63 | 46,63 |

Ce calcul ne couvre que les deux familles de lectures, hors premier chargement, invalidations, délais de réponse et échecs. Il ne prédit pas le nombre de connexions radio.

### Priorité 3 · Configuration et autres parcours

- **Contrôle natif à faire avant diffusion iOS.** `app.config.js`, `plugins/withIosEnergyMonitor.js` et `ios/Podfile:25` déclarent `ZwangaEnergy`. Le `ios/Podfile.lock` local n’en contient aucune entrée. Ce décalage ne prouve pas l’absence du module dans une archive distribuée. Vérifier le verrou généré par CocoaPods sur macOS puis les événements de `native/ios/energy/ZwangaEnergy.m` dans le binaire Release. `services/deviceEnergy.ts` adopte une politique prudente lorsque le pont est indisponible. `services/energyPolicy.ts` module l’affichage et les listes. La cadence GPS des trajets et la fréquence de découverte ne suivent pas directement cette politique.
- **Cartes et transitions.** L’accueil relâche sa carte en sommeil, les marqueurs ont généralement `tracksViewChanges` désactivé et les regroupements s’effectuent après les gestes. La carte passager peut afficher le point natif avant la première position. La carte des zones le fait pendant le guidage. Vérifier avec Instruments si cela ouvre une seconde acquisition pendant la récupération d’un GPS faible. Le rendu conducteur reste à 2 s près des étapes ou avec signal médiocre, même en mode chaud, pour garder les indications lisibles.
- **Messagerie, notifications, formulaires, KYC.** `hooks/chat/useChatRealtime.ts` se désabonne à la fermeture. Les reconnexions sont bornées par séries de cinq dans `services/socketConnectionPolicy.ts`. Observer les rafales sur alternance Wi-Fi et réseau mobile et les reprises de sonnerie. La création de trajet et la publication utilisent une lecture demandée à l’ouverture du formulaire. `components/KycWizardModal.tsx:102-147` limite l’accéléromètre à la capture, toutes les 200 ms. Tester une capture abandonnée, l’ouverture du clavier et la mise en veille. Aucun cycle permanent n’a été démontré sur ces parcours par la revue.

## Validation et limites

La passe de 116 fichiers de tests mobiles donne **1 127 réussites, zéro échec et un test ignoré**. Le contrôle Ruby des cibles iOS demande Ruby, absent de cette machine. Cette sélection couvre notamment GPS, énergie, transitions, navigation, alertes, cartes, réseau, stockage, rendu et compilation native simulée. TypeScript mobile et backend, ESLint ciblé et `node scripts/validate-ios-toolchain.cjs --config-only` réussissent. Ce dernier contrôle vérifie la configuration EAS uniquement. Aucun binaire iOS ou Android n’a été installé pour cet audit.

Pour la recette native, comparer les deux versions sur le même appareil refroidi avant chaque essai, hors charge, à luminosité, état de batterie, trajet, réseau et température ambiante comparables. Répéter chaque scénario au moins trois fois. Utiliser un iPhone ancien encore pris en charge, un récent, un iPad et le Vivo pour Android. Employer des comptes de test sans envoi ni paiement réel.

| Scénario de 30 min | Relevés ou contrôles à effectuer |
|---|---|
| Accueil hors ligne, puis conducteur disponible immobile | Compter les réveils GPS, reprises natives, activations réseau et requêtes après mise hors ligne. Séparer lecture de carte ponctuelle et partage. |
| Conducteur en mouvement et recherche passager | Mesurer le retard de la carte et les octets, puis couper et rétablir le réseau. Vérifier l’expiration des positions et l’absence de renvoi en rafale. |
| Navigation avec une puis plusieurs réservations | Comparer écritures, CPU, GPU, mémoire, cadence des positions, appels par minute et délais d’embarquement et de dépose. Inclure un passager invité et un arrêt intermédiaire. |
| Écran verrouillé, reprise, faible réception, mode économie | Vérifier les vérifications vocales après embarquement, le nombre de tâches et le retour au repos après dépose, annulation et déconnexion. |
| Conversation, capture d’identité et retours rapides à l’accueil | Vérifier libération de la caméra, des capteurs, des listes, des cartes et de l’audio. |

Sur iOS, relever les transitions thermiques et le temps passé en état sérieux ou critique, les profils Instruments CPU, énergie, écritures et animation, puis la consommation de batterie par scénario. Sur Android, comparer les traces Perfetto, les réveils et le profil d’énergie. Ne conserver que des compteurs agrégés. Avant diffusion, expliquer toute hausse reproductible de consommation ou de temps en état thermique élevé, et vérifier que les optimisations ne retardent ni l’alerte, ni l’arrivée, ni les confirmations.
