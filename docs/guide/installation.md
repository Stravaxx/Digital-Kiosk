# Installation

## Français

### Prérequis

* Node.js 22 ou supérieur et npm 10 ou supérieur pour le serveur, le panneau
  et les outils JavaScript.
* Git pour cloner le dépôt.
* Flutter 3.44.8 pour développer/build le gestionnaire Flutter.
* Builds Android : JDK 21 et Android SDK platform/build-tools 36 ou supérieur.
* Builds iOS/iPadOS : macOS, Xcode et CocoaPods.

Les dépendances de chaque client sont indépendantes; installer uniquement
celles du client à développer.

### Installation et premier démarrage (Admin + API)

À la racine du dépôt :

```bash
npm ci
npm run dev
```

Le panneau et l'API sont servis ensemble sur `http://127.0.0.1:4173` par
défaut (`PORT` permet de changer le port). À la première ouverture, l'assistant
demande le nom de l'instance, la langue, le fuseau horaire et la création du
premier compte administrateur. Les accès d'administration sont disponibles
après connexion.

La base SQLite V2 et les médias sont créés sous `./data/` en développement.
Ils contiennent les comptes et données locales : ne pas les effacer pour
« réinitialiser » un build. Pour un autre emplacement, définir `DK_DATA_DIR`;
`DK_IMPORTS_DIR` configure le dossier des médias importés. En production, la
base SQLite est placée dans le dossier de données de l'utilisateur système.
Pour PostgreSQL, MySQL ou MariaDB, configurer `DB_DRIVER` et `DATABASE_URL`.
Les migrations explicites s'appliquent au démarrage; les migrations et
sauvegardes sont décrites dans le [guide de déploiement](deployment).

### Player autonome

Dans un second terminal, installer ses dépendances et lancer le Player :

```bash
npx pnpm@9.15.9 --dir clients/player install --frozen-lockfile
npm run player:dev
```

Le Player de développement écoute par défaut sur le port `8443` et se
connecte au serveur local lancé avec `npm run dev`. Il est distinct du panneau
d’administration. Pour l’ouvrir depuis un autre appareil du réseau local,
utiliser l’adresse LAN affichée par Vite, par exemple
`http://192.168.1.20:8443`. Le backend reste lié à `127.0.0.1`; seules les
origines loopback et les adresses IPv4 privées ou partagées (VPN) du Player Web
sont autorisées. L’entrée appairée est identifiée comme **Web** dans
l’administration. `PORT` permet de choisir le port Vite et
`PLAYER_BACKEND_ALLOWED_ORIGINS` de définir explicitement les origines permises.
Pour le shell Electron Player, lancer `npm run desktop:player`; pour un backend
local Player, `npm run player:backend`.

### Shells de bureau

```bash
npm run desktop          # Admin Electron
npm run desktop:player   # Player Electron
```

Les bundles installables se construisent sur la plateforme cible :

```bash
npm run package:admin:win
npm run package:admin:mac
npm run package:admin:linux
npm run package:player:win
npm run package:player:mac
npm run package:player:linux
npm run package:player:linux:arm64
```

Les paquets sont placés sous `release/admin/` et `release/player/`. Les paquets
macOS du projet utilisent une signature ad hoc sans compte ni certificat
Apple. Ils ne sont pas notarisés et ne satisfont pas les exigences d'une
distribution officielle Apple; Gatekeeper peut demander une autorisation
explicite au premier lancement. Un artefact CI produit n'a pas nécessairement
été lancé sur un appareil physique.

Le serveur du paquet **DK Server** écoute sur les interfaces réseau privées;
depuis un autre appareil du LAN, ouvrir `http://<IP-DU-PC>:4173`. Sous Windows,
autoriser DK Server dans le Pare-feu Windows pour le profil **Réseau privé** si
l'accès est bloqué. Pour revenir à une écoute locale seulement, définir
`DK_SERVER_HOST=127.0.0.1` avant de lancer l'application.

La commande `package:player:linux:arm64` produit uniquement un `.deb` ARM64,
conçu pour Raspberry Pi OS Lite 64 bits (Bookworm) et les systèmes Debian
compatibles. Vérifier `dpkg --print-architecture` (`arm64` attendu), puis
installer depuis le dossier du paquet avec
`sudo apt install ./DK-Player-*-arm64.deb`.

