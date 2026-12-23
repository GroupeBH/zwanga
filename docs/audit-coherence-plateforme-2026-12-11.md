# Audit de cohérence de la plateforme — 11 décembre 2026

## Conclusion

L’audit transversal met en évidence des incohérences de parcours malgré des suites automatisées largement vertes. Les priorités sont le suivi partagé qui reste affiché « En direct » après révocation, et le cycle des demandes de documents, qui permet certains ajouts sans devis complémentaire mais empêche le renouvellement d’un document déjà traité.

Il s’agit d’un audit du code local et de tests isolés, **pas d’une certification exhaustive de chaque écran, appareil ou binaire en production**. Aucun correctif fonctionnel, déploiement, changement de tarif réel, paiement, SMS ou push réel n’a été effectué. La base habituelle et les services de développement de l’utilisateur n’ont pas été modifiés ou relancés. Les modifications préexistantes des dépôts ont été conservées.

## Périmètre et méthode

- Dépôts : `zwanga` (mobile), `zwanga-backend`, `zwanga-admin`, `zwanga-web`, `zwanga-partner`.
- Revue ciblée des contrats API, statuts, cycles de demandes et devis, authentification, annulation des opérations asynchrones, suivi partagé, protections de paiement, concurrence et configuration PostgreSQL.
- Exécution des contrôles mobiles complets, des tests backend hors intégrations nécessitant une configuration explicite, des suites admin/site/partenaire, des vérifications TypeScript et des intégrations explicitement isolées.
- Reproductions supplémentaires sur les véritables méthodes/composants, avec objets synthétiques et réponses HTTP simulées. Elles ne constituent pas une recette visuelle connectée.
- Revue PostgreSQL guidée par `supabase-postgres-best-practices` : bornes de connexion/verrou, transactions et isolation des essais. Aucun audit de charge ou `EXPLAIN` sur la base de production.
- Environnement mesuré : Node `24.11.0`, alors que mobile/backend déclarent `>=24.22.1 <25` et que `.nvmrc` indique `24.22.1`. Les résultats restent à reproduire avec le runtime attendu.

## Constats classés par priorité

### C01 — P1 — Un lien de suivi révoqué peut rester affiché « En direct »

**Confirmé dans le composant web réel avec réponses synthétiques.**

- Sources : `zwanga-web/app/track/[token]/TripTrackingClient.tsx:126`, `:158`, `:249`, `:270` ; `zwanga-backend/src/tracking/tracking.service.ts:114`.
- Après une lecture réussie, une erreur ne fait pas quitter l’état `ready`. Les anciennes données restent présentes ; le message d’erreur n’est pas montré dans cette branche. Le badge réutilise `freshness.isLive` de la dernière réponse réussie.
- Reproduction : réponse initiale 200 avec suivi actif, puis 410 « lien révoqué ». La carte et « En direct » restent visibles, le message de révocation ne l’est pas, et le prochain rafraîchissement reste programmé.
- Conséquences : le destinataire peut croire à un suivi encore actuel ; la dernière position déjà reçue reste affichée après la révocation. **Aucune récupération de nouvelles données après révocation n’a été démontrée** : le serveur refuse correctement la requête.
- Même mécanisme lors d’une coupure réseau : la fraîcheur ne doit pas rester vraie indéfiniment. Le `fetch` dispose d’une annulation au démontage, mais pas de délai maximal propre à chaque lecture.

**Correction proposée, non appliquée :** conserver le statut HTTP ; effacer les données et arrêter les relances sur refus définitif/révocation ; afficher explicitement « Dernière position connue » et l’âge de celle-ci sur erreur transitoire ; borner chaque lecture. Tester 200→410, 200→403, réseau coupé, reprise réseau, changement de lien et démontage.

### C02 — P1 — Un document ajouté à un dossier engagé n’a pas de circuit de devis complémentaire

**Confirmé par exécution des méthodes métier réelles sur stockage simulé.**

