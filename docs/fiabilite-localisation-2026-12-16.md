# Localisation : diagnostic et correctifs du 16 décembre 2026

## Constat mesuré

L’émulateur Android autorisait la localisation précise pour Zwanga et son service de localisation était activé. Le fournisseur réseau ne contenait aucun point et le dernier point GPS datait d’environ 19 heures. Le runtime de développement était connecté au backend local ; l’acquisition native des coordonnées ne dépend pas du géocodage de leur adresse par ce backend.

Avant correction, une lecture native du profil « proximité » sans repli ancien échouait en **10 257 ms**. Une lecture précise sur le même émulateur obtenait une position en **4 656 ms**, avec une précision déclarée de **5 m**. Ces mesures indiquent un fournisseur économe silencieux dans cette configuration ; elles ne signifient pas que tous les émulateurs ou appareils ont ce comportement.

## Corrections appliquées

- `services/currentLocationRequest.ts` : cache récent borné à 2 secondes, puis profil économe pendant 3 secondes et, en l’absence de point utilisable, un seul secours précis de 7 secondes. Le budget d’écoute reste de 10 secondes au total, hors lecture du cache. Le profil navigation commence directement avec une écoute précise de 10 secondes. La limite du temps humain dans la fenêtre de permission n’est pas modifiée.
- `services/locationFix.ts` : vérification locale des coordonnées, de l’horodatage et de la précision, en plus des filtres du fournisseur. Coordonnées non finies/hors limites/point zéro, ancienneté excessive, horodatage futur de plus de 5 secondes, précision absente ou insuffisante sont rejetés. Une acquisition fraîche accepte un échantillon datant d’au plus 60 secondes ; précision maximale par défaut 250 m en proximité, 100 m en navigation, ou celle explicitement demandée par l’appelant.
- `hooks/useUserLocation.ts` : lectures des permissions et de l’activation GPS limitées à 8 secondes chacune ; une panne du pont natif n’est plus enregistrée comme un refus utilisateur. L’accueil conducteur peut lancer un seul amorçage précis borné si son flux économe n’a pas fourni de point après 3 secondes. Cet amorçage est annulé dès qu’un échantillon valide arrive, à la sortie de l’écran ou lors de l’arrêt du suivi. Il ne remplace pas le suivi d’une course active.
- Les lectures « position actuelle » de ce hook n’acceptent plus le repli ancien de 15 minutes. Elles conservent le cache récent de 2 minutes, validé, ou recherchent un point frais. Le service commun conserve l’option de repli pour ses autres usages explicites ; la sélection sur carte impose déjà ses limites plus strictes.
- `hooks/home/useHomeUserLocation.ts` : un ancien point Redux n’est plus utilisé sans contrôle après un échec de recentrage. Le repli visuel doit encore avoir au plus 2 minutes et une précision connue d’au plus 1 000 m au moment où il est utilisé. L’échec annonce l’absence de point récent et propose réessai/choix sur carte, sans prétendre que le GPS est désactivé.

## Protections conservées

Les demandes simultanées de même profil et exigence de précision partagent leur lecture. Les abonnements sont libérés après résultat, expiration ou annulation ; une inscription native tardive est nettoyée, sans accumulation de nouvelles inscriptions identiques pendant son attente. Le secours initial peut coexister brièvement avec le flux économe de l’accueil, mais ne constitue pas un suivi précis permanent.

Les règles de permission et de consentement, la limitation des mises à jour Redux, le suivi partagé des courses, les protections après changement d’écran, les choix manuels sur carte et la validation des réservations restent en place. Pas de boucle de tentatives haute précision, de permission imposée, ni de modification des services backend.

## Vérifications

- **231 tests JavaScript ciblés réussis** : acquisition/cache, échecs natifs, précision/ancienneté, annulation, double appui, inscriptions tardives, partage des écoutes, amorçage conducteur, arrière-plan, permissions, sélecteur de lieu, recentrage, zones proches et références de réservation. Les variantes iOS des tests sont simulées, pas exécutées sur iPhone.
- Deux régressions ont été exécutées en échec avant correction : absence de secours après silence du mode économe et acceptation aveugle d’un cache invalide/périmé.
- TypeScript sans émission, ESLint ciblé, frontières réseau, taille des sources et contrôle de diff ciblé validés.
- **Émulateur Android, module natif réellement appelé** : après correction, deux lectures proximité excluant le cache réussissent en **7 331 ms** et **7 508 ms**, précision déclarée **5 m**. La politique de secours de 3 secondes a été vérifiée dans le runtime chargé. L’état natif confirme ensuite l’arrêt de la demande GPS précise.
- **Interface Android** : bouton de recentrage de l’accueil conducteur testé ; carte recentrée, adresse affichée et position Redux actualisée depuis le cache natif récent. L’adresse et les coordonnées ne sont pas reproduites ici.

Fichiers de tests concernés : `tests/currentLocationRequest.test.js`, `tests/userLocationLifecycle.test.js`, `tests/locationPicker.test.js`, `tests/performanceGpsPlaces.test.js`, `tests/homeModules.test.js`. Les horodatages et précisions des fixtures ont été rendus conformes au contrat natif, et les tests de timeout suivent les deux phases de 3 puis 7 secondes.

## Diagnostic local reproductible

Avec le dev build ouvert et connecté à Metro et au backend local de test :

```powershell
adb devices -l
adb -s emulator-5554 shell settings get secure location_mode
node scripts/audits/verify-current-location.cjs
node scripts/audits/verify-current-location.cjs --sample=nearby --fresh
```

Le script vérifie le runtime de développement et son backend local avant l’essai. Il retourne des indicateurs, des durées, l’âge et la précision, jamais les coordonnées, l’identité ou les jetons. `--sample` demande une lecture native bornée ; sans cette option, il inspecte seulement. Il n’injecte pas de coordonnées, ne publie pas de position dans Redux et ne modifie pas les permissions.

Activer « Location » ne suffit pas à fournir une position simulée. Dans les contrôles étendus de l’émulateur : **Location → Single points → choisir un point → Set location**. Pour simuler des déplacements, utiliser l’onglet Routes. Voir la [documentation Android](https://developer.android.com/studio/run/emulator-extended-controls).

Si les positions simulées n’arrivent toujours pas, Expo recommande de vérifier, **sur l’émulateur seulement**, le réglage « Improve Location Accuracy » et de le désactiver si nécessaire. Ce réglage n’a pas été changé pendant cette passe. Voir la [documentation Expo Location](https://docs.expo.dev/versions/latest/sdk/location/).

## Limites et suite

Pas de garantie absolue de signal ou de précision : permissions refusées, GPS désactivé, absence de position simulée, environnement sans réception ou panne native doivent rester des échecs explicites et récupérables. La précision indiquée par l’OS n’est pas une mesure physique indépendante.

Essais sur le dev build Android existant avec le JavaScript courant, sans reconstruction, déploiement, redémarrage de Metro/backend, injection GPS, création de course ou paiement. L’application ouverte conserve ses échanges normaux avec le backend local. Aucun SMS/push/paiement déclenché par la recette. Node local 24.11.0 reste inférieur à la plage déclarée `>=24.22.1 <25`.

Restent à valider sur des builds natifs de release Android et iOS : démarrage à froid, précision réduite iOS/Android, sortie de tunnel, retour d’arrière-plan, coupure/rétablissement des services de localisation et mesure énergétique. Les résultats locaux ne certifient ni absence de chauffe ni absence de crash en production.
