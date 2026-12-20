# Audit des interactions entre mobile, backend et admin

**18 décembre 2026 · Zwanga · Recette locale**

## Décision proposée

**Suspendre la validation finale de la mise à jour.** Le circuit de réservation et de financement passe les scénarios HTTP testés. La modification d’un trajet dans l’admin peut décaler son départ même sans toucher à la date. Un dossier peut aussi rester obsolète dans l’admin après une action du demandeur. Quatre assertions de la passe générale du backend et une assertion PostgreSQL supplémentaire restent en échec. Les vérifications complémentaires ci-dessous orientent vers des tests qui ne reproduisent plus les règles courantes. Aucun de ces cinq échecs ne suffit à conclure à un crash sur téléphone ou à une panne en production.

Les sources de travail des trois dépôts comportaient déjà des modifications. Les révisions de base étaient `0249b9c` pour le mobile, `65f88ea` pour le backend et `8a10b99` pour l’admin. Les constats s’appliquent aux fichiers présents lors de l’audit. Aucune logique métier, règle de permission, migration de la base habituelle ni configuration de diffusion n’a été modifiée.

## Écarts et priorités

### 1. Un enregistrement peut avancer le départ d’une ou deux heures — priorité haute

**Reproduction.** Le script [probe-admin-trip-edit.cjs](../scripts/audits/probe-admin-trip-edit.cjs) exécute les fonctions du composant `RidesPage` avec des hooks simulés, ouvre « Modifier » et soumet le formulaire sans toucher à l’horaire. Il capture la requête RTK `PUT /admin/trips/:id` et valide son corps avec le vrai `UpdateTripDto` de Nest. L’essai s’arrête avant écriture en base.

| Fuseau du poste admin | Départ initial UTC | Départ envoyé UTC | Écart |
| --- | --- | --- | --- |
| UTC | 09 h 00 | 09 h 00 | 0 min |
| Africa/Kinshasa | 09 h 00 | 08 h 00 | −60 min |
| Africa/Lubumbashi | 09 h 00 | 07 h 00 | −120 min |

**Cause et impact.** Dans `zwanga-admin/app/(admin)/rides/page.tsx:94–105,128–129,474`, le formulaire coupe une chaîne UTC à la minute pour remplir `datetime-local`. À l’envoi, le navigateur interprète cette valeur comme une heure locale. Le décalage dépend du poste de l’opérateur. La valeur passe la validation. Le backend transmet la modification au service des trajets et réaffecte la date (`src/admin/admin.service.ts:1041`, `src/trips/trips.service.ts:1202`). Si la mise à jour passe les autres contrôles, elle peut déplacer le départ et l’arrivée estimée affichés au passager. Elle peut aussi provoquer un conflit de planning. Aucun trajet réel modifié ou identifié comme affecté.

**Action recommandée.** Avant correction, éviter les modifications depuis cette fiche. Afficher la date dans le fuseau explicitement retenu, effectuer une seule conversion à l’envoi et omettre la date si elle reste inchangée. Conserver les secondes de la date source. Tester aussi minuit, une modification de prix seule et un changement d’heure volontaire. Vérifier l’historique avant toute correction de données existantes.

### 2. L’admin propose de modifier des trajets verrouillés — priorité moyenne

**Reproduction.** Le même script retrouve un bouton « Modifier » actif sur les trajets terminés, annulés et expirés. Pour ces trois états, `assertTripDetailsEditable` refuse avec `TRIP_NOT_EDITABLE`. L’admin appelle ce chemin via `AdminService.updateTrip`. Le bouton « Désactiver » est également proposé pour certains trajets terminés ou expirés. Les mises à jour de l’admin passent par les contrôles du conducteur.

L’essai SQL `test/trip-update-schedule-postgres.ts:199–215` attendait `DRIVER_SCHEDULE_CONFLICT` lors de la remise à venir d’un trajet terminé. Il reçoit `TRIP_NOT_EDITABLE` avant le contrôle du créneau. Ce refus est cohérent avec la politique de cycle de vie. Les essais de conflits entre modification d’un trajet modifiable et acceptation d’une demande réussissent.