- Sources : `zwanga-backend/src/pro-services/document-case.policy.ts:10`, `pro-service.store.ts:188`, `pro-service.workflow.ts:32` ; `zwanga/features/pro-services/DocumentCaseOverview.tsx:19`.
- L’interface autorise « Ajouter un document » pour un dossier accepté ou terminé. Le serveur enregistre le nouveau document, conserve le statut et le devis précédent.
- Le workflow de devis refuse ensuite ce dossier, car il a déjà été accepté ou n’est plus dans un statut autorisé. Aucun parcours d’avenant/devis enfant exploitable n’a été trouvé dans le périmètre examiné. Le message admin demandant un examen séparé ne fournit pas ce parcours.
- Reproduction pour `accepted` et `completed` : ajout enregistré, statut inchangé, ancien devis préservé, nouveau devis refusé avec « Ce dossier ne peut plus recevoir un nouveau devis. »
- Conséquence : l’utilisateur a l’impression d’avoir demandé une nouvelle prestation, sans possibilité normale de la chiffrer et de recueillir un nouvel accord dans ce dossier. Le défaut ne justifie pas de modifier rétroactivement le contrat existant.

**Correction proposée, non appliquée :** créer une demande complémentaire liée au dossier, ou un avenant versionné avec son propre devis, consentement et échéancier. Conserver intégralement le contrat accepté. À défaut, ne pas présenter l’ajout comme une prestation déjà prise en charge et orienter vers un parcours explicite.

### C03 — P2 — Le dossier unique empêche le renouvellement d’un document déjà terminé

**Confirmé par lecture et exécution de la politique réelle.**

- Sources : `zwanga-backend/src/pro-services/pro-service.store.ts:146`, `:156`, `:188`.
- La recherche de dossier existant couvre tous les statuts, y compris `completed`. Toute nouvelle demande est refusée dès qu’un dossier existe.
- Dans un dossier engagé/terminé, la modification doit ajouter un code de document absent. Redemander le même document, par exemple pour son renouvellement, n’ajoute aucun code et est refusé.
- Reproduction : nouvelle demande → `DOCUMENT_REQUEST_ALREADY_EXISTS` ; renouvellement du même document dans le dossier terminé → refus demandant un document supplémentaire.
- Le type de véhicule et les informations déjà engagées sont aussi protégés : un besoin ultérieur concernant un autre véhicule ne doit pas dépendre de leur modification dans l’ancien contrat.

**Correction proposée, non appliquée :** distinguer dossier actif, historique, renouvellement et véhicule concerné. Empêcher les doublons actifs sans interdire les demandes futures ; ajouter une action « Renouveler » et une clé d’idempotence. La règle métier exacte doit être arrêtée avant toute migration ou modification de contrat.

### C04 — P2 — Une demande rouverte conserve un message d’annulation

**Confirmé.**

- Sources : `zwanga-backend/src/pro-services/pro-service.store.ts:203` et `zwanga/features/pro-services/DocumentCaseOverview.tsx:15`.
- La modification complète fait repasser le dossier à `submitted`, mais ne réinitialise pas `customerMessage`.
- Reproduction : dossier annulé puis modifié → état soumis avec le message « Annulée par le demandeur. » encore présent. Le suivi mobile expose ce message dans les détails.

**Correction proposée, non appliquée :** archiver le message dans l’historique de la transition, puis effacer ou remplacer uniquement le message courant. Ne pas supprimer l’événement d’annulation historique ; tester aussi une réouverture après rejet/demande de complément.

### C05 — P2 — Deux statuts de réservation backend manquent dans l’admin

**Confirmé par comparaison du contrat et de l’affichage.**

- Sources : `zwanga-backend/src/bookings/entities/booking.entity.ts:27`, `zwanga-admin/lib/features/admin/types.ts:361`, `zwanga-admin/app/(admin)/bookings/page.tsx:26`, `:308`, `:396`.
- Le backend expose huit statuts, dont `no_show` et `boarding_uncertain`. Le type admin et le dictionnaire de libellés n’en couvrent que six. Le mobile inclut déjà les deux statuts.
- L’admin affiche directement `statusLabel[booking.status]` : ces lignes peuvent présenter un badge vide. Le filtre construit à partir des mêmes clés ne permet pas de choisir ces deux états.
- TypeScript ne détecte pas la divergence : le type local admin est lui-même incomplet.

**Correction proposée, non appliquée :** aligner le contrat et les libellés, prévoir un repli explicite pour les futurs statuts et ajouter un test croisé backend/admin. Ne pas élargir automatiquement les actions de gestion autorisées pour ces réservations.

### C06 — P2 — Un devis de changement de destination peut rouvrir le modal fermé

**Confirmé dans le hook réel avec réponse tardive simulée.**

