<p align="center">
  <img src="./public/branding/kiosk-icon.png" width="88" alt="Logo Digital Kiosk">
</p>

<h1 align="center">DIGITAL KIOSK</h1>

<p align="center">
  <strong>L’affichage dynamique, au bon endroit.</strong><br>
  Préparez vos contenus, programmez leur diffusion et pilotez votre parc d’écrans depuis une plateforme auto-hébergée.
</p>

<p align="center">
  <a href="https://digital-kiosk.datacores.org">Site du projet</a> ·
  <a href="https://digital-kiosk.datacores.org/docs/">Documentation</a> ·
  <a href="https://github.com/Stravaxx/Digital-Kiosk/releases">Téléchargements</a> ·
  <a href="https://github.com/Stravaxx/Digital-Kiosk/issues">Signaler un problème</a>
</p>

<p align="center">
  <a href="https://github.com/Stravaxx/Digital-Kiosk/actions/workflows/ci.yml">
    <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Stravaxx/Digital-Kiosk/ci.yml?branch=main&amp;style=for-the-badge&amp;label=CI">
  </a>
  <img alt="Version" src="https://img.shields.io/badge/version-2.0.0-20bfae?style=for-the-badge">
  <img alt="Node.js 22+" src="https://img.shields.io/badge/Node.js-22%2B-43853d?style=for-the-badge&logo=node.js&logoColor=white">
  <img alt="Flutter 3.44.8" src="https://img.shields.io/badge/Flutter-3.44.8-02569B?style=for-the-badge&logo=flutter&logoColor=white">
  <a href="./LICENSE">
    <img alt="AGPL-3.0-or-later" src="https://img.shields.io/badge/licence-AGPL--3.0--or--later-blue?style=for-the-badge">
  </a>
</p>

<p align="center">
  <a href="#-présentation">Présentation</a> ·
  <a href="#-captures">Captures</a> ·
  <a href="#-démarrage-rapide">Démarrage</a> ·
  <a href="#-commandes">Commandes</a> ·
  <a href="#-builds-et-distribution">Builds</a> ·
  <a href="#-contribuer">Contribuer</a>
</p>

---

## ✦ Présentation

**Digital Kiosk** réunit les outils nécessaires pour organiser et diffuser du
contenu sur des écrans d’accueil, des salles de réunion, des espaces publics ou
des sites d’entreprise. Le projet comprend une interface d’administration, une
API, plusieurs runtimes Player et une application compagnon mobile.

| Espace | Ce qu’il permet de faire |
| --- | --- |
| **Administration** | Organiser les médias, playlists, layouts, écrans, salles et événements depuis une interface web. |
| **Programmation** | Planifier les réservations et visualiser les événements par salle et par période. |
| **Supervision** | Associer les Players, suivre leur état et consulter les informations opérationnelles. |
| **Player** | Afficher les contenus dans un navigateur, un shell Electron ou une application Capacitor. Le Player est distinct du panneau d’administration. |
| **Compagnon mobile** | Accéder aux fonctions de gestion depuis Flutter sur Android et iOS/iPadOS. |
| **API et accès** | Intégrer le serveur via une API Fastify documentée, avec sessions, permissions et fédération OIDC selon la configuration. |

### ✨ Points clés

- Gestion des médias, playlists, annonces, layouts et diffusion.
- Gestion de plusieurs écrans et espaces, avec calendrier et vues adaptées aux
  salles.
- Players séparés du panneau, avec association contrôlée et cache local pour
  certains scénarios hors ligne.
- API documentée et schémas partagés entre les clients et le serveur.
- Stockage SQLite par défaut; PostgreSQL, MySQL et MariaDB sont également
  pris en charge par le serveur.
- Déploiement auto-hébergé et génération d’applications de bureau et mobiles.

## 🖼 Captures

Les captures ci-dessous montrent des aperçus du projet. Les données affichées
sont des données de démonstration.

<p align="center">
  <img src="./docs/assets/readme/product-overview.png" width="100%" alt="Page de présentation de Digital Kiosk et aperçu du panneau d’administration">
</p>
<p align="center"><sub>Site du projet et aperçu du panneau d’administration.</sub></p>

<p align="center">
  <img src="./docs/assets/readme/player-room-calendar.png" width="100%" alt="Affichage calendrier des salles sur un écran Digital Kiosk">
</p>
<p align="center"><sub>Exemple de diffusion calendrier sur un écran de salle.</sub></p>

<p align="center">
  <img src="./docs/assets/readme/mobile-companion.png" width="280" alt="Application compagnon Flutter Digital Kiosk en thème sombre">
</p>
<p align="center"><sub>Application compagnon Flutter — thème sombre.</sub></p>

## 🧭 Architecture

```mermaid
flowchart LR
    Admin["Administration web<br/>React · Vite"]
    Companion["Compagnon mobile<br/>Flutter"]
    Player["Player<br/>Web · Electron · Capacitor"]
    API["API<br/>Fastify · TypeORM"]
    DB[("Base de données<br/>SQLite · PostgreSQL · MySQL · MariaDB")]
    Media[("Médias et données<br/>stockage local")]

    Admin <--> API
    Companion <--> API
    Player <--> API
    API <--> DB
    API <--> Media
```