**Action recommandée.** Aligner les boutons avec `src/trips/trip-lifecycle.policy.ts:5` et les transitions permises dans `src/trips/trips.service.ts:1122–1175`. Garder le détail en lecture seule pour les états terminaux. Remplacer l’attente obsolète par le refus de modification et vérifier l’absence d’écriture. Ne pas lever le verrou pour satisfaire le test.

### 3. Le rendez-vous confirmé peut rester « Proposé » dans l’admin — priorité haute

**Reproduction avec RTK Query.** Le contrôle `adminReopen` utilise la définition de requête de l’admin et son cache Redux, avec un transport simulé. Il ouvre le dossier, retire l’abonnement, change la réponse côté serveur de `proposed` à `confirmed` puis rouvre immédiatement le même dossier. Une seule lecture a eu lieu pour ces deux ouvertures. Le statut observé reste `proposed`. Une demande explicite de rafraîchissement produit la deuxième lecture et affiche `confirmed`. Le script signale ce résultat par `FINDING adminReopen`. Il ne reproduit pas le rendu dans un navigateur.

**Explication.** Le mobile relit le détail actif toutes les 30 secondes et à la réouverture. Ses invalidations restent dans le store du téléphone. Le composant de détail de l’admin réutilise le cache sans imposer de relecture. Le bouton de nouvelle tentative est conditionné par une erreur. Le service serveur rejette les identifiants de créneau périmés. Un opérateur peut néanmoins prendre une décision sur une information ancienne.

**Action recommandée.** Relire la fiche à l’ouverture, proposer une actualisation accessible et rafraîchir la liste après une modification externe. Pendant l’affichage actif, préférer un événement d’invalidation ou une relecture bornée. Après conflit, conserver les données saisies et afficher le dernier créneau avant toute nouvelle action. Tester aussi une demande de report, deux agents simultanés et un retour d’arrière-plan.

- Admin dans `app/(admin)/pro-services/CaseDrawer.tsx:19,88`, `app/(admin)/pro-services/page.tsx:51` et `lib/features/proServices/proServicesApi.ts`.
- Mobile dans `app/services/[id].tsx:60`, `hooks/useDisplayReads.ts:11` et `store/api/proServicesApi.ts:89`.
- Backend dans `src/pro-services/document-intake.service.ts`, méthode `appointment`. La publication de la réponse en temps réel n’a pas été observée dans cette méthode.

### 4. La recherche de dossiers et le CSV couvrent une seule page — priorité moyenne

**Inspection du code.** Le DTO `ListServiceCasesDto` accepte uniquement le statut et le curseur. Le serveur charge 21 lignes, en affiche 20 et conserve la suivante pour la pagination (`src/pro-services/pro-service.store.ts:290–318`). Les filtres nom, téléphone, période et document sont appliqués ensuite par `app/(admin)/pro-services/page.tsx:51–123`. Le CSV reprend ces lignes. La page précise cette limite. L’opérateur peut chercher une demande existante et voir une page vide si elle se trouve plus loin. Le type de requête de l’admin déclare déjà des critères que le serveur ne traite pas.

**Action recommandée.** Appliquer les critères côté serveur avant le curseur. Exporter toutes les pages correspondant aux mêmes filtres en conservant la pagination de l’écran. Tester une correspondance unique après la vingtième ligne, deux dates identiques, une dernière page partielle et un export sans doublon.

### 5. Quatre tests de la passe générale du backend contredisent les règles actuelles — bloquant pour la recette automatisée

