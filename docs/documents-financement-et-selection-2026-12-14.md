# Documents : visibilité financière et sélection complète

Date : 14 décembre 2026. Périmètre : application mobile, API `pro-services` et admin. Aucun déploiement ni modification de la base habituelle.

## Problèmes traités

- Les montants apparaissaient après les informations de traitement ; le devis ne portait qu'un total, sans ventilation exploitable par document ni consignes dédiées de remboursement.
- Le formulaire proposait une pagination du catalogue et un bouton « Continuer » indépendant. Il était possible de quitter la sélection après la première page, sans découvrir les autres documents. Cela concernait aussi la modification et les compléments de dossier.

## Parcours visible dans l'application

1. Choisir le véhicule, puis parcourir les documents par pages de quatre. Chaque choix affiche son illustration et le tarif indicatif disponible. Le compteur indique la page et la tranche de documents présentée.
2. Le bouton fixe « Voir les documents suivants » parcourt le catalogue. Sur la dernière page, « Continuer avec ma sélection » mène à la suite du formulaire, sans envoyer de demande. Le retour revient d'abord à la page précédente et conserve les choix.
3. La vérification finale met en avant le coût estimé, le total à crédit et la mensualité indicative sur douze mois. Une seule liste dépliable réunit les documents sélectionnés et leurs prix. Les coordonnées, les corrections et le consentement restent accessibles avant l'envoi explicite.
4. Le suivi présente les informations financières à proximité du statut : estimation avant devis, devis proposé, apport restant, financement en attente, prochaine échéance ou remboursement terminé. Les documents terminés administrativement peuvent conserver un solde à rembourser.
5. L'échéancier affiche les montants contractuels, les restes après versement partiel et les échéances réglées. Le libellé distingue mensualités, versements hebdomadaires et dates personnalisées. Les versements enregistrés sont consultables ; un financement versé au prestataire n'est pas affiché comme un remboursement du demandeur.
6. Le support est accessible depuis l'en-tête du formulaire et du suivi. Ce bouton ouvre l'écran d'assistance existant ; il n'envoie aucun ticket, SMS, appel ou paiement automatiquement.

## Préparation du devis dans l'admin

- Le nouveau formulaire demande le prix convenu de **chaque document demandé**, les autres frais inclus et les consignes « Comment rembourser » : modes réellement acceptés, canal officiel, référence et justificatif nécessaires.
- Les prix individuels et frais doivent totaliser exactement le montant du devis, dans la même devise. L'apport et l'échéancier restent soumis aux contrôles existants.
- L'API conserve ces champs dans le JSON de la version du devis. Ils sont consultables dans l'admin et dans l'application. Une acceptation interdit toujours de remplacer ce devis.
- Aucun nouveau moyen de paiement ni prélèvement automatique n'est créé. Les versements restent enregistrés et vérifiés par l'équipe selon le fonctionnement existant.

## Compatibilité et protections

- Champs ajoutés : `quote.costBreakdown` et `quote.repaymentInstructions`, facultatifs ensemble pour les anciens clients, mais exigés par le nouveau formulaire admin pour les documents. Un devis ancien sans ventilation n'est jamais recalculé à partir des tarifs actuels : l'application signale le détail ou le mode manquant et oriente vers le support.
- Les estimations ajoutent `items` issus de la **même version de tarifs** que le total. Absence de prix ≠ prix nul. Aucun total complet ni simulation de mensualité n'est annoncé lorsqu'un prix manque. Les lectures obsolètes, hors connexion ou relatives à un autre véhicule restent écartées.
- La simulation mensuelle arrondie n'est pas un échéancier contractuel. Les prix avant devis sont les tarifs indicatifs actuels, pas un engagement historique. Les devis acceptés, commissions, soldes, garanties et conditions ne sont pas modifiés.
- Le passage des pages est local à l'interface : aucune écriture réseau. Un double appui ne saute pas une page. Un changement de véhicule ou de catalogue réinitialise le parcours ; si le catalogue change au récapitulatif, il faut vérifier les choix avant un premier envoi. La reprise d'un envoi incertain conserve sa clé et son contenu, sans imposer une nouvelle demande.
- Même mécanisme pour création, modification, complément et renouvellement. Les documents déjà engagés restent verrouillés dans un complément. Aucune nouvelle obligation d'accepter ou de sélectionner tous les documents.
- Pas de migration : extension compatible d'un JSON existant. Validation locale courte sous le verrou déjà utilisé pour le dossier ; aucun appel externe dans la transaction, conformément au guide PostgreSQL consulté.
- Les simplifications concurrentes du suivi (statut compact, listes, informations et contrat repliables) ont été conservées et les tests relancés sur la version combinée.