### Organisation du dépôt

| Chemin | Rôle |
| --- | --- |
| `src/` | Panneau d’administration React/TypeScript. |
| `server/` | API Fastify, services, sécurité et migrations TypeORM. |
| `packages/contracts/` | Contrats et schémas partagés. |
| `clients/player/` | Player Web V2, backend local et runners Capacitor. |
| `clients/Manager/` | Shells Electron pour l’administration et le Player. |
| `clients/flutter-manager/` | Application compagnon Flutter Android/iOS. |
| `scripts/commands.json` | Catalogue JSON des commandes groupées. |
| `tests/` | Tests du frontend, de l’API, du Player et des intégrations. |
| `docs/` | Guides français/anglais et références techniques. |
| `specs/001-V2-roadmap/` | Spécification et suivi des validations V2. |

## 🚀 Démarrage rapide

### Prérequis

- **Node.js 22+** et **npm 10+** pour le serveur, le panneau et les scripts.
- **Flutter 3.44.8** pour l’application compagnon.
- **JDK 21** et Android SDK pour les builds Android.
- **Xcode** et **CocoaPods** pour les builds iOS/iPadOS.
- **pnpm 9.15.9** pour installer les dépendances du Player Capacitor.

Les commandes de build requièrent le SDK correspondant à la plateforme et
s’exécutent depuis la racine du dépôt via le catalogue JSON.

### Installer et lancer

```bash
git clone https://github.com/Stravaxx/Digital-Kiosk.git
cd Digital-Kiosk
npm ci
npx pnpm@9.15.9 --dir clients/player install --frozen-lockfile
npm run dev
```

Ouvrir **http://127.0.0.1:4173**. Le serveur et le panneau partagent cette
origine en développement; l’assistant de première configuration permet de
créer le compte administrateur.

Pour développer le Player Web dans un autre terminal :

```bash
npm run player:dev
```

Pour lancer la documentation locale :

```bash
npm run docs:dev
```

Le guide d’[installation](docs/guide/installation.md) décrit les modes de
démarrage et la configuration serveur. Le [manuel utilisateur](docs/guide/user-manual.md)
présente les principales pages de l’application.

## ⌘ Commandes

Le catalogue central est [`scripts/commands.json`](scripts/commands.json).
Lister les commandes disponibles :

```bash
npm run commands
```

Le format est toujours :

```bash
npm run commands -- <catégorie> <commande> [options]
```

### Développement et vérification

| Objectif | Commande |
| --- | --- |
| Lancer le panneau et l’API | `npm run dev` |
| Vérifier les types | `npm run typecheck` |
| Construire le panneau et l’API | `npm run build` |
| Lancer les tests Vitest | `npm test` |
| Tester Electron et le Player backend | `npm run test:electron` |
| Tester le catalogue de commandes | `npm run test:commands` |
| Vérifier les traductions | `npm run i18n:validate` |
| Construire la documentation | `npm run docs:build` |
| Lancer le site public | `npm run website:dev` |
| Construire le site public | `npm run website:build` |

### Données et maintenance

```bash
npm run commands -- database status
npm run commands -- database backup
npm run commands -- database restore
npm run commands -- database import-v1 --dry-run
```

L’import V1 → V2 doit être prévisualisé et accompagné d’une sauvegarde des
données sources. Voir le [guide de migration](docs/guide/deployment.md).

### Builds Flutter — application compagnon

```bash
# Android
npm run commands -- flutter build android apk
npm run commands -- flutter build android appbundle

# iOS/iPadOS
npm run commands -- flutter build ios simulator
npm run commands -- flutter build ios device
npm run commands -- flutter build ios ipa

# Flutter desktop
npm run commands -- flutter build linux
npm run commands -- flutter build macos
```

Sur Windows, utiliser les variantes `windows-workaround` du catalogue. Ce
contournement prépare un espace de build NTFS lorsque les liens symboliques de
plugins Flutter posent problème.

Le build **simulateur iOS** et le build **appareil iOS sans signature** sont
utiles pour valider la compilation, mais ne produisent pas une application
installable. La commande IPA construit l’application sans signature Apple et
l’emballe quand même dans un fichier `.ipa`. Ce conteneur non signé peut être
archivé ou inspecté, mais ne peut pas être installé sur un appareil ni soumis
aux stores sans signature et profil Apple valides. Google Play et la
distribution Android publique nécessitent également une configuration de
signature.

| Cible Flutter | Artefact attendu |
| --- | --- |
| Android APK | `clients/flutter-manager/build/app/outputs/flutter-apk/app-release.apk` |
| Android App Bundle | `clients/flutter-manager/build/app/outputs/bundle/release/app-release.aab` |
| iOS simulateur / appareil | `clients/flutter-manager/build/ios/iphonesimulator/Runner.app` / `iphoneos/Runner.app` |
| Archive iOS | `clients/flutter-manager/build/ios/archive/Runner.xcarchive` |
| IPA iOS non signé | `clients/flutter-manager/build/ios/ipa/digital_kiosk_manager-unsigned.ipa` |

