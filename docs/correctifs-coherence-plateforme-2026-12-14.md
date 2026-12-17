# Correctifs de cohérence — 14 décembre 2026

## Périmètre et état

Corrections locales des constats C01 à C08 de [l'audit du 11 décembre](audit-coherence-plateforme-2026-12-11.md), dans le mobile, le backend, l'admin et le site public. Le portail partenaire n'est pas modifié. Les modifications préexistantes et les travaux parallèles hors périmètre sont conservés.

Aucun déploiement, redémarrage du backend habituel ou de Metro, paiement réel, SMS ou push réel. Aucune migration nouvelle, modification de prix existants ou opération sur la base habituelle. Les essais SQL utilisent des instances temporaires indépendantes, supprimées par leurs fixtures à la fin des tests.

## Solutions appliquées et invariants

### C01 — Suivi partagé fiable

- `zwanga-web/app/track/[token]/usePublicTracking.ts` centralise les lectures : une seule requête simultanée, délai de 10 secondes, annulation au démontage ou au changement de lien, réponses tardives ignorées, nettoyage des temporisations.
- Après une réponse 401, 403, 404 ou 410, les données sont effacées et les lectures cessent pour ce lien. `TripTrackingClient.tsx` retire alors la carte, au lieu de conserver l'indication « En direct ».
- Une erreur temporaire conserve la dernière position avec « Suivi interrompu » et un avertissement visible. La prochaine lecture réussie rétablit l'état courant. Une position de plus de 60 secondes, une lecture périmée ou un trajet terminé n'est pas présenté comme du direct.
- L'expiration connue du lien est contrôlée localement, y compris si le réseau ne répond plus. Le contrôle périodique s'effectue toutes les huit secondes. L'arrêt des lectures sur un trajet terminé est conservé.
- Les tests couvrent aussi le rejeu des effets React, le changement de lien, les doubles clics, les réponses malformées et le retrait effectif de l'iframe dans le composant réel. Il ne s'agit pas d'une recette dans un navigateur connecté.

### C02–C03 — Compléments et renouvellements de documents

- Un complément demandé sur un dossier engagé crée désormais **un dossier lié distinct**, contenant uniquement les documents ajoutés, au statut `submitted`, sans devis ni engagement automatique. L'ancien dossier, son devis, son contrat, ses paiements et ses garanties restent inchangés.
- Depuis un dossier terminé, l'action devient **« Renouveler mes documents »**. Le formulaire peut reprendre un document déjà traité et ajuster les informations du nouveau besoin. Il retire les anciens prix de pack ; l'estimation utilise les tarifs actuels, puis un devis distinct doit être établi et accepté.
- Une création normale est également autorisée après la clôture des dossiers précédents. Une demande encore en attente, rejetée ou annulée doit être reprise, pas dupliquée. Les créations et continuations passent par le verrou du compte, puis celui du dossier : deux clés différentes ne créent pas deux demandes simultanées en attente.
- Le serveur conserve un reçu d'opération avec le nouvel identifiant. Le rejeu d'une même modification après perte de réponse retrouve ce dossier, même si son traitement a progressé. Une même clé avec un autre contenu est refusée. Une erreur de sauvegarde de l'audit annule toute la transaction.
- Le lien `relatedDocumentCaseId` est ajouté par le serveur dans le JSON existant, jamais accepté comme une donnée de confiance fournie par le client. Il est conservé lors des modifications ultérieures du complément. Aucun changement de schéma n'est nécessaire.
- Le mobile suit l'identifiant réellement retourné et propose « Voir le dossier initial ». En cas de demande concurrente, il ouvre le dossier indiqué par le serveur. L'admin affiche le lien et la référence du nouveau dossier dans l'historique.
- **Protection financière conservée :** un dossier lié peut recevoir un devis, mais son acceptation reste bloquée lorsqu'un autre engagement ou remboursement est encore en cours. Les contrôles d'identité, de propriétaire, de consentement et de version du devis ne sont pas allégés.
- **Historique antérieur :** aucun découpage automatique des documents déjà ajoutés avant ce correctif. Ces dossiers doivent être examinés par l'équipe avant un éventuel devis complémentaire ; le contrat historique n'est pas réécrit.

Fichiers backend : `src/pro-services/document-case.continuation.ts`, `document-case.policy.ts`, `pro-service.store.ts`, `pro-service.types.ts`, `document-case.postgres.spec.ts`.

Fichiers mobile : `types/proServices.ts`, `features/pro-services/useProServiceForm.ts`, `ServiceRequestForm.tsx`, `ServiceFormReview.tsx`, `DocumentCaseOverview.tsx`, `app/services/[id].tsx` et tests associés. Les changements préexistants sur le formulaire à étapes, le véhicule et les estimations sont conservés.

Fichiers admin : `app/(admin)/pro-services/CaseDetail.tsx`, `lib/features/proServices/types.ts`.

### C04 — Message de suivi après réouverture

Dans `pro-service.store.ts`, une modification complète remettant le dossier en instruction efface le message courant de l'équipe (par exemple l'ancienne annulation). Ce message reste enregistré dans le détail de l'événement d'audit. Le devis antérieur reste historique et ne peut pas être accepté sans une nouvelle proposition contre le dossier révisé.

