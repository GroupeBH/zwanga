# Bienvenue : style nocturne

Date : 15 décembre 2026. Périmètre : écran public avant connexion, sans changement du parcours authentifié.

## Correctif après retour utilisateur : voiture invisible

Le code local de `Image.android.js` et `Image.ios.js` montre que les dimensions de la ressource sont ajoutées avant `props.style`. L'image JPEG de 1 254 × 1 254 conservait donc ces dimensions avec `absoluteFill` seul. La correction dans `AuthWelcomeHero.tsx` renseigne `width` et `height + topInset` explicitement dans le style, avec le cadrage `cover` inchangé. Ni la photo ni la place des éléments ne sont modifiées.

Un nouveau test reproduisant la fusion des styles natifs échouait avant correction (`1254 !== 280`) et passe après correction sur téléphone étroit, téléphone standard, paysage et tablette. La suite ciblée passe désormais **99 tests** ; TypeScript et ESLint ciblé réussissent. L'aperçu web ajoute maintenant les dimensions de l'asset avant les styles et contrôle `photographFitsHero` : vrai pour les six formats, avec les actions toujours accessibles. La première tentative a rencontré un verrou temporaire du profil Chrome ; une relance avec un autre profil temporaire a réussi.

L'absence de dimensions dans l'ancienne fixture explique pourquoi le rendu web précédent n'avait pas mis en évidence ce défaut. Ce renforcement de la fixture ne remplace toujours pas une validation sur iOS/Android ; aucune capture physique de ce correctif n'a été réalisée.

## Demande et réalisation

L'utilisateur a fourni une référence avec Kinshasa de nuit, une voiture, un itinéraire lumineux, une fiche de trajet translucide et deux actions sur fond noir. Le guide frontend a orienté la composition pleine largeur, la suppression des cartes d'avantages et les textes courts. Les effets continus, carte GPS et flou natif ne sont pas nécessaires : ils ne sont pas ajoutés.

- `features/auth/AuthWelcomeHero.tsx` : image locale, dégradé statique, logo existant et fiche explicitement marquée « Exemple ». L'ensemble est une illustration non interactive avec une description accessible, pas une offre réelle ni un tarif garanti.
- `features/auth/authWelcomeStyles.ts` : palette sombre limitée à cet écran, avantages en deux colonnes ou une selon la largeur/taille du texte, actions de 44 px minimum. Le bouton principal est un peu plus sombre que sur la référence pour conserver un contraste d'au moins 4,5:1 avec son texte blanc.
- `features/auth/AuthWelcome.tsx` : nouvelle composition et textes courts. Hauteur du visuel adaptée à l'espace disponible ; défilement conservé sur petits écrans, paysage et grandes polices. Barre système claire uniquement au focus. Les textes et boutons fonctionnels ne sont pas intégrés dans l'image et conservent la mise à l'échelle utilisateur.
- `components/UpdateAnnouncementsChoice.tsx` et `GuestUpdateNotice.tsx` : apparence sombre facultative, apparence claire inchangée par défaut. Le choix des annonces est repliable mais reste monté pour ne pas réinitialiser son verrou lors d'un enregistrement ; aucune nouvelle demande d'autorisation automatique. L'annonce d'une version disponible n'est pas cachée dans cette section.

## Comportements conservés

Navigation vers `/auth` avec le mode choisi ; compte existant et reprise d'un brouillon OTP ; gardes de session et KYC ; blocage synchrone des doubles appuis ; libération du verrou au retour ; reprise après erreur ; explication précise du suivi en arrière-plan ; consentement aux notifications ; destination existante du lien légal. Pas de modification d'API, de `.env`, de dépendance, de backend ou de données métier.

## Visuel et provenance

Asset livré : `assets/images/auth-welcome-kinshasa-night.jpg`, **1 254 × 1 254**, **250 410 octets** (environ 245 Kio). Image créée à partir de la référence fournie via l'outil intégré **image_gen**, puis encodée en JPEG qualité 84 sans recadrage ni changement de dimensions. L'original généré est conservé hors du dépôt ; l'application ne dépend que de l'asset dans le projet. Aucune image distante, vidéo, animation en boucle, nouvelle requête cartographique ou permission GPS.

Le décodage RGBA représente théoriquement environ 6 Mio ; ce n'est pas une mesure de la mémoire native ni du pic de démarrage.

Prompt utilisé avec l'image fournie comme référence/cible :

> Use case: precise-object-edit. Input image 1 is the edit target and visual reference. Asset type: background photograph for the upper hero of the Zwanga React Native welcome screen, NOT a whole screen or UI mockup. Extract and recompose only the cinematic photographic scene from the TOP HALF of the supplied image: Kinshasa at dusk with warm amber city lights, an orange-gold glowing route leading to a glowing location pin at upper right, and a silver shared sedan in the foreground with Congolese adults riding inside, driver looking ahead. Keep the scene's dark black and warm amber atmosphere, car angled toward viewer, city view behind it. Deliver a SQUARE full-bleed photo composition, car windshield centered near 60% height, car occupying lower half. Leave the top left visually dark for a separately rendered brand. Remove ALL typography, ALL logo and brand graphics, ALL cards including the route/price card, ALL buttons, ALL status bar/navigation bar/mobile UI. Reconstruct the car and road cleanly where the overlay card was. Fade the lower edge gently toward near-black. No text, no UI frames, no logos, no panels. This is a standalone photo asset; the actual interface will be rendered separately.

## Vérifications

- **98 tests JavaScript réussis** : `authWelcome`, `announcementConsent`, `authNavigationSession`, `authFlowDraft`, `appUpdates`, `authSimplePresentation`, `authSubmissionLoading`, `authKeyboardLayout`. Contrôles ajoutés du visuel borné/local, de l'exemple non réservable, du contraste, du focus de la barre système et de la section d'annonces qui ne démonte pas le consentement.
- TypeScript et ESLint ciblé : validés. Contrôle de taille : **1 567 sources, aucune au-dessus de 400 lignes**. Frontières réseau : aucun nouvel appel HTTP direct hors RTK Query.
- `scripts/preview-auth-welcome.cjs` : rendu des composants réels avec dépendances natives et réseau simulées ; capture Chrome locale sans fenêtre. Lancement sous restriction initialement expiré ; contrôle local autorisé ensuite réussi, sans API.
- Six formats : 390 × 844 sans zones système puis avec zones sûres 47/34, 320 × 568, 390 × 844 avec texte 160 %, 844 × 390 paysage, 768 × 1024 tablette. **Aucun débordement horizontal ; actions de compte, lien légal et réglages atteignables ; hauteur minimale 44 px.** Sans annonce ni détail déplié, les deux formats standard et la tablette n'imposent aucun défilement. Les petits formats/grandes polices restent défilables.
- Mesures et captures locales : `.expo/auth-welcome-preview/measurements.json`, `phone.png`, `large-text.png`, `tablet.png` ; fichiers de contrôle hors livraison. Les dépliages et doubles appuis sont testés en JavaScript, pas par ces captures statiques. Le rendu d'une annonce réelle n'est pas certifié par ces captures.

## Limites

Pas d'essai physique, de compilation native, de publication ni de déploiement. Ces tests ne qualifient pas Yoga, TalkBack/VoiceOver ou le comportement de la barre système sur chaque appareil. Aucune promesse sur les crashs, la chauffe ou les FPS. Node local 24.11.0 reste inférieur au minimum déclaré 24.22.1 ; environnement inchangé. La suite mobile complète n'a pas été exécutée.