- Source : `zwanga/hooks/destination-change/usePassengerDestinationChange.ts:104`, `:123`.
- `closeDraft` ferme le brouillon mais n’invalide pas le calcul en cours. Si l’écran reste actif, la réponse appelle ensuite `setDraft` et le modal réapparaît.
- Reproduction : fermé avant réponse = vrai ; rouvert après réponse = vrai ; changement de destination envoyé = faux.
- Une autre branche du diagnostic change la réservation sans remonter le hook. Elle **ne démontre pas** un mauvais envoi dans le parcours réel : le panneau de navigation est remonté avec une clé liée à la réservation. Cette branche n’est pas comptée comme anomalie de production.

**Correction proposée, non appliquée :** donner un identifiant à chaque calcul, l’invalider à la fermeture/changement de réservation et ignorer toute réponse tardive. Couvrir fermeture, nouvelle sélection, erreur et retour au premier plan.

### C07 — P2 — L’attente du stockage natif des identifiants échappe au délai HTTP

**Risque conditionnel reproduit par suspension volontaire de la promesse native ; aucun blocage physique constaté.**

- Sources : `zwanga/store/api/baseApi.ts:23`, `zwanga/services/tokenPairStorage.ts:8`, `:19`, `zwanga/services/tokenSession.ts:15`.
- La requête attend `getTokens()` avant d’entrer dans `fetchBaseQuery` et son délai HTTP. Les lectures du stockage natif et la file de session n’ont pas de délai propre à cette attente.
- Reproduction : lecture native volontairement suspendue, signal de requête annulé ; l’opération reste en attente et aucun appel HTTP n’a lieu. Elle se termine seulement lorsque la lecture native est libérée.
- Conséquence possible : loader prolongé ou requêtes authentifiées en attente si le pont natif ne répond pas. Ce constat n’établit ni la fréquence ni l’existence de ce blocage sur les builds distribués.

**Correction proposée, non appliquée :** borne d’attente et état utilisateur récupérable pour les lectures ; annulation respectée en amont du réseau ; télémétrie sans identifiants sensibles. Préserver la sérialisation des écritures, l’isolation des comptes et les protections de déconnexion : un simple `Promise.race` qui libère prématurément une écriture serait dangereux.

### C08 — P2 — Quatre tests admin ne suivent plus le code

**Échecs réels de la suite, causes identifiées dans les fixtures.**

- `zwanga-admin/tests/userDetailsPage.test.cjs` : trois tests échouent car la fixture rejette l’import de `./UserDriverCard`, désormais utilisé par le composant réel.
- `zwanga-admin/tests/securityConfig.test.cjs:18` : le test lit la première entrée de `headers()`, qui concerne maintenant le service worker. La configuration globale `/:path*` contient bien les protections attendues ; la restriction des hôtes d’images est également présente.
- Ces quatre échecs **ne démontrent pas** une régression de quatre fonctionnalités, ni un accès arbitraire aux images S3. Ils empêchent cependant une validation admin entièrement verte et réduisent la confiance dans la couverture.

**Correction proposée, non appliquée :** actualiser la fixture du composant et sélectionner l’entrée d’en-têtes par sa route, sans retirer les assertions. Ajouter les scénarios C01 à C06 : les tests actuels ne les détectent pas tous.

### C09 — P2 — La validation locale ne constitue pas un feu vert de publication native

**Limites observées, pas diagnostic de crash en production.**

- Runtime Node local inférieur à la plage déclarée.
- `validate-ios-toolchain.cjs --config-only` réussit ; le contrôle local des Pods Crashlytics/Didit échoue car les dépendances attendues ne sont pas présentes dans l’état local vérifié. Cela ne prouve pas qu’un build EAS déjà distribué possède le même défaut.
- `validate-android-native.cjs --auto` ne trouve pas d’APK/AAB release à inspecter.
- Aucun iPhone, iPad, Android physique, archive iOS ou artefact Android release n’a été testé pendant cet audit. Les mesures de chauffe, mémoire native, FPS, ANR et redémarrage après arrêt système restent absentes.

**Suite proposée :** refaire les contrôles avec le runtime attendu, produire/inspecter les artefacts natifs puis effectuer une recette appareil et consulter les diagnostics des builds réellement distribués. Ne pas annoncer la disparition de crashs ou de la chauffe à partir des seuls tests JavaScript.

### C10 — P3 — La complexité reste concentrée dans quelques fichiers métier

**Mesure statique ; ce n’est pas une preuve de lenteur ni de crash.**

