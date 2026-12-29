# Bilan des cinq sprints Zwanga du 27 décembre 2026

## Décision de recette

Les cinq dépôts locaux ont été modifiés et les parcours ont été rapprochés au niveau des API, des droits, des caches et des migrations. Le résultat peut passer en recette isolée. La validation sur appareils, les essais avec des sessions réelles des portails et la préparation des fournisseurs restent nécessaires avant livraison. Aucun envoi externe, paiement, déploiement, build store ni changement de base partagée pendant cette passe.

La mention « terminée » concerne les critères vérifiables sur le périmètre indiqué. « Partielle » signale une couverture fonctionnelle ou une intégration essentielle encore à vérifier. Les références de fichiers mobiles sont relatives à `zwanga`. Les fiches liées détaillent les fichiers des autres dépôts et les procédures de vérification.

## Couverture des neuf exigences

| Exigence | État | Résultat et limites |
| --- | --- | --- |
| 1. Repère facultatif | Terminée | Création et édition des demandes et publications, y compris les champs partagés avec les réservations. Le lieu reste requis. Les repères existants restent consultables. |
| 2. Sélection d’adresse | Partielle | Sélection directe des suggestions résolues, rejet des réponses périmées et reprise. Gestes, clavier et carte à valider sur les deux systèmes mobiles. |
| 3. Textes et actions | Partielle | Libellés courts pour la localisation, les formulaires, les états des trajets et les nouveaux espaces. Les autres contenus du site et l’ensemble des tailles de texte et langues restent à examiner. |
| 4. Publications sur l’accueil | Terminée | Accès direct à la liste du conducteur, résumé du prochain départ et distinction entre absence de données, chargement et liste vide. Priorité à la course active et aux prises en charge. |
| 5. Équipes et publications | Partielle | Équipes internes, responsables, affectations, historique et circuit de publication séparé. Vérifier le retrait en conditions réelles avec le relais HTTP et les caches du site. |
| 6. Objectifs et rapports | Partielle | Rapports de recrutement terrain, objectifs, comparaisons et export côté admin et Partners. Seuls les indicateurs attribuables aux sources disponibles sont calculés. Aucun historique inventé avant la migration. |
| 7. Disponibilité en trajet | Terminée | Refus serveur pendant un trajet démarré ou en pause. Deux connexions PostgreSQL vérifient la concurrence avec le démarrage. Le GPS et le réseau conservent leurs états indépendants. |
| 8. Contrats dynamiques | Partielle | Modèles versionnés, émission, PDF privé et acceptation simple. La remise depuis les portails authentifiés et le partage natif du PDF restent à valider. |
| 9. Rétention | Partielle | Registre multiappareil, préférences, segmentation, campagne et contrôle avant envoi. Fonction désactivée par défaut. Les coûts constatés, les retraits hors lien et le canal WhatsApp réel nécessitent encore une recette fournisseur. |

## Sprint 1 — Demandes, publications et trajet actif

Les formulaires confondaient un lieu peu précis et une référence obligatoire. La sélection d’une suggestion imposait une confirmation supplémentaire. L’accueil pouvait masquer les publications derrière des priorités opérationnelles. Les commandes de disponibilité déduisaient trop d’informations du seul état de présence.

### Localisation et parcours

