# Compatibilité et activation progressive

## Versions de référence et état de validation

| Composant | Référence | État |
| --- | --- | --- |
| Node.js | 22.x LTS | Référence CI; les tests locaux du serveur sont exécutés sous Node 22 |
| Flutter | 3.44.8 | Version épinglée pour analyze/test et builds Windows, Linux, Android, macOS et iOS dans la CI |
| macOS | Runner natif requis | Jobs CI macOS pour builds Flutter Apple et iOS Simulator ; la distribution macOS doit être signée selon le canal retenu |
| iOS / iPadOS | Projet Flutter Manager et Player Capacitor présent | Builds iOS Simulator et artefacts iOS non signés configurés ; installation sur appareils, signature et validation iPadOS physique restent à effectuer |
| Android | Projet Flutter Manager et Player Capacitor présent | Builds Android configurés ; signature de livraison et validation sur appareils physiques restent à effectuer |
| Electron | 44.x | Dépendance déclarée dans `package.json` |

## Runners CI

- Ubuntu latest pour le build web/API et le renderer Electron.
- Windows latest pour analyze/test Flutter et le build Windows.
- macOS latest pour analyze/test Flutter et les builds macOS/iOS.
- Les builds Capacitor Android Debug et iOS Simulator sont compilés sur des
  runners natifs ; ces artefacts de validation ne constituent pas des paquets
  de distribution signés.
- Les builds Electron Windows, macOS et Linux sont réalisés sur les runners
  natifs correspondants. Les tests d’installation/démarrage sur machine propre
  et sur appareils physiques restent une validation séparée.

## Politique d’activation progressive

- La compatibilité des anciens lecteurs doit être maintenue pendant la migration; aucun mécanisme de bascule/feature flag n’est actuellement défini ou livré.
- La rétention locale cible est de 7 jours par défaut. Le paramètre administrable et sa propagation au runtime doivent être validés avec les tâches de configuration du player.
- Le pairing QR/PIN est pris en charge par le Player et le Flutter Manager;
  les essais sur appareils physiques restent requis avant déploiement.

## Critères de compatibilité

- Le comportement offline-first, le pairing QR/PIN et la compatibilité progressive décrivent la cible produit; ils ne sont pas tous livrés par la configuration actuelle.
- Le pairing doit conserver une durée de vie courte et un jeton de session distinct du jeton de pairing.
- Les migrations doivent documenter leurs prérequis, leur stratégie de retour arrière et la compatibilité des lecteurs avant déploiement.
