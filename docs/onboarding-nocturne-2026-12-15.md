# Onboarding nocturne — 15 décembre 2026

## Périmètre et problème

L'utilisateur demande de reprendre les trois écrans du visuel fourni : découverte des trajets, confiance et partage des frais. L'ancienne route `app/onboarding.tsx` n'affichait plus de diapositives ; elle redirigeait vers la bienvenue. Cette modification rétablit une introduction facultative pour les visiteurs, sans remplacer la bienvenue ni le formulaire d'authentification.

## Solution appliquée

- Trois étapes illustrées, fond presque noir, identité orange, titres courts et bouton principal orange.
- Navigation « Suivant », retour à l'étape précédente et retour Android ; « Commencer » et « Passer » ouvrent la bienvenue existante. Aucune création de compte automatique.
- Boutons maintenus sous la zone de contenu. Tailles de texte natives respectées ; défilement de secours pour les grandes polices et le paysage.
- Illustrations locales optimisées, une seule scène montée à la fois, plus le logo existant. Dimensions explicites pour éviter la régression d'image invisible liée aux dimensions intrinsèques des assets natifs.
- Fondu natif de 180 ms à l'entrée/changement d'étape, désactivé lorsque la réduction des animations est demandée. Aucun défilement automatique ni animation en boucle. Arrêt et retrait des écouteurs à la sortie.
- Textes informatifs : consulter profils et avis, choisir parmi les moyens de paiement acceptés. Pas de promesse de sécurité absolue, faux avis chiffrés ou offres réservables fictives.

## Entrée, persistance et régressions évitées

`app/auth-entry.tsx` conserve la priorité de la session authentifiée (accueil) et du parcours d'inscription/OTP récupérable (authentification). Le retour depuis une inscription reprise passe directement à la bienvenue.

Pour un invité sans parcours à reprendre, `AuthEntryExperience` vérifie une préférence locale non sensible. Après « Passer » ou « Commencer », la complétion est mémorisée immédiatement puis enregistrée en stockage local. Aucun compte, token, droit d'accès ou consentement n'est déduit de cette préférence.

- Lecture limitée à 600 ms : en cas d'erreur/délai, la bienvenue reste accessible ; un résultat tardif ne peut pas remplacer l'écran.
- Échec/attente de l'écriture : aucune attente imposée à l'utilisateur, complétion conservée pour le processus courant. Après un redémarrage et un échec de persistance, l'introduction peut être reproposée.
- Protection synchrone contre deux appuis sur le même rendu ; achèvement exécuté une seule fois.
- Les anciens liens `/onboarding` continuent d'emprunter l'entrée contrôlée par la session, sans boucle.
- L'introduction sera proposée une fois aux invités existants sans préférence enregistrée ; elle n'est pas imposée à une session connectée.
- La bienvenue, création de compte, connexion, liens légaux, explication de localisation et préférences d'annonces restent inchangés.
- Aucun appel HTTP, GPS, permission, paiement, SMS ou push ajouté. Aucun changement backend, Metro, configuration ou déploiement.

## Fichiers

- `app/auth-entry.tsx`, commentaire de `app/onboarding.tsx`.
- `features/auth/AuthEntryExperience.tsx`, `AuthOnboarding.tsx`, `onboardingPreference.ts`, `onboardingSlides.ts`, `onboardingStyles.ts`, `useOnboardingMotion.ts`.
- Tests : `tests/authOnboarding.test.js`, `tests/onboardingMotion.test.js`, ajustements de `tests/startupSession.test.js` et `tests/authFlowDraft.test.js`.
- Aperçus : `scripts/preview-onboarding.cjs` ; préparation des assets : `scripts/prepare-onboarding-assets.cjs`.

## Visuels et provenance

Illustrations générées avec l'outil intégré **imagegen**, mode génération (`stylized-concept`), et non via CLI/API. L'image jointe sert de référence de direction artistique, pas de fond d'écran contenant des contrôles figés. Les textes, boutons et indicateurs sont de vrais composants React Native.

Fichiers finaux, JPEG 1 024 × 1 024, qualité 85 :

- [Recherche à Kinshasa](../assets/images/onboarding-find-kinshasa.jpg) : 232 215 octets.
- [Conducteur et véhicule](../assets/images/onboarding-driver-kinshasa.jpg) : 211 709 octets.
- [Trajet partagé et paiement](../assets/images/onboarding-payment-kinshasa.jpg) : 191 628 octets.

Total des trois assets : **635 552 octets**, hors logo déjà existant. Conversion/compression effectuées avec la dépendance locale Jimp utilisée par les outils Expo ; aucune nouvelle dépendance ajoutée. Les originaux générés sont conservés hors bundle. Ces poids ne constituent pas une mesure mémoire/FPS native.

### Prompts finaux utilisés

#### Visuel 1

```text
Asset type: mobile onboarding hero illustration, square 1024x1024. Create a premium cinematic digital painting with realistic detail for a Kinshasa carpooling app. A young adult Black Congolese man in an understated burnt-orange shirt, viewed three-quarter from behind at left, holding a smartphone showing a simple glowing map without any text. The city of Kinshasa stretches toward the Congo river at blue hour in the background; low-rise urban architecture, sparse taller buildings, warm streetlights. An elegant glowing amber-orange route winds through the streets to a single luminous location pin on the right. Clear one-scene composition, man and phone fully readable in central 70%, atmospheric dark navy and near-black shadows, warm orange light, welcoming and contemporary. Reserve top 12% for a subtle dark sky and bottom 15% in soft near-black shadow for native UI overlay. Edge-to-edge illustration only. No typography, no logos, no watermarks, no UI panels/cards, no buttons, no phone frame surrounding the composition, no collage.
```