### Player Debian sans environnement de bureau

Le paquet `.deb` fournit `dk-player-kiosk`. Sur une Debian installée en mode
console avec un écran connecté, lancer cette commande depuis une session locale
non privilégiée sur un TTY :

```bash
dk-player-kiosk
```

Le lanceur exécute l'application DK Player Electron en plein écran. S'il n'y a
pas déjà de session graphique, il démarre une session Xorg minimale avec
`xinit`; aucun environnement de bureau, Cage ou navigateur Chromium séparé
n'est requis. `xserver-xorg` et `xinit` sont installés comme dépendances du
paquet Debian, avec `x11-xserver-utils` pour contrôler l'économiseur d'écran et
DPMS. Le lanceur désactive ces fonctions pendant son exécution pour éviter
l'extinction de l'écran.
Sur Raspberry Pi OS Lite, lancer `dk-player-kiosk` depuis la console locale
après connexion. Le paquet n'active pas l'ouverture de session automatique ni
le démarrage du Player au boot. Le CI vérifie l'architecture ARM64 et lance
l'application sous X virtuel; cela ne remplace pas un essai sur un Raspberry Pi
réel, notamment pour l'affichage HDMI, le GPU et le décodage vidéo.

Cette commande doit être lancée depuis la console de la machine, pas depuis
SSH ni comme service lancé sans session utilisateur/TTY. Un écran connecté,
un pilote graphique fonctionnel et l'accès de la session utilisateur au TTY
et au GPU restent nécessaires : une installation CLI ne peut pas afficher
l'interface sans serveur graphique.

### Gestionnaire Flutter

Depuis `clients/flutter-manager/` :

```bash
flutter pub get
flutter analyze
flutter test
```

Les commandes Flutter sont regroupées dans le catalogue JSON, consultable avec
`npm run commands` :

```bash
npm run commands -- flutter devices
npm run commands -- flutter build android apk
npm run commands -- flutter build android appbundle
npm run commands -- flutter build ios simulator
npm run commands -- flutter build ios device
npm run commands -- flutter build ios ipa
npm run commands -- flutter build linux
npm run commands -- flutter build macos
npm run commands -- flutter build windows-workaround
```

Configurez Flutter pour utiliser le JDK 21 avec
`flutter config --jdk-dir="<chemin-vers-jdk-21>"`. Sans cette configuration,
Flutter peut choisir le JDK 25 fourni par Android Studio, qui n'est pas
compatible avec la version Kotlin du projet. Les builds Windows avec plugins
peuvent nécessiter le contournement NTFS documenté par
`scripts/flutter-windows-workaround.ps1`.

### Paramètres de déploiement

Pour le lancement production, utiliser `npm run build`, puis `npm run start`.
Définir `NODE_ENV=production`, `PUBLIC_ORIGIN`, et des secrets distincts,
aléatoires d'au moins 32 caractères : `SESSION_SECRET`, `TOKEN_PEPPER`,
`CSRF_SECRET` et, si activé, `BOOTSTRAP_SECRET`. Configurer `COOKIE_SECURE`
derrière HTTPS, `TRUST_PROXY` seulement derrière un proxy de confiance, les
origines autorisées, et le stockage persistant. En production, `DB_SYNCHRONIZE`
ne peut pas être `true`.

HTTP reste pris en charge pour les réseaux privés : l’application n’ajoute pas
HSTS ni la directive CSP qui transforme les ressources HTTP en HTTPS. Utiliser
dans `PUBLIC_ORIGIN` le schéma, l’hôte et le port réellement utilisés par les
clients. Un reverse proxy ne doit pas ajouter HSTS si cette même origine doit
rester accessible en HTTP. Safari peut conserver une ancienne règle HSTS pour
un hôte : dans ce cas, effacer les données du site dans Safari ou tester avec
une adresse IP/un nom d’hôte qui n’a pas déjà été visité en HTTPS. OIDC en
production exige toujours HTTPS.

OIDC n'est pas activé par défaut. La configuration minimale exige
`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI`,
`OIDC_ROLE_CLAIM` et `OIDC_ROLE_MAP`; consulter la
[configuration OIDC](oidc-configuration). Une mise à jour gérée exige
manifest URL HTTPS et clé publique correspondante; son exécution est
désactivée par défaut.

