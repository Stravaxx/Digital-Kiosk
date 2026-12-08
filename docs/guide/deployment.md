# Deployment

## FR

### Option 1. Déploiement web standard

```bash
npm install
npm run build
npm run prod
```

À utiliser pour un déploiement Node.js classique lorsque l’API et le panel tournent depuis le projet.

### Option 2. Admin Electron multi-plateforme

```bash
npm run package:admin:win
npm run package:admin:mac
npm run package:admin:linux
```

Ce package:

- embarque le panel V2, le serveur Fastify V2 compilé et ses dépendances de
  production, y compris les modules natifs reconstruits pour Electron ;
- applique les migrations avant le démarrage du serveur local ;
- écoute sur `127.0.0.1` et garde les données runtime ainsi que des secrets
  aléatoires dans le dossier utilisateur Electron ;
- génère un installateur et un format portable sous Windows, un DMG/ZIP sous
  macOS, ou AppImage/DEB sous Linux.

Les builds CI Apple sont non signés sans secrets de signature configurés.
Prévoir la signature/notarisation macOS et le provisioning iOS pour distribuer
les applications Apple aux utilisateurs finaux.

### Option 3. Player Electron multi-plateforme

```bash
npm run package:player:win
npm run package:player:mac
npm run package:player:linux
```

Ce package fournit un Player fullscreen Electron qui persiste son identité
localement. Les packages générés sont placés dans `release/admin/` et
`release/player/`.

### Client Flutter

La CI valide les tests et génère des artefacts pour Windows, Linux, macOS,
Android et iOS. Les packages Android APK sont publiés directement ; les
bundles Apple non signés sont des artefacts de validation et nécessitent la
signature et les profils de distribution appropriés avant une distribution
publique.

### CI/CD et publication

Les workflows `ci.yml` et `release.yml` construisent sur des runners natifs.
Les workflows CI publient les packages en artefacts GitHub Actions ; le
workflow Release rassemble les packages Electron et Flutter dans une release
GitHub lorsque la version du `CHANGELOG.md` correspond à celle du package.
Les artefacts Electron sont limités aux installateurs/formats portables
Windows (`.exe`), macOS (`.dmg`, `.zip`) et Linux (`.AppImage`, `.deb`).
Les builds Flutter de bureau et Apple sont archivés (`.zip`/`.tar.gz`) avant
publication ; l’APK Android reste un fichier autonome. Les archives iOS et
macOS non signées sont des sorties de validation, pas des packages prêts à
distribuer. Les jobs vérifient la présence des artefacts, mais ne remplacent
pas encore les essais d’installation, de démarrage et de santé sur chaque OS.
Le workflow Release ignore la publication tant que le changelog indique
« En cours d’intégration » ou qu’une tâche de livraison V2 reste ouverte
(hors candidats futurs T032/T033 et tâche externe de suivi Sunsama T055) ;
un numéro de version concordant ne vaut pas approbation de mise en production.

### Site officiel sur Cloudflare Pages

Après avoir ouvert une session avec `npx wrangler login`, lancez :

```bash
npm run website:deploy
```

Cette commande génère la documentation et le site, puis déploie le projet
Pages `digital-kiosk` sur la branche de production `main`. Le domaine
`digital-kiosk.datacores.org` doit être associé au projet Pages et disposer
d’un enregistrement DNS CNAME `digital-kiosk` pointant vers
`digital-kiosk.pages.dev`. Une fois le DNS propagé et le certificat TLS actif,
le site est accessible directement sur le domaine personnalisé. Le sitemap et
les URL canoniques sont générés pour ce domaine.

### Variables utiles

- `VITE_ADMIN_API_BASE`
- `IFRAME_DOMAIN_WHITELIST`
- `UPDATE_API_KEY` ou `UPDATE_BEARER_TOKEN`
- `DIGITAL_KIOSK_PLAYER_URL` pour surcharger l’URL du player Electron dédié
- `BOOTSTRAP_SECRET` (au moins 32 caractères) pour autoriser le premier
  compte administrateur en production. Il doit être saisi dans le parcours de
  première configuration, y compris lorsque l’API est derrière un proxy.

## EN

### Option 1. Standard web deployment

Run `npm run build` then `npm run prod` when you want a classic Node.js deployment from the repository.

### Option 2. Multi-platform Electron admin package

Use `npm run package:admin:win`, `npm run package:admin:mac` or
`npm run package:admin:linux`. The packages embed the V2 UI, the compiled
Fastify server and production dependencies, apply database migrations, bind
the server to loopback, and keep runtime data and generated secrets in the
Electron user data directory.

### Option 3. Multi-platform dedicated Player

Use the matching `package:player:*` command for Windows, macOS or Linux.
Artifacts are written to `release/admin/` and `release/player/`. CI also
produces Flutter packages for desktop, Android and iOS; Apple artifacts are
unsigned unless signing credentials and provisioning are configured.

CI uploads only installable Electron formats (`.exe`, `.dmg`, `.zip`,
`.AppImage`, `.deb`). Flutter desktop and Apple app bundles are archived as
`.zip`/`.tar.gz`, while Android APKs remain standalone files. Unsigned Apple
archives are validation outputs, not distribution-ready installers. Artifact
presence is checked, but native installation, startup and health smoke tests
remain separate acceptance work.

### Official website on Cloudflare Pages

After authenticating with `npx wrangler login`, run:

```bash
npm run website:deploy
```

This builds the documentation and website, then deploys the `digital-kiosk`
Pages project to its production `main` branch. The custom hostname
`digital-kiosk.datacores.org` must be associated with the Pages project and
have a DNS CNAME record named `digital-kiosk` pointing to
`digital-kiosk.pages.dev`. Once DNS has propagated and the TLS certificate is
active, the site is available directly at the custom hostname. Canonical URLs
and the sitemap are generated for that hostname.
