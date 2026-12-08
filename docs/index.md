# Digital Kiosk Documentation

Bienvenue dans la documentation de Digital Kiosk. La plateforme V2 comprend le panel d’administration React + Vite, l’API Fastify avec persistance TypeORM, le Player React autonome (`clients/player/`) livré sous forme Electron et Capacitor, ainsi que le compagnon Flutter. Fastify et TypeORM sont les technologies retenues pour le serveur V2 ; aucune migration vers Express/Prisma n’est prévue.

Welcome to the Digital Kiosk documentation hub. The V2 platform consists of a React + Vite administration panel, a Fastify API with TypeORM persistence, and a standalone React Player in `clients/player/`, delivered through Electron and Capacitor. The Flutter companion is also maintained here. Fastify and TypeORM are the selected V2 server technologies; no migration to Express/Prisma is planned.

## FR

### Ce que vous trouverez ici

- Démarrage local et builds de production
- Gestion des écrans, salles, playlists et événements
- Publication avec Message express et pairing Player par PIN
- Exploitation quotidienne côté admin
- Référence technique de l’API V2 et du Player autonome

### Liens rapides

- [Vue d’ensemble](./guide/overview)
- [Installation](./guide/installation)
- [Modes d’exécution](./guide/run-modes)
- [Guide utilisateur](./guide/user-manual)
- [Guide développeur](./guide/developer-handbook)
- [Déploiement](./guide/deployment)
- [Player et pairing PIN](./guide/player-pairing)
- [Runtimes et capacités Player](./guide/player-runtime)
- [Dépannage](./guide/troubleshooting)
- [Référence API](./reference/api)
- [Index complet des pages](./guide/manual/)

## EN

### What you will find here

- Local setup and production build flows
- Screen, room, playlist, and event management
- Express publishing and Player enrollment; Layout editing is currently unavailable
- Daily admin operations guidance
- Technical reference for the V2 API and standalone Player

### Quick links

- [Overview](/en/guide/overview)
- [Installation](/en/guide/installation)
- [Product overview](/en/guide/product-overview)
- [User manual](/en/guide/user-manual)
- [Rooms](/en/guide/manual/rooms)
- [Calendar](/en/guide/manual/calendar)
- [Layouts](/en/guide/manual/layouts)
- [Player pairing](/en/guide/player-pairing)
- [Player runtimes and capabilities (FR)](/guide/player-runtime)
- [API starter reference](/en/reference/api)

Other detailed guides remain available in French via the language selector.

## Scope

Les composants actuellement présents comprennent :

- un panel d’administration React + Vite (`src/`),
- une API Fastify 5 avec persistance TypeORM (`server/`),
- un Player React autonome (`clients/player/`) avec runtimes Electron et Capacitor et cache local pour la lecture hors ligne,
- un compagnon d’administration Flutter (`clients/flutter-manager/`).

Le serveur V2 s’appuie sur Fastify et TypeORM, conformément à la décision d’architecture du projet. La matrice des plateformes et des contrôles encore ouverts est décrite dans le [guide des runtimes Player](./guide/player-runtime) et le [guide Flutter Manager](./guide/mobile-app).