- `features/trip-request/requestReference.ts`, `components/trip-request/RequestReferenceField.tsx`, `features/trips/tripEditReferences.ts`, `features/trip-detail/bookingReferences.ts`, `features/trip-detail/TripEditModal.tsx` et les formulaires et hooks de demande, publication, réservation et édition utilisent une suggestion de repère. Un texte fourni reste limité à 200 caractères après nettoyage. Les libellés génériques peuvent ouvrir le champ facultatif. Aucun repère de substitution.
- Dans le backend, `src/trip-requests/trip-requests.service.ts` et `src/trips/trips.service.ts` normalisent les repères vides. Une mise à jour partielle conserve une référence absente du corps de la requête. Les règles de prix, de capacité, de délai, de paiement et de contrôle du conducteur restent en place.
- `components/LocationPickerModal.tsx`, `hooks/location-picker/useLocationPicker.ts` et `app/trip/[id].tsx` distinguent une sélection explicite du simple résultat d’une recherche. Un appui sur une suggestion valide ou un favori résolu transmet le lieu puis ferme le clavier et la fenêtre. Le choix manuel, le GPS et les points à ajuster restent contrôlables. Un échec de résolution ou un refus du parent laisse le choix ouvert. Les réponses tardives et les doubles appuis ne doivent pas remplacer la sélection.
- Le point de prise en charge d’une réservation reste soumis à la limite de 100 m du tracé disponible, avant un éventuel ajustement sur la route. Pas de relâchement de la règle serveur. Les raccourcis locaux restent limités au catalogue réellement présent. La couverture des autres villes doit être qualifiée avant extension.

### Accueil, listes et disponibilité

- `components/home/HomeDashboard.tsx`, `HomeTripsSheet.tsx`, `features/home/homeDriverTripPriority.ts`, `hooks/home/useHomeDriverActivity.ts` et `hooks/trips/useTripsScreenState.ts` réutilisent les données de l’accueil et l’onglet des publications. Le raccourci « Mes trajets publiés » n’affiche ni la commande d’un passager comme publication ni un second exemplaire du trajet déjà mis en avant. Le profil passager conserve son accueil.
- `hooks/trips/useTripsListData.ts`, `features/trips/TripListCards.tsx` et `zwanga-backend/src/trips/trip-history.ts` conservent dans les trajets actifs un départ déjà démarré puis suspendu. Les annulations et les fins restent dans l’historique.
- Dans `zwanga-backend/src/trip-requests/dispatch/dispatch.service.ts`, `dispatch.dto.ts` et `src/trips/trips.service.ts`, le contrôle de disponibilité examine les courses `ongoing` et `upcoming` avec une date de démarrage. La lecture reste possible sans ligne de présence. Le démarrage et les changements explicites de disponibilité prennent le même verrou de ligne sur le conducteur. Une seconde transaction réévalue le trajet après libération du verrou. Depuis le 28 décembre, la présence d’un passager restant à servir et l’ancienneté d’une pause sont également vérifiées, selon les règles du [journal technique](CHANGEMENTS_TECHNIQUES.md). Les mises à jour GPS ne terminent aucune course.
- `GET /driver-dispatch/status` ajoute `activeTripId` lorsqu’on utilise la découverte. Les anciens formats booléens de `PUT /driver-dispatch/presence` restent acceptés. Le serveur refuse une tentative de mise hors ligne en course avec HTTP 409 et `ACTIVE_TRIP_REQUIRES_FINISH`. Il vérifie également l’activation explicite sur `PUT /driver-dispatch/online`. Les chaînes et nombres déguisés en booléens sont rejetés. Une version ancienne peut présenter un message générique. Le contrôle serveur s’applique aussi à cette version.
- `components/home/DriverAvailabilitySwitch.tsx`, `app/driver-availability.tsx` et les entrées de profil affichent le verrou, tout en laissant l’utilisateur gérer les permissions système. Le statut réseau reste distinct. `store/api/driverDispatchApi.ts` et les modules de `store/api/trip` actualisent le cache de présence après démarrage, pause, confirmation d’interruption ou fin, y compris après une réponse perdue. Seuls les quatre instantanés concernés dans `tests/fixtures/sourceExtractions.json` ont été mis à jour. Les tests vérifient explicitement cette invalidation.
- Un changement sur un autre appareil reste visible au prochain rafraîchissement du statut, à la reprise ou à la reconnexion. La protection immédiate repose sur PostgreSQL. Aucun nouveau sondage permanent ni changement des algorithmes de prise en charge ou de dépose.

## Sprints 2 à 4 — Données et droits