| Test en échec dans `zwanga-backend/src` | Résultat vérifié | Correction recommandée |
| --- | --- | --- |
| `bookings/destination-changes/booking-destination-changes.service.spec.ts:160` | Le scénario déplace uniquement le conducteur. `progression/automatic-dropoff.service.ts:170–184` exige deux GPS récents et le passager à 40 m au plus de sa destination. Le rejeu ciblé refuse l’ancienne destination, l’absence de GPS passager, une position périmée et un passager éloigné. Avec les deux positions récentes à destination, il confirme une seule fois. | Alimenter les deux GPS dans le cas positif et garder les refus séparés. Conserver le contrôle de paiement et la confirmation manuelle. |
| `admin/admin-user-finance.controller.spec.ts:17` | Le test attend le rôle admin pour l’ajustement. `admin/admin.controller.ts:423–428` exige le super-admin et un OTP financier. `zwanga-admin/app/(admin)/tokens/page.tsx:70,511,620` applique les mêmes conditions. Consultation et rattachement de parrain gardent leurs droits propres. | Scinder les assertions par action. Conserver le rôle renforcé et tester le refus sans OTP. |
| `background-jobs/entrypoints.spec.ts:39` | L’assertion exige tous les appels sans argument. `background-jobs/jobs.handlers.ts:33–34` indique explicitement `bullmq` au worker des stores. `store-management/store.worker.ts` utilise par défaut `api_cron`. | Vérifier séparément les exécuteurs et le nombre d’appels. Conserver la distinction cron et file de travaux. |
| `app-updates/installation-update-delivery.spec.ts:116` | Le faux reçu ne contient pas la marque de prise en charge émise par `notifications/notifications.service.ts:1502`. Le dépôt simulé n’implémente pas la mise à jour conditionnelle. La simulation attend aussi une mutation de l’objet initial. Avec une prise en charge valide et une ligne modifiée, le rejeu cible uniquement l’ancien jeton. Sans cette marque ou après perte du verrou, aucune révocation. | Simuler la réservation réelle du reçu et le nombre de lignes modifiées. Vérifier la mise à jour enregistrée et le filtre sur l’ancien jeton. |

### 6. Les tests de répartition utilisent un schéma partiel — priorité moyenne

Pendant le relais des demandes, le service journalise des recherches d’approche ignorées car la colonne `approachCheckedPosition` manque. Le montage de `src/trip-requests/dispatch/sequential-dispatch.postgres.spec.ts` applique une sélection de migrations qui omet `1780000153000-DriverApproachDispatch`. Le service peut donc réussir la répartition principale en sautant cette branche. Les sept tests de `approach-dispatch.spec.ts` réussissent séparément, dont quatre avec PostGIS, création de colonne, déplacements, temporisation et retour arrière. La présence de cette colonne en production reste à vérifier.

**Action recommandée.** Mettre à niveau le schéma de la suite complète, vérifier qu’un déplacement admissible relance bien une recherche et faire échouer ce scénario si la recherche est ignorée. Conserver un cas de compatibilité avec l’ancien schéma.

### 7. Contrats HTTP et temps réel — dette de maintenance

Le script [audit-api-contracts.cjs](../scripts/audits/audit-api-contracts.cjs) lit l’arbre syntaxique TypeScript sans charger les modules métier. Il a extrait 844 couples verbe et chemin des décorateurs Nest, alias compris. Il compare les segments et le verbe des requêtes RTK repérables dans `store/api` et `lib/features`.

| Client | Variantes internes examinées | Correspondances directes | Écarts à classer | Définitions non résolues |
| --- | ---: | ---: | ---: | ---: |
| Mobile | 314 | 300 | 14 | 6 |
| Admin | 274 | 272 | 2 | 12 |

- **Mobile.** Trois appels Mapbox exclus. Les 14 écarts concernent dix déclarations `/safety/trip-security/*`, deux anciennes vérifications `/auth/verify-phone` et `/auth/verify-kyc`, `POST /trips/:id/book` et `GET /users/:id`. Aucune utilisation directe des hooks ou des points d’entrée correspondants n’a été trouvée dans les écrans et services examinés. Vérifier les usages dynamiques avant de les retirer. Rien ici ne démontre une indisponibilité du SOS ou du parcours courant de réservation.
- **Admin.** Les deux écarts proviennent des branches dynamiques de `mobileOperationsApi.ts:259` et `storesApi.ts:365`. Les trois actions de campagne et les cinq familles de ressources des stores ont des routes correspondantes après vérification manuelle.
- **Limites.** Les 18 définitions difficiles à résoudre comprennent des fonctions auxiliaires, mutations à verbe variable et exports. Les actions de rendez-vous ont été rejouées en HTTP. Le compteur ne couvre pas systématiquement `queryFn`, les appels directs, le proxy, le déploiement des modules Nest, les rôles, les charges utiles ou les réponses. Les résultats ne constituent pas un taux de disponibilité.
- **Messagerie.** Les abonnements de salon et événements de message, d’alerte trajet et de session expirée sont concordants à la lecture de `services/chatSocket.ts`, `hooks/chat/useChatRealtime.ts`, `src/chat/chat.gateway.ts` et des services de diffusion. La reconnexion invalide les données de la conversation ouverte. La bascule réelle entre Wi-Fi et réseau mobile reste à exercer.