### Documentation du dépôt

```bash
npm run docs:dev
npm run docs:build
npm run docs:api
```

`docs:dev` sert VitePress localement; `docs:build` génère le site et l'API
TypeDoc dans la sortie configurée. `docs:api` génère uniquement TypeDoc.

### Problèmes courants

* **Version Node invalide / syntaxe inconnue** : vérifier `node --version`
  (22+) et `npm --version` (10+), puis réinstaller avec `npm ci`.
* **Port occupé** : choisir un autre `PORT`. Le Player et le serveur utilisent
  des ports distincts; n'exposer le serveur qu'aux réseaux voulus.
* **`DATABASE_URL` manquant** : requis pour tout `DB_DRIVER` autre que SQLite.
* **Secrets requis au lancement production** : fournir les variables
  aléatoires nécessaires; les valeurs automatiques de développement sont
  réservées au local.
* **Pas de session après bootstrap/login** : conserver le cookie et appeler
  `/api/auth/csrf` pour obtenir le token CSRF avant une mutation.
* **Échec upload** : contrôler le quota, `MAX_UPLOAD_BYTES`, le type réel du
  fichier et les permissions d'écriture sur `DK_IMPORTS_DIR`.

Pour une installation déjà déployée, sauvegarder la base et les médias avant
une restauration ou migration. Voir [dépannage](troubleshooting) et
[exploitation](operations).

## English

### Requirements

* Node.js 22+ and npm 10+ for the server, admin web app, and JavaScript tools.
* Git to clone the repository.
* Flutter 3.44.8 for the Flutter manager.
* Android builds: JDK 17+ and Android SDK platform/build-tools 36.
* iOS/iPadOS builds: macOS, Xcode, and CocoaPods.

### Install and start the Admin/API

From the repository root:

```bash
npm ci
npm run dev
```

The admin app and API share `http://127.0.0.1:4173` by default; set `PORT` to
choose another port. On first launch, the setup wizard requests the instance
name, language, time zone, and first administrator account. Admin pages require
a valid session.

The V2 SQLite database and media are stored under `./data/` in development.
This is persistent application data, not a disposable build directory. Set
`DK_DATA_DIR` to change the data root and `DK_IMPORTS_DIR` to change the media
directory. Production SQLite data lives under the operating-system user data
directory. PostgreSQL, MySQL, and MariaDB require both `DB_DRIVER` and
`DATABASE_URL`. Explicit migrations run at startup.

### Standalone Player and desktop shells

In another terminal:

```bash
npx pnpm@9.15.9 --dir clients/player install --frozen-lockfile
npm run player:dev
```

The development Player normally listens on port `8443` and connects to the
local server started with `npm run dev`. To open it from another device on the
LAN, use the address printed by Vite, for example
`http://192.168.1.20:8443`. The backend remains bound to `127.0.0.1`; only
loopback and private/shared IPv4 LAN or VPN origins for the Web Player are
allowed. The paired entry is identified as **Web** in the admin. Set `PORT` to choose the
Vite port or `PLAYER_BACKEND_ALLOWED_ORIGINS` to explicitly configure allowed
origins. Launch the Electron shells with `npm run desktop` (Admin) and
`npm run desktop:player` (Player). Build packages on the target platform with
the corresponding `npm run package:*` command.

### Production configuration

Run `npm run build`, then `npm run start`. Configure `NODE_ENV=production`,
`PUBLIC_ORIGIN`, persistent storage, HTTPS and independent random secrets of at
least 32 characters (`SESSION_SECRET`, `TOKEN_PEPPER`, `CSRF_SECRET`, and
`BOOTSTRAP_SECRET` when used). Configure proxy trust only behind a trusted
proxy. `DB_SYNCHRONIZE=true` is rejected in production. OIDC and managed
updates are optional and require the complete configuration described in the
[OIDC guide](oidc-configuration) and [deployment guide](deployment).

### Flutter and docs

Run `flutter pub get`, `flutter analyze`, and `flutter test` from
`clients/flutter-manager/`. From the root, use `npm run docs:dev`,
`npm run docs:build`, and `npm run docs:api` to work on the documentation.

For common startup, session, storage, and SDK issues, see
[troubleshooting](troubleshooting).