#### Visuel 2

```text
Asset type: mobile onboarding hero illustration, square 1024x1024. Create a premium cinematic digital painting with realistic detail for a Kinshasa carpooling app, matching a dark navy/near-black and warm amber-orange onboarding series. A friendly adult Black Congolese driver in a neat casual shirt stands alongside a modern clean silver sedan, smiling naturally toward the viewer. Three-quarter front view of the car, both driver and car comfortably within central 70%, unmistakably visible. Background: authentic Kinshasa urban avenue, low-rise buildings and palms in soft focus, golden dusk fading into blue-hour sky. One small tasteful luminous gold shield/check emblem floats above the car as a symbolic safety motif, without text or numbers. Crisp focus on car and driver, warm rim lighting, deep cinematic shadows, grounded proportions. Top 12% and bottom 15% dark enough for native UI overlays; no black stripe. Single cohesive scene, not a collage. No typography, no logos, no license plate text, no watermarks, no fake reviews/ratings, no UI cards/buttons, no outer phone frame.
```

#### Visuel 3

```text
Asset type: mobile onboarding hero illustration, square 1024x1024. Create a premium cinematic digital painting with realistic detail for a Kinshasa carpooling app, same dark near-black/navy and warm amber-orange look as a travel onboarding series. Show through the front windshield of a clean modern silver sedan a friendly Black Congolese male driver and two adult Black Congolese passengers smiling naturally, safe seated posture, city lights in the background at dusk. In the lower-left foreground, a cropped hand holds a smartphone with a simple abstract payment check symbol and warm glow on the screen, no text or amounts. A single subtle amber route curve links the smartphone visually to the shared car ride. Composition is an elegant single scene, central 70% contains the people, windshield and phone, not a collage or infographic. Warm welcoming gold light, restrained cinematic realism. Top 12% fades to dark evening sky and bottom 15% to near-black shadow for native UI overlays. No typography, no logos, no currency icons or price labels, no watermark, no UI cards/buttons, no surrounding device frame.
```

## Vérifications réalisées

- **117 tests JavaScript réussis** : introduction et persistance, erreurs/attentes du stockage, double-appui, retour Android simulé, focus/nettoyage, réduction des animations, bienvenue, session au démarrage, reprise d'inscription/OTP, reprise de trajet actif et navigation retour.
- TypeScript `tsc --noEmit` réussi ; ESLint ciblé sans erreur, avec deux avertissements préexistants `no-redeclare` sur la déclaration globale `Buffer` dans `startupSession.test.js` et `authFlowDraft.test.js` (lignes inchangées).
- Contrôles des frontières réseau et taille des sources réussis : 1 574 sources, aucune au-delà de 400 lignes.
- Contrôle de différences ciblé sans erreur de whitespace.
- Aperçus du composant réel par React Native Web, capture Chrome headless local, sans backend : sept cas, images chargées et dimensionnées, aucun débordement horizontal, boutons visibles et zones d'appui d'au moins 44 px. Titres/descriptions accessibles par défilement si nécessaire.
- Vérification visuelle des trois étapes, du petit écran, des grandes polices et de la tablette. L'aperçu remplace les API natives et le fondu par des doublures : il ne valide pas leur rendu natif.

| Aperçu | Format | Débordement vertical du contenu |
| --- | --- | --- |
| Étapes 1, 2 et 3 | 390 × 844, zones sûres 47/34 | 0 px |
| Petit écran | 320 × 568, zones sûres 24/24 | 0 px |
| Texte 200 % | 390 × 844 | 137 px, actions fixes |
| Paysage | 844 × 390 | 145 px, actions fixes |
| Tablette | 768 × 1024 | 0 px |

Reproduction locale : `node scripts/preview-onboarding.cjs "C:/Program Files/Google/Chrome/Application/chrome.exe"`. Rapports et captures ignorés par Git dans `.expo/onboarding-preview/`. Le premier lancement sous restrictions a expiré sur `Runtime.evaluate` ; la relance headless locale autorisée a réussi. Avertissement Web préexistant concernant `pointerEvents`, sans échec de rendu.

Commande de tests :

```text
node --test tests/authOnboarding.test.js tests/onboardingMotion.test.js tests/authWelcome.test.js tests/startupSession.test.js tests/authFlowDraft.test.js tests/authNavigationSession.test.js tests/activeRideResume.test.js tests/homeBackNavigation.test.js
```

## Limites et recette native restante

Aucun essai physique iOS/Android, build natif, déploiement, mesure mémoire, FPS ou thermique effectué. Les tests d'animation et du retour Android sont JavaScript avec API natives simulées. Le runtime local Node 24.11.0 est inférieur à la plage déclarée `>=24.22.1 <25`.

Sur une installation **de test** sans session ni préférence d'introduction : vérifier les trois étapes, retour Android, « Passer » à chaque étape, « Commencer », puis connexion et inscription. Revenir à la bienvenue/rebooter doit conserver la complétion ; une session déjà connectée doit aller directement à l'accueil. Contrôler aussi VoiceOver/TalkBack, grandes polices, rotation, barres système et réduction des animations. Ne pas effacer les données d'un utilisateur réel pour cette recette.