1. [Équipes, portraits, rapports et objectifs](SPRINT_EQUIPES.md). Les affectations de comptes internes sont distinctes des droits applicatifs. Les portraits du site proviennent de la seule liste publiée. Le recrutement repose sur le rattachement, en heure de Kinshasa. Les deux portails utilisent les mêmes agrégats serveur. Les objectifs et changements de rôle sont limités aux responsables autorisés. Les commissions restent inchangées. Un rapport indisponible doit laisser les gains visibles.
2. [Modèles et contrats privés](SPRINT_CONTRATS.md). Le super administrateur publie explicitement chaque version. Les PDF et données résolues sont conservés avec la version émise dans PostgreSQL. La route fixe de consultation personnelle précède la route paramétrée des anciens dossiers. Les parcours historiques de devis, rendez-vous et financement restent indépendants. Aucun texte juridique fabriqué.
3. [Installations et relances](SPRINT_RETENTION.md). Le client réutilise l’identité locale d’installation et les transitions de premier plan. Les routes `mobile/retention` et `admin/sms-marketing/retention` et le worker de campagnes réutilisent les services existants. Un jeton retiré reste un indice. Le retour sur un autre appareil, une opposition ou le retrait du consentement bloquent les envois futurs. Une requête déjà envoyée à un fournisseur ne peut être rappelée. Les observations de retour ne démontrent aucune causalité.

## Sprint 5 — Contrôles croisés

### Résultats locaux

| Contrôle | Résultat | Ce qui a été exercé |
| --- | --- | --- |
| Mobile, Node avec deux processus de test | 5 185 réussis, 1 ignoré, 0 échec | Tests JavaScript, rendus simulés et tests JVM avec substituts. Le test de politique Ruby est ignoré sur Windows en l’absence de Ruby. |
| Réservation mobile et backend | 17 réussis | `tests/integration/bookingBackendE2E.test.cjs`, HTTP Nest, authentification, PostgreSQL temporaire, prix, invités, concurrence, libération des places et reprise après arrêt. L’option invité est activée uniquement dans la fixture. |
| Trajets, présence et migrations | 294 réussis dans 8 suites | Validation des entrées, historique, démarrage, refus concurrent, reprise, sélection des conducteurs, ordre et réexécution des migrations. |
| Équipes et contrats | 12 et 12 réussis | Affectations, objectifs, rôles, publication sous contrôle, routes HTTP des contrats, génération et immuabilité des PDF. Certaines gardes sont remplacées en test. |
| Rétention et notifications | 157 réussis dans 5 suites | PostgreSQL temporaire, HTTP, retrait, retours, jetons et fournisseurs simulés. |
| Admin, Partners, site public | 485, 178 et 40 réussis | Suites Node des portails admin et public, Vitest Partners dans 26 fichiers. Données de test, sans session de production. |
| Rendus dans Chrome | 20 contrôles de largeur réussis | Quatre largeurs de 320 à 1 280 pixels. Page publique avec portraits, liste vide et erreur, puis rapports admin et Partners. |
| Typage | Les cinq dépôts passent | TypeScript sans émission. Le contrôle ESLint mobile en mode `--quiet` passe. Ce mode vérifie les erreurs et masque les avertissements. |

Les suites thématiques et les passes successives se recouvrent. Ne pas additionner leurs résultats. Un premier dépassement de délai du test JVM a disparu lors de la réexécution isolée puis de la passe complète à deux processus, sans modifier le délai. Le typage a ensuite révélé un appel obsolète dans le modal de modification, corrigé pour utiliser la signature commune. La passe ciblée après cette correction a réussi sur 117 tests, dont les deux éditeurs, le sélecteur, les transitions de trajet et les contrats de cache.

Les contrôles de largeur utilisent les composants rendus par React et leurs styles locaux avec réponses synthétiques. Chrome sans fenêtre charge ces rendus en boucle locale. Le contrôle compare la largeur du document à celle disponible après déduction de la barre verticale et exige un contenu non vide. La première tentative de collecte avec Chromium a expiré. Le contrôle complet a été repris avec Chrome. L’hydratation Next.js, les interactions sous session et le relais de chaque portail restent à tester.

