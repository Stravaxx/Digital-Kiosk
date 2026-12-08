# Releases et mises à jour

Dans **Paramètres > Mises à jour**, **Actualiser les releases GitHub** récupère
les informations publiques de la dernière release du dépôt. La page affiche
les notes de version rendues en Markdown et les liens disponibles vers les
fichiers publiés. Le lien GitHub permet de consulter les détails de la release.

Lorsque le serveur a un fournisseur de manifeste signé configuré, les personnes
ayant `update:read` peuvent vérifier sa signature et ses métadonnées. Une
installation depuis l’Admin Web est disponible pour un serveur démarré et
supervisé par `digital-kiosk server start`, avec la permission `update:write`.
Les versions sont comparées selon SemVer; une version identique ou antérieure
n’est jamais proposée comme mise à jour. Après la connexion d’un compte autorisé,
une nouvelle version vérifiée peut être annoncée. « Pas pour l’instant » ferme
l’annonce sans lancer l’installation; le bouton d’installation ouvre les
réglages de mise à jour et exige toujours `update:write` et une confirmation.
Le superviseur redémarre le serveur après l’installation.

Avant l’installation gérée, le worker crée une copie vérifiée de la base
SQLite et une copie des fichiers importés dans le répertoire de sauvegarde de
la mise à jour. Le retour arrière restaure les fichiers applicatifs, mais ne
restaure pas automatiquement les données et ne revient pas sur les migrations
de base de données. Les autres moteurs SQL nécessitent actuellement une
sauvegarde native et une mise à jour manuelle. Vérifiez la compatibilité des
migrations et conservez la sauvegarde.

## Préparer les mises à jour serveur

Les releases produisent des archives serveur distinctes pour `win32-x64`,
`linux-x64`, `darwin-arm64` et `darwin-x64`. Pour publier les manifestes signés, configurez
le secret GitHub Actions `UPDATE_SIGNING_PRIVATE_KEY` avec une clé privée
Ed25519 au format PEM PKCS#8, puis définissez `UPDATE_PUBLIC_KEY` sur le serveur
avec la clé publique correspondante. Sans ce secret, les paquets sont publiés,
mais pas les manifestes d’installation.

Configurez également `UPDATE_MANIFEST_URL` pour le manifeste de la plateforme
du serveur. Les manifestes sont publiés sous
`server-update-<plateforme>.json` dans les assets de release. Le serveur doit
disposer de Node.js, npm et `tar`, et son compte doit pouvoir écrire dans le
répertoire de l’application et dans son répertoire de données.

Le mode d’installation gérée est activé par la CLI et, pour protéger les
données, requiert actuellement SQLite; les déploiements lancés
directement par `npm start`, un service externe, Docker ou un PaaS restent en
installation manuelle. La CLI propose aussi une supervision TTY :

```sh
digital-kiosk server start --terminal
digital-kiosk server start --terminal --host 127.0.0.1 --port 4173 --data-dir ./data
```

Sans `--terminal`, les logs sont transmis en continu pour les environnements
headless. Le tableau interactif affiche les ressources du serveur, les écrans
Player en ligne et les comptes ayant une activité récente; il ne révèle pas
les jetons de supervision.

## Gestionnaire Electron

Dans une installation **DK Desktop** compatible, le Gestionnaire Electron peut
vérifier la dernière release GitHub, télécharger le paquet à la demande, puis
valider son checksum SHA-512 avant de proposer son installation. L’application
ne redémarre qu’après confirmation explicite. Les cibles activées sont Windows
installé (NSIS) et Linux AppImage.

Le retour arrière ne propose que des releases plus anciennes avec les
métadonnées de mise à jour adaptées à la plateforme. Il restaure le paquet
applicatif seulement : les migrations de base de données ne sont pas annulées.
Avant de confirmer, faire une sauvegarde et vérifier la compatibilité.

Les déploiements Web non démarrés par la CLI, les paquets macOS Electron non
signés/notarisés, Windows portable, Linux `.deb` et les autres formats non
pris en charge restent manuels. Suivre la procédure de déploiement appropriée
et conserver une sauvegarde vérifiée.
Voir [Déploiement](../deployment) et [Dépannage](../troubleshooting).