**Action recommandée.** Comparer les routes réellement montées et des exemples de requêtes des deux clients en intégration continue. Pour les alertes et la messagerie, tester deux sessions concurrentes, un accusé perdu, une reconnexion et un changement de compte.

## Parcours testés

| Domaine | Exercices effectués | Portée et réserves |
| --- | --- | --- |
| Connexion | Inscription, OTP lié au numéro, perte ou expiration de preuve, réinitialisation, révocation de session, réponse pour numéro inconnu | 6 scénarios en HTTP avec SQL, Redis et fournisseur SMS factice |
| Réservation | Offre de prix, consentement mobile, ancien client, refus et libération des places, trois acceptations en concurrence, perte de réponse, rollback et lecture après retrait des droits | 10 scénarios de réservation. Vrais contrôleurs HTTP et SQL, invalidation avec cache en mémoire |
| Demande et sélection du conducteur | Invitations successives, refus, échéance réelle, ciblage, annulation, concurrence entre travailleurs, retrait des anciennes alertes sur un historique de 211 000 notifications | PostgreSQL, PostGIS et Redis temporaires. Contrôles sur les états et requêtes. Les deux scénarios interprojets de relais avec et sans expiration passent, depuis la création HTTP jusqu’à l’action mobile simulée. Les délais d’acheminement des alertes sur téléphone restent inconnus |
| Publication et suivi admin | Le filtre `lifecycleStatus` circule de `app/(admin)/rides/page.tsx` à `lib/features/trips/tripsApi.ts:111` et `src/admin/admin.controller.ts:690`. `src/admin/admin.service.ts:1019–1028` filtre avant pagination | Relecture de la chaîne de code. Les données réellement affichées sur les stores et en production n’ont pas été consultées |
| Arrêts, reprise et paiement | Retrait d’arrêt, reprise après refus de destination, arrivée avant paiement, paiement avant arrivée, concurrence de clôture, repli jetons vers cash | 7 tests d’interruption, 35 de reprise, 7 d’arrivée et paiement, 7 d’assistance à l’arrivée et 16 de repli. Persistance temporaire, aucun encaissement réel |
| Crédit | Devis, consentement, révision des taux, échéancier et solde, droits, KYC, réponse perdue puis nouvel essai | 8 scénarios d’intégration. Écrans et requêtes mobiles exercés en JavaScript, HTTP et SQL réels |
| Commerce | Formulaire admin, produit public, choix mobile, accord de l’admin, paiement simulé avant remise, remise commerciale et rapprochement des soldes | 9 scénarios. La chaîne admin → API → base → mobile a été exercée avec des callbacks et requêtes RTK des applications |
| Contrats de documents | Coexistence des anciens devis et du dépôt signé, prix par document, concurrence, modification, annulation et recréation, signature, pièces, rendez-vous et historique | 39 tests SQL. En complément, 5 requêtes HTTP de rendez-vous issues des définitions RTK testent les rôles et les DTO Nest avec session et service métier simulés. Les deux réponses possibles sont testées séparément. Pas de vérification des originaux |
| KYC, assistance, notifications | Revue KYC, conversations et assistance, boîte de notifications, reçus Expo, annonces de version, installations et gestion des stores | Respectivement 6, 3, 8, 11, 6, 9 et 21 tests SQL. Aucun fournisseur réel contacté pour envoyer une notification, soumettre un document ou publier une version |
| Finance conducteur | Réserves, commissions et contraintes SQL, retraits et cohérence du solde | 161 tests de finance et 3 de retraits. Les 3 comparaisons avec une ancienne image du backend sont ignorées, faute de révision de production attestée |

## Bilan d’exécution

Les groupes ci-dessous se recoupent. Les résultats ne doivent pas être additionnés pour établir un total de scénarios utilisateur. Les tests PostgreSQL conditionnels ignorés pendant la passe Jest générale ont été rejoués en partie dans des processus séparés.

