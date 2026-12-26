# Livrer Zwanga en test interne et sur TestFlight

Le workflow [beta-stores.yml](../.eas/workflows/beta-stores.yml) s’exécute sur Expo à chaque push sur la branche GitHub `release`. Un lancement manuel peut cibler une plateforme. Le workflow [create-production-builds.yml](../.eas/workflows/create-production-builds.yml) reste disponible pour compiler sans soumettre.

| Étape | Android | iOS |
| --- | --- | --- |
| Compilation EAS | Profil `production`, AAB signé | Profil `production`, IPA pour appareil |
| Soumission EAS | Profil `beta`, piste Google Play `internal`, état `completed` | Profil `beta`, dépôt App Store Connect |
| Accès | Testeurs inscrits à la piste interne après traitement par Google | Sélection manuelle dans TestFlight après traitement par Apple |

Les binaires utilisent la configuration et les services de production. Les numéros techniques sont gérés et incrémentés par EAS. La version commerciale reste celle des sources. Le workflow ne promeut aucune version sur Google Play Production et ne soumet aucune version à l’App Review publique.

## Avant la première livraison

1. Vérifier dans Expo que le [dépôt GitHub est relié au projet](https://docs.expo.dev/eas/workflows/get-started/) à sa racine. Éviter tout second déclencheur de compilation automatique sur `release`. Limiter les écritures sur cette branche aux personnes autorisées à livrer.
2. Dans Expo Credentials, contrôler la clé de signature Android et le [compte de service Google Play lié à EAS Submit](https://docs.expo.dev/submit/android/). Dans Play Console, vérifier les droits de publication sur la piste interne de Zwanga, la liste des testeurs et le lien d’inscription.
3. Vérifier le certificat de distribution, le profil App Store et la [clé App Store Connect de soumission](https://docs.expo.dev/submit/ios/). Dans **App Store Connect → Zwanga → TestFlight**, vérifier que les groupes internes n’ont pas l’option **Enable automatic distribution** active. [Apple peut distribuer les nouveaux builds automatiquement](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/) même si le workflow ne précise aucun groupe. Ajouter le build aux groupes voulus manuellement. Les tests externes peuvent nécessiter une revue bêta.
4. Conserver les clés de soumission chez Expo. Ne déposer aucune clé privée dans Git. Pour cette livraison, intégrer le correctif Apple Maps avec le workflow. Sur Mac, après installation des dépendances, vérifier les Pods avec `npm run prepare:ios-native` et conserver le verrou généré par CocoaPods.

## Déclenchement et suivi

Le push qui introduit le workflow dans `release` peut déjà lancer une livraison. Consulter **Expo → Workflows** avant de relancer. Les exécutions bêta attendent leur tour. Chaque exécution installe les dépendances, applique les correctifs natifs et exécute `npm run check:release`. Un échec de cette étape bloque les deux builds. Une fois ces contrôles réussis, chaque plateforme suit son propre chemin. Une compilation en échec bloque sa soumission. Chaque soumission référence l’identifiant du build de la même exécution.

Pour valider la syntaxe auprès d’Expo sans compiler ni livrer, utiliser Node tel qu’indiqué par `.nvmrc` et une session Expo autorisée.

```powershell
npx.cmd --yes eas-cli@28.5.0 workflow:validate .eas/workflows/beta-stores.yml --non-interactive
```

Pour une livraison manuelle, vérifier que le workflow et les correctifs sont déjà présents sur la branche distante. Depuis la racine du projet, actualiser la référence distante et vérifier le commit avant de lancer.

```powershell
git fetch origin release
if ($LASTEXITCODE -ne 0) { throw "Impossible d’actualiser la branche release." }
git log -1 --oneline origin/release
npx.cmd --yes eas-cli@28.5.0 workflow:run beta-stores.yml --ref origin/release -F platform=all --wait
```

Remplacer `all` par `android` ou `ios` pour relancer uniquement la plateforme concernée. L’option `--ref` utilise la révision Git et exclut les modifications locales non poussées. Chaque nouvelle compilation consomme un numéro de build et peut consommer du crédit EAS.

## En cas d’échec

- **Avant compilation** — consulter le premier contrôle en échec du job `quality`. Pour une erreur de lecture du schéma avec EAS CLI 18, reprendre la commande de validation avec la version ci-dessus.
- **Compilation** — consulter les logs de la plateforme. Vérifier les signatures et les contrôles natifs avant toute relance.
- **Soumission seule** — vérifier d’abord dans la console du store que le fichier n’a pas déjà été reçu. Après correction, réutiliser l’identifiant exact du build réussi depuis Expo Builds. Exécuter la commande depuis la révision qui contient le profil `beta`. Elle soumet ce seul binaire, sans nouvelle compilation.

```powershell
$platform = Read-Host "Plateforme (android ou ios)"
if ($platform -notin 'android','ios') { throw "Plateforme inconnue." }
$buildId = [guid]::Parse((Read-Host "Identifiant EAS du build réussi"))
npx.cmd --yes eas-cli@28.5.0 submit --profile beta --platform $platform --id $buildId --wait
```

- **Validation finale** — vérifier la version du binaire installé via le lien interne Google Play ou TestFlight. Sur iPhone et iPad, tester les bascules Conducteur → Passager avec une position tardive, un réseau lent et un retour d’arrière-plan. Le statut de soumission EAS ne garantit ni la fin du traitement par le store, ni l’absence de crash.

Références Expo pour la [syntaxe des workflows](https://docs.expo.dev/eas/workflows/syntax/), les [jobs de soumission](https://docs.expo.dev/eas/workflows/pre-packaged-jobs/) et les [profils de soumission](https://docs.expo.dev/submit/eas-json/).
