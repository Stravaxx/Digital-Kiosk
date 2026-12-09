# Player : runtimes, capacités et validation

Ce guide distingue les runtimes du Player V2 des applications d’administration.
Le Flutter Manager sert à administrer et à approuver les appareils ; il ne
restitue pas les écrans.

## Matrice des runtimes

| Runtime | Cible | Mode de déploiement | Lecture hors ligne | Limites et validation |
| --- | --- | --- | --- | --- |
| Electron Player | Windows x64, macOS x64/ARM64, Linux x64/ARM64 | Application de bureau autonome empaquetée avec le serveur local du Player | Snapshot et médias autorisés conservés par le backend local ; reprise possible pendant la période de rétention | La CI construit le `.deb` Linux ARM64 et tente de lancer le renderer sous X virtuel. L'affichage, le GPU, les codecs et les performances doivent être validés sur un Raspberry Pi physique. |
| Capacitor Player | Android 7.0+ (API 24+) | Application native Capacitor utilisant le build web et l’API centrale | Identité, snapshot et jeton conservés dans IndexedDB ; snapshot valide utilisable hors ligne pendant sept jours au maximum | Le projet Android est sous `clients/player/android/` (compile/target SDK 36). La validation du build CI ne remplace pas les essais sur appareils Android physiques ni les vérifications codec/kiosk. |
| Capacitor Player | iOS/iPadOS 15+ | Application iOS universelle Capacitor ; iPadOS utilise le même bundle iOS adapté à l’appareil | Identité, snapshot et jeton conservés dans IndexedDB ; snapshot valide utilisable hors ligne pendant sept jours au maximum | Le projet iOS est sous `clients/player/` et cible les familles iPhone/iPad. Le build Simulator peut être non signé ; installation sur appareil, distribution et App Store exigent une signature/provisioning Apple. Les essais iPhone et iPad physiques restent nécessaires. |
| Player Web local | Navigateur compatible sur la machine hôte ou le réseau local | Interface Vite sur le port 8443 par défaut, backend de contrôle lié à loopback | Dépend du cache et du snapshot validé par le backend sur l’hôte | En développement, le Player est appairé avec la plateforme `web`. Les origines privées LAN sont autorisées sans exposer le port du backend. Le partage d’affichage en lecture seule est disponible sur le port 4176 par défaut (T052). |

Pour le développement Web, lancer `npm run dev` puis `npm run player:dev`.
Depuis un autre appareil du réseau local, ouvrir l’adresse IPv4 LAN annoncée
par Vite sur le port `8443` (ou le port défini par `PORT`). Les navigateurs
qui utilisent le même backend local partagent la même identité Player ; ils ne
créent pas chacun un écran appairé indépendant. Les origines IPv4 privées LAN
et partagées VPN sont autorisées.

Les capacités communes comprennent l’autorisation par appareil, le contexte
d’écran affecté, les widgets pris en charge par le renderer, les playlists et
la synchronisation avec l’API. Un appareil révoqué doit perdre l’accès protégé
après confirmation serveur. Une panne réseau temporaire n’est pas une
révocation : le Player conserve son dernier snapshot valide et réessaie la
synchronisation.

Le Player utilise l’URL du serveur fournie par le déploiement, et non une
session administrateur. L’URL Capacitor peut être injectée à la compilation par
`VITE_DIGITAL_KIOSK_SERVER_URL`; le backend Electron utilise
`DIGITAL_KIOSK_SERVER_URL`. Si aucune URL n’est fournie, l’écran de première
configuration demande l’adresse complète du serveur et l’enregistre sur
l’appareil. L’URL peut ensuite être modifiée depuis l’écran d’association.
Utiliser HTTPS pour tout serveur accessible sur Internet. HTTP n’est accepté
que pour une adresse loopback ou privée du réseau local ; Android exige HTTPS,
y compris pour les adresses locales.

Les erreurs et événements du Player sont conservés dans un tampon local limité
à 300 entrées et envoyés au serveur dès que l’appareil est associé et que la
lecture est autorisée. Les valeurs sensibles sont masquées avant envoi et le
serveur rattache chaque entrée à l’écran authentifié. L’administration les
affiche dans **Journaux**, actualise la liste automatiquement toutes les
15 secondes et indique explicitement les erreurs de chargement ; il n’est pas
nécessaire d’ouvrir une console sur le serveur. Les entrées en attente restent
sur l’appareil en cas de panne réseau et sont réessayées.

## Compilation et exécution

Depuis la racine du dépôt :

```sh
npm run player:build
npm run package:player:mac
```