- Backend : `trips.service.ts` 4 313 lignes, `bookings.service.ts` 3 838, `trip-requests.service.ts` 3 407, `referrals.service.ts` 2 246.
- Admin : `StoreMonitoring.tsx` 824, `StoreSettings.tsx` 802, page des paramètres 779, `UserDetails.tsx` 725.
- Site : page d’accueil 1 449 lignes, `RecruitmentForm.tsx` 687, client de suivi 474.
- Le contrôle de taille des sources mobiles réussit, mais il ne couvre pas automatiquement les autres dépôts.

**Amélioration proposée :** poursuivre l’extraction par processus métier et invariants, avec tests de caractérisation, plutôt qu’une réécriture générale. Prioriser les contrats de statuts et la gestion asynchrone commune ; limiter la duplication des types API entre dépôts.

## Résultats des vérifications

| Contrôle | Résultat actuel | Limite |
| --- | --- | --- |
| Gate mobile `check-release.cjs` | Code 0 ; 4 817 tests réussis, 0 échec, 1 ignoré | Test Ruby ignoré car Ruby absent ; validation JS/statique, pas native |
| TypeScript / ESLint mobile / limites réseau / tailles / compatibilité URI-Metro / parité sources natives | Réussis dans le gate mobile | Ne remplacent pas la compilation des binaires |
| Backend Jest, périmètre explicitement filtré | 439 suites réussies ; 5 313 tests réussis, 0 échec, 9 ignorés | Intégrations opt-in exclues de ce lancement ; les neuf cas PostGIS font l’objet d’un lancement séparé |
| Recherche par zone et déplacement, PostgreSQL/PostGIS isolé | 2 suites, 14 / 14 tests réussis | Couvre les 9 cas ignorés ci-dessus et rejoue 5 tests de politique ; pas 14 nouveaux cas distincts |
| Admin Node tests | 259 réussis / 263 ; 4 échecs | Fixtures obsolètes décrites en C08 |
| Site public Node tests | 16 / 16 réussis | La suite existante ne couvre pas le défaut du suivi partagé |
| Partenaire Vitest | 26 fichiers, 175 / 175 tests réussis | Pas de recette navigateur connectée |
| TypeScript backend, admin, web, partenaire | Réussi pour chaque dépôt | Backend avec la configuration de build ; pas de build Next de production |
| Réservation mobile/API/PostgreSQL isolé | 10 / 10 réussis | HTTP/JWT/SQL réels locaux et composants pilotés par tests ; pas de téléphone |
| Crédit équipement mobile/API isolé | 8 / 8 réussis | Paiements et fournisseurs simulés |
| Catalogue/commerce admin/mobile/web/API isolé | 9 / 9 réussis | Données jetables, aucun débit réel |
| Authentification HTTP/SQL/Redis isolée | 6 / 6 scénarios réussis | Aucun SMS réel |
| Diagnostic de cohérence et diagnostic de modal | Exécutés ; anomalies reproduites selon C01–C07 | Pas d’écriture persistante ou d’appel métier réel |

Le premier essai d’intégration a échoué au démarrage de PostgreSQL dans le sandbox. La relance autorisée, avec PostgreSQL/PostGIS 18 temporaire et indépendant, a ensuite réussi. Les dix erreurs initiales de hook de réservation ne sont donc pas comptabilisées comme dix défauts applicatifs.

Le lancement PostGIS complémentaire configure `AUDIT_TEST_POSTGRES_BIN` uniquement pour les deux suites géographiques concernées. Les 14 tests réussissent, notamment classement des zones, exclusion des demandes non éligibles, déduplication des passagers, fraîcheur de présence, limitation des relances et retour arrière de la migration dans la base jetable. Le préfixe `node :` ajouté par PowerShell au flux stderr n’est pas un échec Jest : le processus rend le code 0.

Les intégrations réservation couvrent notamment acceptations concurrentes, reprise après réponse perdue, consentement au prix, libération des places et contrôle d’accès aux réservations. Les intégrations crédit/commerce couvrent les versements partiels, devis périmés, changement de formule à la frontière autorisée, validations admin et absence de double débit en cas de réponse perdue. Elles ne prouvent pas le bon fonctionnement d’un fournisseur de paiement réel.

## Performance et protections conservées