### C05 et C08 — Statuts admin et tests

- `no_show` et `boarding_uncertain` disposent de libellés, de filtres et d'un type cohérent dans la liste des réservations et l'historique utilisateur. Un statut futur inconnu ne produit plus un badge vide.
- Les actions autorisées pour chaque réservation restent inchangées.
- Fichiers : `zwanga-admin/lib/features/admin/types.ts`, `lib/features/users/userLabels.ts`, `app/(admin)/bookings/page.tsx`, `tests/bookingStatusContract.test.cjs`.
- Les fixtures de `userDetailsPage.test.cjs` prennent en compte la carte conducteur. `securityConfig.test.cjs` sélectionne les en-têtes globaux par leur route plutôt que leur position ; les assertions de protection sont conservées.

### C06 — Modal de devis de destination

Dans `hooks/destination-change/usePassengerDestinationChange.ts`, fermer le brouillon invalide son calcul en cours. Une réponse ou une erreur tardive ne rouvre plus le modal et ne remplace pas une nouvelle sélection. Changer de réservation ou quitter l'écran invalide également le calcul. Un verrou synchrone empêche une fermeture et un second envoi entre deux rendus React. Le passager doit toujours confirmer explicitement le prix affiché ; aucun changement de destination n'est envoyé par la simple sélection d'un lieu.

### C07 — Attente de session bornée

- `services/sessionWait.ts` borne à huit secondes chaque attente de lecture/renouvellement dans `store/api/baseApi.ts` et respecte le signal d'annulation avant l'appel HTTP.
- Un stockage natif suspendu ou en erreur devient une erreur récupérable pour l'appelant, sans requête anonyme de secours ni déconnexion automatique.
- La file d'écriture native et la protection contre les réponses d'un ancien compte restent intactes. Le délai libère uniquement l'appelant : il ne déverrouille pas une écriture encore en cours. Les résolutions et rejets tardifs sont consommés.
- Cette borne concerne les attentes de l'API commune, pas tous les accès au stockage dans toute l'application. Elle ne prouve pas l'existence ni la disparition d'un blocage natif sur téléphone.

## Vérifications réalisées

Résultats au fur et à mesure de la validation, journaux locaux sous `.expo/correctifs-coherence-2026-12-14-*` (non destinés à la production) :

| Contrôle | Résultat | Portée |
| --- | --- | --- |
| Mobile, première sélection ciblée | 85 tests réussis | Documents, devis de destination, session ; avant les derniers cas complémentaires |
| Mobile, sélection complémentaire finale | 55 tests réussis | Renouvellement, conflit de complément, modals, doubles clics et attente de session ; recoupe la sélection précédente |
| Backend, suites `pro-services` | 9 suites, 68 tests réussis, 32 ignorés | Tests unitaires et transport ; les 32 scénarios SQL sont exécutés séparément ci-dessous |
| Documents sur PostgreSQL isolé | 33 tests réussis | 32 scénarios SQL et 1 test de transport ; concurrence, rejeu, rollback, propriété, devis distinct et parent immuable |
| Admin, suite Node complète | 264 tests réussis | Inclut les quatre fixtures auparavant en échec et le nouveau contrat des huit statuts |
| Site public, suite Node complète | 28 tests réussis | Dont 12 scénarios nouveaux de suivi partagé ; pas de serveur public sollicité |
| TypeScript backend, admin, site | Réussi | Pas de compilation native ni de build de production Next |
| Mobile, suite globale finale | 4 826 réussis, 1 échec de temporisation JVM, 1 ignoré sur 4 828 tests | Le seul test en échec réussit ensuite seul, inchangé ; bilan détaillé ci-dessous |
| Mobile, contrôles statiques finaux | TypeScript, ESLint, limites réseau et tailles réussis | 1 555 sources contrôlées, aucun fichier de plus de 400 lignes ; pas de compilation native |
| Intégrations réservation/crédit/commerce | 27 tests réussis, aucun échec | 10 réservation + 8 crédit + 9 commerce ; HTTP/SQL réels locaux, bases jetables et fournisseurs simulés |
| Authentification HTTP/SQL/Redis isolée | 6 scénarios réussis ; gate intégration code 0 | Aucun SMS réel, protections de preuve et révocation de session conservées |