Le lint ESLint des **fichiers backend entiers reste en échec**. La vérification a porté sur 37 fichiers TypeScript. La comparaison des erreurs signalées avec les lignes ajoutées de `git diff -U0` et les nouveaux fichiers n’en signale plus sur les ajouts. Les fichiers existants contiennent encore des écarts de typage ESLint et de présentation hors de ces lignes. Les corrections de formatage ont été limitées aux ajouts et contrôlées par comparaison de leur arbre syntaxique TypeScript. Aucune règle désactivée. Le contrôle `git diff --check` des fichiers suivis du périmètre passe dans les cinq dépôts.

Le script mobile `scripts/audit-mobile-energy.cjs` simule 30 minutes à un point par seconde avec réponse immédiate. Il compte 40 envois à l’arrêt et 120 en mouvement. Sous Node sur ce poste, la projection et le classement sur index existant ont pris 0,039 ms au 95e centile. Ces résultats ne mesurent ni batterie, ni température, ni fluidité native, ni stabilité en production.

### Matrice de recette

| Cas | Vérification effectuée | Vérification complémentaire avant diffusion |
| --- | --- | --- |
| AC-01 | DTO, services et formulaires avec repère absent, vide, nul ou renseigné. Les points incomplets sont refusés. | Publier puis modifier un trajet, effectuer et modifier une demande, relire chaque lieu depuis un autre compte. |
| AC-02 | Tests du sélecteur, erreurs, réponses concurrentes, reprise et choix manuel. | Sur iOS et Android, tester clavier ouvert, réseau lent, résultat obsolète et point de réservation hors tracé. |
| AC-03 | Rendus simulés des composants modifiés. | Tester petites largeurs, caractères agrandis, VoiceOver et TalkBack. Vérifier que tarifs, consentements et actions sensibles restent lisibles. |
| AC-04 | Priorités, accès à la publication, historique, absence de résultats et mode passager. | Réserver depuis un second compte, actualiser l’accueil, suspendre, reprendre, annuler ou terminer. |
| AC-05 | Publication, révision, contrôle de la liste publique et suppression du portrait. | Vérifier la page publique depuis une autre session avant et après dépublication. |
| AC-06 | Agrégats, attribution, changement de rôle, objectif, absence de dénominateur et CSV de 501 lignes. | Comparer les deux exports avec le même périmètre autorisé et un mois qui traverse une réaffectation. |
| AC-07 | Deux sessions simultanées, refus en pause longue, cas sans présence et retour du choix après clôture. | Deux téléphones sur le compte de test. Démarrer sur A, tenter le changement sur B, couper puis rétablir le réseau. Contrôler la visibilité du suivi côté passager. |
| AC-08 | Concurrence d’émission, révisions, contrôle de session, deux versions et conservation du premier PDF. | Refaire le parcours admin, mobile et Partners et comparer le premier PDF téléchargé avant et après correction. |
| AC-09 | Jeton remplacé, rejet permanent, incident temporaire et plusieurs appareils. | Contrôler la rotation des jetons sur installations de recette distinctes. |
| AC-10 | Retour avant envoi et contrôle au dernier moment. | Remettre un second appareil au premier plan pendant la file de test et vérifier l’exclusion. |
| AC-11 | Retrait d’accord, test obligatoire, révision, exclusions, déduplication et contrôles de campagne. | En environnement fournisseur de test, vérifier l’affichage et la concordance du devis, du modèle et du retrait. Garder les envois payants désactivés. |
| AC-12 | Anciennes écritures, absence de présence, réponse perdue, reprise des sélections et rechargement des listes. | Rejouer avec une ancienne version installée puis avec la nouvelle, y compris lors du retour réseau. |
| AC-13 | Périmètre des membres, tentative interorganisation et retrait d’affectation. | Vérifier le relais HTTP avec deux organisations authentifiées, sur le rapport, l’export, le détail et le téléchargement PDF. |

### Reproduire les contrôles

