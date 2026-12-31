# Vérifier une version de Zwanga avant livraison

## 1. Code mobile et backend

Placer les dépôts `zwanga`, `zwanga-backend`, `zwanga-admin` et `zwanga-web` dans un même dossier parent, chacun avec ses dépendances installées. Le test du catalogue charge les composants de l’admin et du site, y compris leur environnement React. Utiliser le Node indiqué dans `.nvmrc` pour le mobile. Prévoir PostgreSQL avec PostGIS, Redis et, sous Windows, la distribution Ubuntu de WSL pour le test d’authentification. Le compte local doit pouvoir créer des bases temporaires. Aucune connexion à une base applicative n’est requise.

Dans PowerShell, depuis `zwanga`, adapter le chemin des binaires PostgreSQL.

```powershell
$env:AUDIT_POSTGRES_BIN = 'C:\Program Files\PostgreSQL\18\bin'
npm run check:release:full
```

Le contrôle enchaîne les tests mobiles, les intégrations et les suites PostgreSQL en série. Le dernier groupe couvre interruptions, reprise après changement de destination et finances. Par défaut, les trois cas de compatibilité financière utilisent le code local.

Pour comparer avec le backend en service, vérifier que toutes les tâches API actives utilisent le même digest et retrouver le tag Git complet de ce digest dans le registre d’images. Utiliser exclusivement une révision de confiance disponible dans le dépôt local. Les tests exécutent ses modules TypeScript avec les bibliothèques installées du backend local. Ils ne démarrent pas l’image distante.

```powershell
$env:DEPLOYED_BACKEND_AUDIT_COMMIT = Read-Host 'SHA Git complet de la version en service'
try {
  npm run check:postgres:rides
  if ($LASTEXITCODE) { throw 'Contrôle PostgreSQL en échec' }
} finally {
  Remove-Item Env:DEPLOYED_BACKEND_AUDIT_COMMIT -ErrorAction SilentlyContinue
}
```

Une révision absente de Git ou un groupe de tests incomplet bloque le résultat. En cas de déploiement progressif, contrôler séparément chaque révision encore en service. Ne pas déduire la révision de la branche courante ou du tag `latest`.

## 2. Vérification manuelle de CocoaPods

Une fois `.github/workflows/ios-native-check.yml` intégré à la branche par défaut, ouvrir **Actions → Zwanga · Vérification native iOS → Run workflow**. Sélectionner la branche candidate. Cette commande utilise un exécuteur macOS et ne lance ni EAS Build ni une soumission aux stores.

1. Laisser `refresh_pods` décoché pour commencer. Le contrôle sélectionne Xcode 26 et le SDK iOS 26, installe les dépendances, vérifie les sources et les correctifs, puis exécute CocoaPods deux fois, dont une avec `--deployment`.
2. Si le verrou existant empêche la résolution ou si ses versions sont obsolètes, relancer avec `refresh_pods` coché. Le Mac temporaire exécute `npm run repair:ios-native`. Cette option recalcule les versions avec CocoaPods et peut donc modifier d’autres dépendances natives. Examiner le diff avant intégration.
3. Le contrôle vérifie notamment le manifeste, les versions de Firebase, de Didit et des cartes ainsi que la phase Crashlytics. L’artefact `ios-pods-<révision>` contient uniquement `Podfile.lock`, conservé sept jours. Si la résolution échoue, aucun verrou n’est publié.
4. Si seule la dernière étape échoue, télécharger l’artefact de cette révision, comparer son contenu avec `ios/Podfile.lock`, examiner les changements de versions et intégrer le fichier généré. Relancer sans recalcul. Le contrôle doit être vert sur la révision à livrer.

Sur un Mac local, exécuter `npm ci --strict-peer-deps` puis `npm run prepare:ios-native`. Pour remplacer un verrou obsolète, choisir explicitement `npm run repair:ios-native` à la place de la préparation ordinaire. Le script vérifie Xcode et les sources avant de mettre le verrou de côté. Il exige une première résolution, la validation des modules et du manifeste, une seconde installation avec `--deployment` et une nouvelle validation. Examiner `git diff -- ios/Podfile.lock` puis refaire le contrôle ordinaire sur la révision intégrant le verrou. Ne pas fabriquer le verrou manuellement.

En cas d’échec de la régénération, le script restaure le fichier initial. CocoaPods peut avoir changé le dossier `Pods` ou le projet Xcode. Refaire une installation validée avant de compiler. Si le processus est interrompu brutalement et laisse `ios/Podfile.lock.zwanga-backup`, le script s’arrête au démarrage. Comparer cette sauvegarde à `ios/Podfile.lock` et à la version Git avant de rétablir le verrou voulu et de déplacer la sauvegarde hors du projet.

## 3. Essai sur appareils physiques

Utiliser les builds signés de la révision finale sur iPhone et Android, avec des comptes et un backend de recette. Désactiver les envois et paiements réels. Consigner uniquement la plateforme, la version du système, le numéro de build et le résultat de chaque essai.

| Parcours | Résultat à vérifier |
| --- | --- |
| Lancement à froid, reprise, changement conducteur/passager répété | Accueil et carte utilisables après chaque transition, sans fermeture ni blocage |
| Demande, embarquement, pause, reprise et dépose | Même état sur les deux appareils, aucune action financière doublée |
| Fin du trajet et paiement simulé | La confirmation précède la notation. Les étoiles et les boutons restent accessibles avec les gestes et la barre Android à trois boutons |
| Notation de plusieurs passagers et réouverture du trajet | Seuls les passagers encore à noter sont proposés. Après la dernière note, le bouton disparaît |
| Suivi GPS puis fin du trajet | Arrêt du suivi associé à la course, contrôle de la consommation et de la température en usage prolongé |
| Télémétrie de recette | Vérifier la réception et la symbolication des événements autorisés pour la bonne version |

Un export Metro, une installation de Pods ou une suite JavaScript ne valide ni le démarrage d’une archive signée ni le comportement thermique réel.