Les commandes `package:player:win`, `package:player:linux` et
`package:player:linux:arm64` doivent être exécutées sur les runners natifs de
ces systèmes/architectures. La commande ARM64 produit un `.deb` uniquement,
adapté à Raspberry Pi OS Lite 64 bits (Bookworm). Pour les applications
Capacitor, depuis `clients/player/` :

```sh
pnpm install --frozen-lockfile
pnpm run cap:sync
pnpm run cap:run:android
pnpm run cap:run:ios
```

Les projets natifs sont conservés dans le dépôt. `cap:sync` reconstruit le
contenu web et synchronise les projets Android/iOS ; il ne signe pas les
applications et ne remplace pas une validation sur appareil.

## Matrice de vérification

| Vérification | Android | iOS | iPadOS | Windows/macOS/Linux |
| --- | --- | --- | --- | --- |
| Tests UI et logique Player dans la suite du dépôt | Oui | Oui | Oui | Oui |
| Compilation native dans CI | APK Debug Android | Application Simulator et build iOS générique non signés | Build Simulator à vérifier sur simulateur iPad ; build iOS générique non signé | Paquets Electron via runners natifs |
| Smoke du paquet Electron Linux ARM64 dans CI | Sans objet | Sans objet | Sans objet | `.deb` installé et renderer démarré sous X virtuel ; pas de validation sur Pi physique |
| Installation et lancement sur simulateur local | API 36 : APK installé ; pairing API HTTPS complet avec approbation, preuve native RSA, émission de jeton et bootstrap validés | iPhone Simulator : installation, lancement et pairing API testés | iPad Simulator : installation, lancement et pairing API testés | Sans objet |
| Smoke de paquet Electron sur hôte natif local (hors runner CI) | Sans objet | Sans objet | Sans objet | macOS ARM64 : DK Server et DK Player lancés ; readiness Admin, UI, asset JS et statut Player exact-origin répondent HTTP 200 |
| Installation et lancement sur appareil physique | À faire | À faire | À faire | À faire sur chaque OS |
| Signature de distribution | Configuration Android de livraison à définir | Certificat et provisioning requis | Certificat et provisioning requis | Signature/notarisation selon le canal de distribution |
| Approbation/refus d’appairage, renouvellement et révocation sur appareil | À faire | À faire | À faire | À faire |
| Perte réseau, cache corrompu/expiré et reprise après redémarrage | À faire | À faire | À faire | À faire |

Un build réussi démontre que le projet compile sur le runner indiqué ; il ne
démontre ni l’installation, ni la signature, ni le comportement sur matériel.
Le smoke macOS ci-dessus a été exécuté sur l’hôte local et ne remplace pas les
tests sur runners natifs propres ; les artefacts locaux ne sont pas notarisés.
Les tâches de validation T015, T017, T022, T024 et T025 restent ouvertes tant
que les preuves externes requises par leurs critères ne sont pas consignées
dans le registre.

La commande `npm run package:player:linux` produit un AppImage et un `.deb`
pour l’architecture x64 du runner. La commande
`npm run package:player:linux:arm64` produit le `.deb` ARM64 inclus dans la
Release; le workflow vérifie son architecture puis lance l'application
empaquetée sous X virtuel. Sur Raspberry Pi OS Lite 64 bits, installer ce `.deb` puis
lancer `dk-player-kiosk` depuis une session locale non privilégiée. Le paquet
ne configure pas l'ouverture de session ni le démarrage automatique. La
validation CI ne démontre pas la compatibilité des pilotes, du GPU, du HDMI ou
du décodage vidéo d'un Pi 3B physique; tester sur l'appareil avant déploiement.
Le `.deb` installe aussi `dk-player-kiosk`; il ne doit pas être lancé en tant
que root ou via SSH.

## Sécurité et données locales

- Les credentials de Player sont distincts des sessions administrateur.
- Les runtimes natifs doivent conserver les clés selon les capacités de leur
  plateforme et ne jamais journaliser de secrets.
- Android Debug peut faire confiance aux autorités ajoutées par l’utilisateur
  pour tester des serveurs locaux ; cette surcharge est limitée au manifeste
  Debug. Release conserve les autorités système par défaut.
- Les données protégées ne sont lues qu’après appairage et autorisation.
- Le cache ne doit être remplacé qu’après validation d’un nouveau snapshot.
- Une réponse explicite de révocation efface l’identité et le contenu protégé
  de l’instance concernée ; une indisponibilité temporaire du serveur conserve
  le dernier état valide dans sa période de rétention.

Voir aussi le [guide d’appairage](./player-pairing.md), le
[guide mobile Flutter Manager](./mobile-app.md) et la
[référence de compatibilité](./compatibility.md).
