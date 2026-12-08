# Vue d'ensemble

Digital Kiosk administre des écrans d'affichage dynamique : comptes et
instances, écrans, salles, layouts, playlists, médias, calendrier, annonces,
monitoring et opérations. Le panneau d'administration et l'API Fastify
partagent le même serveur en développement et en déploiement web. Le Player
de diffusion est un client séparé qui récupère un contenu publié et remonte
son état.

## Composants

* **Admin web** (`src/`) : interface React/Vite pour gérer le parc et les
  contenus.
* **API V2** (`server/`) : Fastify, routes métier, permissions, sessions,
  protocole Player et intégrations.
* **Contrats partagés** (`packages/contracts/`) : schémas de validation et
  types utilisés par les clients/serveur.
* **Données** (`server/db/`) : modèle TypeORM et migrations; SQLite est le
  défaut local, PostgreSQL/MySQL/MariaDB sont configurables. Les données V2
  sont dans `data/` en développement, distinctes des fichiers V1 historiques
  sous `database/` et `storage/`.
* **Player** (`clients/player/`) : runtime Web autonome et shells Capacitor /
  Electron dédiés.
* **Clients compagnon** : Flutter sous `clients/flutter-manager/`, Admin et
  Player de bureau sous `clients/Manager/`.

L'architecture par dossiers et les commandes de développement sont détaillées
dans le [guide développeur](developer-handbook).

## Parcours courant

1. Installer et lancer avec les instructions du guide
   [installation](installation).
2. Au premier démarrage, configurer l'instance et créer le compte
   administrateur.
3. Créer le contenu, les salles, layouts et playlists dans le panneau.
4. Démarrer/enrôler un Player, puis approuver son ticket/PIN depuis la gestion
   des écrans.
5. Publier le layout et vérifier le heartbeat/état dans le panneau.

Les brouillons de layout/annonce ne sont pas automatiquement des contenus
publiés. Les guides du [manuel utilisateur](user-manual) décrivent chaque
écran, et la [référence API](../reference/api) détaille les contrats V2.

## Authentification et sécurité

Le panneau utilise une session cookie et une protection CSRF sur les
mutations. Les permissions sont calculées par membre et instance. Les
applications mobiles utilisent des credentials Bearer à scopes; les Players
utilisent des tokens Device associés à un écran. Les secrets ne sont pas
interchangeables entre ces modes.

Le serveur limite les tentatives et les uploads, vérifie les origines,
masque certains secrets des logs et applique des permissions par endpoint.
Une installation destinée à un réseau public doit configurer HTTPS, des
secrets de production, le proxy approuvé, les origines, les sauvegardes et
le stockage persistant; voir [déploiement](deployment).

## Langues

La documentation française est la version de référence pour les guides
techniques détaillés. Les pages anglaises existent pour l'installation,
l'aperçu du produit et une sélection de guides; une traduction non listée dans
la navigation anglaise ne doit pas être supposée complète.