- Benchmark géométrique exécuté sur PC/Node, trace synthétique de 8 000 points et 500 positions : comparaison non indexée **694 ms**, version indexée incluant construction **7 ms**, projections de segments **7 999 000 → 18 992**, un seul index construit. Mesure ponctuelle, pas un percentile ni un gain de batterie mesuré. Aucune conclusion sur la température d’un téléphone.
- Le backend définit par défaut un pool API de 10 connexions et un pool migration de 2 ; délais de connexion 5 s, verrou 5 s, instruction API 30 s, transaction inactive 60 s. Ce sont les **valeurs du code**, pas une lecture des réglages déployés. `migrationsRun` est désactivé et la synchronisation automatique n’est pas autorisée en production par la politique examinée.
- La publication des tarifs de documents utilise un verrou et une vérification de version ; les devis déjà acceptés ne sont pas réécrits. Les tests de tarification distinguent prix absent et nul et préservent les devises/frais.
- Les protections d’authentification, d’idempotence et d’isolation propriétaire sont exercées par les tests. Les notifications, le GPS et les reprises hors ligne disposent aussi de tests JS ; leur fonctionnement natif en arrière-plan reste à valider sur appareil.
- Aucune mesure de latence p95/p99 d’API en charge, de saturation SQL, de mémoire native ou d’impact énergétique n’a été réalisée. Il serait incorrect d’en déduire une capacité de production ou une absence de surchauffe.

## Ordre de correction recommandé

1. C01 : suivre correctement révocation, perte réseau et fraîcheur du suivi partagé.
2. C02–C04 : compléter le cycle documents, renouvellements et messages de suivi, sans altérer les contrats existants.
3. C05–C06 : aligner les statuts admin et empêcher la réouverture tardive des modals.
4. C07–C08 : récupération de session bornée et remise à niveau des tests admin.
5. C09 : recette native sur les artefacts réellement destinés aux stores ; C10 : refactorings ciblés ensuite.

Les corrections ci-dessus restent des **propositions**, pas des modifications appliquées par cet audit.

## Reproduction et traces locales

Depuis `zwanga` :

```powershell
node scripts/check-release.cjs
node scripts/audits/probe-platform-coherence-2026-12-11.cjs
node scripts/audits/probe-destination-quote-lifecycle.cjs
node scripts/benchmark-driver-route.cjs
```

Les scripts de diagnostic utilisent les dépôts voisins et leurs dépendances installées. Le nouveau diagnostic charge de vraies méthodes backend et un vrai composant web avec stockage/réseau simulés ; il interdit les connexions externes. Il affiche des observations, **son code de sortie 0 ne signifie pas que les anomalies sont corrigées**.

Lancement d’intégration dédié, après vérification des binaires PostgreSQL/PostGIS installés : définir `AUDIT_POSTGRES_BIN` pour `scripts/check-integration.cjs`. Les fixtures créent leurs propres bases et ports, refusent les connexions externes et ne lisent pas la configuration du backend habituel. Ne pas réutiliser cette commande pour migrer une base applicative.

Backend Jest lancé avec `--maxWorkers=2` et `--testPathIgnorePatterns='postgres|redis|e2e|integration|pawapay-provider-migration'`. Les neuf tests conditionnels des fichiers `demand-zones.spec.ts` et `approach-dispatch.spec.ts` sont identifiés séparément ; ne pas assimiler les exclusions de ce lancement à une couverture intégrale de toutes les intégrations backend.

Traces locales sous `.expo/audit-coherence-2026-12-11-*` : `release.log`, `backend.json`, `backend.log`, `admin.log`, `web.log`, `partner.log`, contrôles `*-ts.log`, `integration.log`, `integration-elevated.log`, `dispatch-postgres.log`, `probes.log` et `destination.log`. Ces fichiers de travail ne remplacent pas des rapports de production et ne sont pas destinés à une diffusion publique brute.

## Modifications effectuées par l’audit

- Ajout de `scripts/audits/probe-platform-coherence-2026-12-11.cjs` : diagnostic synthétique, sans fonctionnalité de production modifiée.
- Ajout de ce rapport et référencement depuis `docs/CHANGEMENTS_TECHNIQUES.md`.
- ESLint du nouveau diagnostic et `git diff --check` du journal réussis. Les reproductions utilisent des données synthétiques sans données personnelles de compte réel.
- Aucun changement de code applicatif mobile/backend/admin/web/partenaire, aucune migration de la base habituelle et aucun déploiement.
