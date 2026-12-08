# Manuel des pages et outils

Les pages du panel sont protégées par session ; les entrées visibles dépendent des permissions du compte.

## Navigation principale

| Page | Route | À quoi elle sert |
| --- | --- | --- |
| [Tableau de bord](./dashboard) | `/` | Repérer l’état général, les écrans et l’activité récente. |
| [Écrans](./screens) | `/screens` | Jumeler un lecteur, contrôler son état et lui envoyer une commande. |
| [Médias](./assets) | `/media` | Importer et gérer les fichiers utilisés par les playlists. |
| [Playlists](./playlists) | `/playlists` | Créer et ordonner les contenus diffusés. |
| [Calendrier](./calendar) | `/calendar` | Consulter les événements et leur association aux salles. |
| [Salles](./rooms) | `/rooms` | Gérer les lieux utilisés par les écrans et le calendrier. |
| Utilisation des salles | `/room-usage` | Analyser les occupations et les durées planifiées. |
| [Layouts](./layouts) | `/layouts` | Créer, modifier, prévisualiser et publier des écrans composés de widgets. |
| [Annonces](./announcements) | `/announcements` | Programmer et publier des messages ciblés sur des écrans. |
| [Message express](./layouts) | `/content` | Publier rapidement un texte, un média ou une playlist. |
| [Alertes](./alerts) | `/alerts` | Prendre en charge les incidents signalés. |
| [Journaux](./logs) | `/logs` | Rechercher des événements techniques ou métier. |
| Paramètres | `/settings/general` | Gérer les réglages généraux, la diffusion, le stockage, les accès et les mises à jour. |
| À propos | `/about` | Consulter les versions et informations du projet. |
| Mise à jour | `/update` | Consulter les releases et l’état des vérifications ; l’installation automatique est indisponible. |

## Routes directes hors navigation

Ces pages ne figurent pas dans la navigation principale. Leur accès direct reste soumis à la session et aux permissions du compte.

| Page | Route | À quoi elle sert |
| --- | --- | --- |
| [Modèles](./templates) | `/templates` | Réutiliser les modèles de layout disponibles. |
| [Stockage](./storage) | `/storage` | Suivre l’espace disque et les données médias. |
| [Ops](./ops) | `/ops` | Suivre les indicateurs de supervision et de disponibilité. |

## Autres routes

- `/login` : ouvrir une session ou initialiser le compte administrateur selon l’état du serveur.
- Le Player est une application séparée du panneau d’administration ; voir [Player](./player), [Pairing](../player-pairing) et la [matrice de runtimes](../player-runtime).
- La documentation et la référence API sont des guides, pas des pages de la navigation du panneau.

## Validation après installation

La [checklist de validation manuelle](./manual-validation-checklist) rassemble
les essais à effectuer pour les instances, OIDC réel, mises à jour, Electron
et les modes CLI.

## Parcours de première installation

1. Créer le compte administrateur et vérifier l’accès API.
2. Ajouter les salles nécessaires.
3. Importer les médias et créer les playlists ; utiliser **Message express** pour publier le contenu. Les layouts sont en travaux.
4. Lancer `/player`, récupérer son PIN puis l’associer à un écran.
5. Contrôler le rendu et la présence du lecteur ; utiliser les vues d’exploitation auxquelles le compte a accès.

## Limites à connaître

- La création et l’édition de layouts ne sont pas disponibles depuis le panel ; les routes directes affichent le même état « en travaux ».
- Les groupes, permissions, rôles personnalisés et connexions OIDC sont configurables dans Paramètres. L’installation automatique des mises à jour et son rollback restent indisponibles.
- Le Flutter Manager est distinct du Player. Son analyse et ses tests automatisés se lancent depuis `clients/flutter-manager/`; les builds natifs et la validation sur matériel restent à vérifier selon la matrice du [guide Flutter](../mobile-app).