| Contrôle | Résultat observé |
| --- | --- |
| Mobile, `node scripts/check-release.cjs` | TypeScript, ESLint, limites réseau, taille des sources et cohérence des sources natives réussis. 5 021 réussites, 0 échec, 1 test ignoré faute de Ruby sur 5 022 |
| Admin | TypeScript réussi, 377 tests dans `tests` et 101 dans `app` et `lib`, soit 478 réussites |
| Backend, TypeScript et tests Node | Compilation sans émission réussie. 157 tests d’architecture et d’outils de simulation réussis |
| Backend, Jest général | 6 071 réussites, 4 échecs et 2 077 ignorés dans cette configuration. 479 suites réussies, 4 en échec, 99 ignorées |
| Intégration interprojets, `node scripts/check-integration.cjs` | 33 scénarios réussis sur 33 |
| PostgreSQL ciblé | 124 réussites dans 9 suites, puis 223 dans 7 autres. Trois comparaisons historiques ignorées. Les tests du relais initialement ignorés faute de Redis sont traités séparément |
| Vérification d’approche | 7 réussites sur 7, dont 4 avec PostgreSQL et PostGIS |
| Relais et répartition avec Redis | 310 réussites, 1 échec sur le refus de réouverture d’un trajet terminé, 1 banc de charge optionnel ignoré. Le relais séquentiel compte 129 réussites, la répartition générale 181 |
| Scripts d’audit ajoutés | ESLint réussi. Analyse syntaxique, formulaire de trajet, contrôle HTTP, rejeu GPS et reçu Expo exécutés. Le diagnostic du cache signale une lecture obsolète |

### Reproduction et limites

- Node 24.22.1 utilisé localement. PostgreSQL 18, PostGIS et Redis lancés sur des instances temporaires distinctes avec des données synthétiques. Le premier démarrage Redis du relais a échoué avec un refus de connexion. La relance a utilisé le mécanisme du test d’authentification, configuration transmise à Redis par entrée standard. Les suites SQL ciblées ont été exécutées en série dans chaque groupe, sous Jest avec transformation TypeScript isolée. Le typage des sources du backend a été contrôlé à part.
- Les deux dépôts voisins doivent être nommés `zwanga-backend` et `zwanga-admin` et disposer de leurs dépendances. Depuis le dépôt mobile, lancer `node scripts/audits/audit-api-contracts.cjs` puis `node scripts/audits/probe-interactions.cjs` et `node scripts/audits/probe-admin-trip-edit.cjs`. Ces deux derniers programmes limitent le réseau à la boucle locale. Une sortie `FINDING` indique un problème observé même si le processus aboutit. Les assertions en échec fixent un code de sortie non nul.
- Pour la passe d’intégration, indiquer à `scripts/check-integration.cjs` le répertoire des exécutables de PostgreSQL via `AUDIT_POSTGRES_BIN`. Les suites de répartition nécessitent aussi leur Redis jetable. Les journaux et lanceurs temporaires restent hors du code applicatif.
- Des avertissements du pilote PostgreSQL signalent des requêtes concurrentes sur un même client pendant les suites. Localiser l’origine avec les traces de dépréciation avant une évolution du pilote. Les mesures effectuées pendant des suites en parallèle ne donnent ni latence de production ni capacité maximale.

## Conditions de validation restantes

1. Corriger le formulaire de trajet et vérifier qu’une modification sans changement de date préserve l’instant exact dans chaque fuseau. Retirer les actions interdites sur les trajets verrouillés.
2. Corriger la fraîcheur des fiches et rejouer le rendez-vous dans un vrai navigateur face au mobile connecté à une base isolée. Vérifier aussi la recherche au-delà de la première page.
3. Réaligner les cinq tests avec les règles actuelles et relancer la suite backend. Faire passer la répartition avec le schéma complet, sans recherche d’approche ignorée.
4. Vérifier la compatibilité entre l’image précédente et le schéma cible avant un déploiement progressif, en particulier pour les réserves de commission cash. Un mélange de versions n’a pas été validé ici.
5. Tester une version signée iOS et Android avec deux appareils. Mesurer les transitions du GPS, la reprise après coupure, les alertes en arrière-plan, les doubles actions, la stabilité et la chauffe. Vérifier les symboles et les rapports natifs. Le présent audit n’a lancé aucun appareil, prestataire de paiement réel, envoi réel ou déploiement.