### Builds Capacitor — Player mobile

```bash
npm run commands -- player capacitor build android debug
npm run commands -- player capacitor build android release
npm run commands -- player capacitor build ios simulator
npm run commands -- player capacitor build ios device
```

Les builds Capacitor iOS utilisent Xcode avec la signature désactivée pour la
validation locale. L’installation sur appareil et la publication sur les stores
restent soumises aux exigences de signature de chaque plateforme.

## 📦 Builds et distribution

### Applications desktop

| Application | Windows | macOS | Linux |
| --- | --- | --- | --- |
| **Administration Electron** | `npm run package:admin:win` | `npm run package:admin:mac` | `npm run package:admin:linux` |
| **Player Electron** | `npm run package:player:win` | `npm run package:player:mac` | `npm run package:player:linux` |

Les paquets sont générés sous `release/admin/` ou `release/player/`. Le
packaging natif doit être validé sur le système cible. Les paquets macOS sont
signés ad hoc (`-`), sans compte ni certificat Apple, mais ne sont pas
notarisés : Gatekeeper peut demander une autorisation explicite dans les
réglages de sécurité de macOS. Cette signature ne convient pas à une
distribution officielle Apple.

### CI et release

- GitHub Actions exécute les tests et builds sur des runners adaptés aux
  plateformes; le packaging desktop n’est pas conditionné par Docker.
- Les builds de développement et les commandes locales ne dépendent pas du
  statut des tâches de roadmap.
- **T029 est le seul identifiant de tâche qui bloque la publication d’une
  release GitHub.** Les validations T restantes ne bloquent pas les commandes
  de build ni les builds de vérification.
- La publication vérifie aussi la cohérence de version entre `package.json` et
  `CHANGELOG.md`. T029 concerne l’acceptation sur l’environnement de production
  (déploiement, sauvegarde/restauration, rollback et contrôles après mise en
  service).

Les spécifications et les résultats des validations restent suivis dans
[`specs/001-V2-roadmap/tasks.md`](specs/001-V2-roadmap/tasks.md) et
[`TASKS-RESTANTES.md`](TASKS-RESTANTES.md).

## 📚 Documentation

| Guide | Sujet |
| --- | --- |
| [Vue d’ensemble](docs/guide/overview.md) | Architecture et composants. |
| [Installation](docs/guide/installation.md) | Prérequis et modes de lancement. |
| [Manuel utilisateur](docs/guide/user-manual.md) | Parcours dans le panneau. |
| [Développeur](docs/guide/developer-handbook.md) | Architecture, commandes et conventions. |
| [Déploiement](docs/guide/deployment.md) | Configuration et exploitation. |
| [Authentification](docs/guide/authentication.md) | Sessions, rôles et permissions. |
| [Pairing Player](docs/guide/player-pairing.md) | Association sécurisée des Players. |
| [Dépannage](docs/guide/troubleshooting.md) | Diagnostic des problèmes courants. |
| [Référence API](docs/reference/api.md) | Routes, permissions et contrats HTTP. |
| [Changelog](CHANGELOG.md) | Historique des versions. |

## 🤝 Contribuer

Le projet est maintenu par [Stravaxx](https://github.com/Stravaxx). Consultez
également l’[historique des contributeurs](https://github.com/Stravaxx/Digital-Kiosk/graphs/contributors).
Les contributions se font par [issues](https://github.com/Stravaxx/Digital-Kiosk/issues)
et pull requests; joindre les étapes de reproduction et les commandes de
validation exécutées.

Avant une contribution :

1. Consulter le guide [développeur](docs/guide/developer-handbook.md) et les
   conventions du dépôt.
2. Garder les changements ciblés et ajouter des tests pour le comportement
   modifié.
3. Vérifier au minimum `npm run typecheck`, les tests pertinents et le build
   correspondant à la plateforme.
4. Ne jamais inclure de secrets, données de production, certificats ou clés de
   signature dans une issue ou une pull request.

### Licence et marques

Le code du projet est distribué sous licence
[GNU AGPL v3 ou toute version ultérieure](./LICENSE). Les composants tiers,
marques, illustrations et contenus pour lesquels le projet ne détient pas les
droits restent soumis à leurs propres licences et conditions. Consultez
[SECURITY.md](./SECURITY.md) pour signaler une vulnérabilité et
[CONTRIBUTING.md](./CONTRIBUTING.md) avant de contribuer.

Digital Kiosk est un projet indépendant, sans affiliation avec Apple, Google
ou Microsoft. Les noms et marques de produits cités appartiennent à leurs
propriétaires respectifs.

<p align="center">
  <strong>Digital Kiosk</strong><br>
  <sub>Préparer. Programmer. Diffuser.</sub>
</p>