Le premier gate global mobile a été interrompu après le démarrage des régressions ; il n'est pas déclaré réussi. La suite complète a été relancée avec `node --test --test-concurrency=4 --test-reporter=tap 'tests/**/*.test.js'` : 4 826 réussis, un dépassement de délai d'exécution de la fixture Java `nativeRideRingValidation.test.js`, un test Ruby ignoré (Ruby absent). Le processus global a donc rendu le code 1. La relance isolée de cette fixture, sans modification des délais ni des assertions, réussit en environ 10 secondes, code 0. Cela établit un succès au rejeu, pas la cause certaine du dépassement initial ni un gate global uniformément vert. Les 4 827 cas non ignorés ont chacun une exécution réussie dans cette passe, avec ce rejeu explicitement distingué.

Les contrôles TypeScript/lint/réseau/taille ont été rejoués séparément à la fin, tous avec code 0. La compatibilité URI/Metro, la protection du dev launcher et la parité des sources natives avaient passé dans le gate initial. Le diagnostic `probe-destination-quote-lifecycle.cjs` confirme aussi : modal fermé non rouvert par la réponse tardive, aucun changement envoyé, aucune soumission sur l'ancienne réservation. Les intégrations finales `check-integration.cjs` se terminent avec code 0.

Le contrôle final des processus ne retrouve aucun serveur PostgreSQL/Redis portant les noms de fixtures temporaires examinés. Les services habituels n'ont pas été arrêtés. Les vérifications `git diff --check` sur les fichiers suivis concernés ne signalent pas d'erreur d'espacement ; les avertissements CRLF/LF de Git ne sont pas des échecs fonctionnels.

Le premier démarrage PostgreSQL a été bloqué dans le sandbox. La relance autorisée hors sandbox a réussi, toujours sur une instance jetable. Ce premier essai ne constitue pas 32 régressions applicatives. Les avertissements de PowerShell enveloppant le flux stderr Jest sont distingués du code de sortie réel.

Le guide `supabase-postgres-best-practices` a encadré les transactions courtes et l'ordre des verrous compte → dossier. Aucun changement de contrat financier ni de schéma n'en découle.

## Limites et suites différées

- C09 reste une étape de validation native : aucun APK/AAB release, archive iOS, téléphone ou iPad testé dans cette passe. Aucune mesure de chauffe, FPS, mémoire native, ANR ou crash en production. Les résultats JavaScript ne certifient pas une release.
- Le runtime local est Node 24.11.0, inférieur au minimum déclaré 24.22.1 ; Ruby est absent. Aucune installation ni modification du runtime utilisateur n'a été effectuée. Rejouer le gate complet avec le runtime attendu, puis la recette native avant publication. Le dépassement de délai JVM initial n'est pas effacé du bilan par sa relance réussie.
- C10 : pas de refactorisation générale des gros services de trajet. L'extraction du suivi public et de la continuation des documents reste limitée aux processus corrigés.
- L'audit daté du 11 décembre et son diagnostic ponctuel décrivent l'état antérieur. Les suites de régression et d'intégration listées ici constituent la preuve actuelle ; ne pas assimiler les résultats historiques à une nouvelle exécution.
- Aucun rattrapage des anciennes données contradictoires, des compléments déjà incorporés aux contrats, ni changement de prix en production n'a été exécuté. Ces traitements demandent une vérification métier séparée.