## Principaux fichiers

Mobile : `features/pro-services/documentFinance.ts`, `DocumentFinanceSummary.tsx`, `DocumentEstimateReview.tsx`, `DocumentSupportLink.tsx`, `ServiceFormReview.tsx`, `ServiceRequestForm.tsx`, `DocumentSelectionStep.tsx`, `useDocumentPages.ts`, `app/services/[id].tsx`, `types/proServices.ts`, `types/documentPricing.ts`. La simplification parallèle emploie aussi `DocumentCaseEstimate.tsx`, `DocumentCostList.tsx`, `useDocumentEstimate.ts` et `CaseDisclosure.tsx`.

Backend : `src/pro-services/document-quote.details.ts`, `pro-service.dto.ts`, `pro-service.types.ts`, `pro-service.policy.ts`, `pro-service.workflow.ts`, `document-pricing.ts` et tests associés.

Admin : `app/(admin)/pro-services/QuoteForm.tsx`, `DocumentQuoteFields.tsx`, `DocumentQuoteSummary.tsx`, `CaseDetail.tsx`, `lib/features/proServices/documentQuoteCosts.ts`, `types.ts`, tests `documentQuoteCosts.test.cjs` et fixture `documentPacks.test.cjs`.

## Vérifications et limites

- Backend : 83 tests réussis dans 10 suites `pro-services` ; les 33 tests SQL ignorés dans ce lancement sont exécutés séparément avec le contrôle de migration, soit **34 tests PostgreSQL réussis** sur un cluster temporaire. Vérifications : ventilation exacte, doublons, champs manquants, périmètre propriétaire, persistance du JSON, gel après acceptation, devis → acceptation → apport → financement → remboursements partiels et solde. Le parcours complet financier utilise des doubles de stockage ; la persistance et les verrous sont contrôlés séparément sur PostgreSQL.
- Admin : **267 tests réussis**, dont saisie obligatoire, calcul exact, prix absent, somme incohérente et compatibilité des anciens devis. Aucun formulaire connecté à une base réelle n'a été soumis.
- Mobile : **91 tests ciblés réussis** du financement, des estimations et des formulaires, avec scénarios de création/modification/complément/renouvellement, retour, double appui, changement de catalogue, verrouillage et reprise incertaine. Il ne s'agit pas d'une exécution de toute la suite mobile.
- TypeScript mobile/admin/backend et lint ciblé réussis. Contrôle de taille : **1 567 sources, aucune au-dessus de 400 lignes**. Frontières réseau et contrôles de diff validés.
- Prévisualisations locales React Native Web, uniquement données synthétiques : suivi en remboursement et soldé, récapitulatif avec prix complets/partiels/indisponibles, à 390 × 844 et 320 × 568 avec textes ×2. Pas de débordement horizontal ni contrôle inaccessible dans les scénarios vérifiés. Le premier récapitulatif imposait 229 px de défilement en taille normale ; après regroupement des listes et allègement, ses trois scénarios n'en imposent plus. Les textes ×2 restent défilables ; aucune taille de police utilisateur n'est bloquée.
- Le premier lancement Chromium sous restriction a expiré ; le lancement local autorisé a réussi. Les premières fixtures admin nécessitaient le nouveau composant de résumé ; elles ont été mises à jour sans retrait des contrôles métier.
- La sélection des documents a également été prévisualisée aux deux formats : quatre choix illustrés, compteur et action suivante visibles sans défilement à 390 × 844 ; défilement conservé à 320 × 568 avec textes ×2, sans débordement horizontal. Le parcours interactif des pages et la validation finale sont vérifiés par les tests JavaScript, pas par ces captures statiques.
- Ces rendus web ne qualifient pas Yoga, VoiceOver/TalkBack, iOS ni Android. Aucun essai physique, aucune certification contre les crashs ou la chauffe. Node local 24.11.0 reste inférieur au minimum déclaré du projet (24.22.1). Aucune publication, aucun envoi réel ni paiement réel.
