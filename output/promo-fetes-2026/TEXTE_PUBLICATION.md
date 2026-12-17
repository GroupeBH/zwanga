# Zwanga — vidéo des fêtes de fin d'année 2026

Vidéo : `zwanga-fetes-2026.mp4` — verticale 1080 × 1920, 34 s, 30 i/s, H.264 + AAC, musique originale.
Convient aux statuts WhatsApp, Reels Facebook/Instagram, TikTok et YouTube Shorts.

## Texte d'accompagnement (Facebook / Instagram / TikTok)

🎆 Décembre à Kinshasa, tout le monde bouge !

Courses de Noël, visites en famille, réveillon du 31… Avec Zwanga, trouvez un trajet en quelques secondes et partagez la route avec des gens qui vont dans la même direction.

🚗 Voiture, moto ou keke
📍 Suivi du trajet en temps réel
✅ Conducteurs vérifiés, notes et avis
💬 Messagerie intégrée
🎁 Parrainage : invitez vos proches et touchez des commissions

Vous conduisez ? Publiez vos trajets et gagnez un revenu en plus pour les fêtes.

📲 Téléchargez Zwanga sur Google Play et l'App Store.
Joyeuses fêtes et bonne année 2027 ! 🥳

#Zwanga #Kinshasa #Covoiturage #JoyeusesFêtes #BonneAnnée2027 #RDC

## Version courte (statut WhatsApp)

🎆 Décembre à Kin, tout le monde bouge ! Avec Zwanga, trouvez un trajet en quelques secondes — voiture, moto ou keke. Joyeuses fêtes et bonne année 2027 ! 📲 Zwanga sur Google Play et l'App Store.

## Déroulé de la vidéo

| Temps | Scène | Message à l'écran |
|---|---|---|
| 0 – 4 s | Accroche, feux d'artifice | Décembre à Kinshasa, tout le monde bouge ! |
| 4 – 8 s | Besoins des fêtes, puis logo | Courses de Noël, visites en famille, réveillon du 31 → Zwanga vous emmène partout. |
| 8 – 14 s | Maquette de l'application | Trouvez un trajet en quelques secondes (Gombe → Lemba, réservation confirmée) |
| 14 – 20 s | Carte et itinéraire | Suivez votre trajet en temps réel · Conducteurs vérifiés · Notes et avis · Messagerie intégrée |
| 20 – 26 s | Conducteurs | Vous conduisez ? Revenu en plus pour les fêtes · Voiture, moto, keke · Parrainage |
| 26 – 34 s | Vœux et appel à l'action | Joyeuses fêtes et bonne année 2027 · Téléchargez l'application |

## À vérifier avant publication

- Les écrans de l'application sont des maquettes illustratives : noms de conducteurs, notes, horaires et trajet sont fictifs. Aucun prix ni aucune offre promotionnelle n'est annoncé.
- La vidéo affiche « Google Play », « App Store » et `zwanga-app.com` : confirmer que les deux fiches et le site sont bien publics à la date de diffusion.
- Le texte « touchez des commissions » décrit le parrainage tel qu'il existe dans l'application ; l'adapter si les conditions changent.

## Modifier ou régénérer la vidéo

Les sources sont dans `source.zip` (composition `promo.html`, musique `music.mjs`, rendu `render.mjs`).
Elles sont archivées pour rester hors du lint, de Metro et des contrôles de release du projet.
Le rendu utilise le Chrome installé sur la machine, sans ffmpeg. Décompresser l'archive hors du dépôt, puis :

```bash
npm install
node music.mjs music.wav
node render.mjs --preview 1.2,6.9,12.8,18.6,25.2,33      # images de contrôle dans preview/
node render.mjs --music music.wav --out zwanga-fetes-2026.mp4
node render.mjs --check zwanga-fetes-2026.mp4 --at 2.5,12,31   # relit le MP4 et capture des images dans check/
```

Textes, couleurs et durées se modifient dans `promo.html` ; chaque scène y est commentée (S1 à S6).
Pour voir l'animation dans un navigateur : servir le dossier décompressé en local puis ouvrir `promo.html?play`.