Depuis le mobile, exécuter `node --test --test-concurrency=2 --test-reporter=spec "tests/**/*.test.js"`, puis `node --test tests/integration/bookingBackendE2E.test.cjs`. Le second essai nécessite les sources backend voisines et les binaires locaux PostgreSQL. Les suites PostgreSQL du backend utilisent les sélecteurs de répertoire de test indiqués dans les fichiers. Vérifier la disponibilité de PostGIS et l’absence de tests ignorés. Employer exclusivement des bases jetables.

Dans le backend, utiliser Jest avec `--runInBand --runTestsByPath` sur les fichiers `operations-sprint.postgres`, `migration-import-order`, `ride-inputs`, `trip-reprogram`, `trips.service`, `dispatch-postgres`, `driver-location-policy` et `trip-start-restart` sous `src` avec le suffixe `.spec.ts`. Les fiches dédiées décrivent les tests complémentaires. Dans Partners, utiliser Vitest avec un seul worker. Dans l’admin et le site, lancer Node sur les tests `.test.cjs` de `tests` et `lib`. Les tests HTTP qui nécessitent un site construit ont une commande distincte.

## Ordre de livraison et retour arrière

1. Préparer une sauvegarde restaurable et une copie de recette avec les versions précédentes. Contrôler l’espace disponible, les délais des verrous et le plan des requêtes sur les gros volumes.
2. Appliquer par le mécanisme verrouillé existant les migrations `1780000184000-TeamOperations`, `1780000185000-PersonalDocuments`, puis `1780000186000-RetentionSignals`. Elles sont enregistrées dans `zwanga-backend/src/database/migrations/index.ts`. Sur un schéma minimal avec données synthétiques, `operations-sprint.postgres.spec.ts` observe trois applications, puis zéro au second passage et des écritures de l’ancien format conservées.
3. Mettre à jour toutes les instances API et workers. Conserver les campagnes désactivées. Tester les permissions sur chaque route et le refus 409 avant de distribuer les clients. Pendant une coexistence de versions, une ancienne instance peut encore accepter une action normalement verrouillée.
4. Livrer en recette l’admin, Partners, le site et le mobile. Vérifier les anciens clients, la configuration de l’API publique, la navigation authentifiée et les points de contrôle de la matrice. Ne publier que des contenus approuvés. Aucune nouvelle infrastructure de file ni nouveau fournisseur de stockage.
5. Les indicateurs serveur `MOBILE_OPERATIONS_ENABLED` et `RETENTION_ENABLED` ainsi que l’option de build `EXPO_PUBLIC_RETENTION_ENABLED` sont distincts. Les paramètres `RETENTION_DAYS`, `RETENTION_WAIT_HOURS` et `RETENTION_MAX_30D` pilotent les délais et le plafond. La configuration du modèle WhatsApp utilise le préfixe `RETENTION_WHATSAPP_`. Activer le suivi progressivement après validation des règles de conservation. Activer les canaux séparément après validation opérationnelle des tarifs, des consentements, des modèles et du retrait. Les prérequis sont détaillés dans la fiche rétention.
6. Observer les erreurs de sélection et de présence, les délais de verrou, les courses suspendues anormalement longues, les refus d’accès, les temps des rapports et des exports, le volume de PDF et des sauvegardes, les exclusions, doublons et réponses fournisseur ambiguës. Utiliser des compteurs agrégés. Ne pas journaliser de position, de contenu de contrat, de numéro ni de jeton. Mesurer les performances natives en recette avant tout engagement sur la chauffe ou les plantages.

En cas d’incident, arrêter les campagnes, contrôler les messages en vol, désactiver les relances et retirer les interfaces concernées avant de revenir aux versions précédentes du serveur. Préserver les tables et historiques et examiner les déclencheurs avec la version antérieure. Ne pas exécuter de migration inverse destructive. Le retour à un backend sans protection de disponibilité réintroduirait le risque en course. Privilégier une correction ciblée de cette règle si elle est en cause.
