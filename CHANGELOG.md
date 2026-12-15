# Changelog

<!-- markdownlint-disable MD024 -->

Toutes les évolutions notables de ce projet sont documentées dans ce fichier.

## v2.0.0-beta - 2026-12-14

**Résumé de la version :** Digital Kiosk 2.0.0 beta complète modernise le runtime serveur,
le panneau d’administration et les applications Player/Manager. Cette version
apporte une base Fastify/TypeORM, des clients multiplateformes, un appairage
renforcé, un accès administrateur distant conçu pour les tailnets privés,
les calendriers récurrents, les notifications locales et une chaîne de
distribution multiplateforme vérifiée.

Les validations ouvertes et leurs preuves attendues sont suivies dans la
[feuille de route V2](specs/001-V2-roadmap/tasks.md).

### Statistiques de cette version

- Lignes ajoutées : 122893
- Lignes supprimées : 49344
- Fichiers ajoutés : 471
- Fichiers supprimés : 191
- Fichiers modifiés : 65
- Fichiers renommés : 55

### Ajouts

- Runtime serveur V2 Fastify/TypeORM pour le développement, le build et l'exécution Node.js native avec migrations explicites.
- Scripts de packaging Electron macOS pour l'administration et le Player.
- Player Web/Node natif et scripts de synchronisation/build Capacitor pour Android et iOS/iPadOS.
- Scripts de build Flutter du client compagnon mobile pour Android (APK/App Bundle) et iOS/iPadOS.
- Activation du client compagnon Flutter dans le point d'entrée mobile et lecture des `ticketId` émis par le Player, avec compatibilité des anciens liens de pairing.
- Parcours d’enrôlement du gestionnaire Flutter intégré au shell Web authentifié, avec affichage des métadonnées client et décision explicite d’acceptation ou de refus.
- Profils Flutter multi-serveurs, multi-instances et multi-comptes avec credentials et demandes en attente isolés dans le stockage sécurisé.
- Métadonnées de version V2.0.0 alignées entre le projet racine, le Player et les projets natifs Android/iOS.
- Contrôles de sécurité CI réutilisables : détection de CVE avec OSV-Scanner, revue des dépendances, CodeQL, scan Gitleaks de l'historique Git et scan passif OWASP ZAP sur une instance locale isolée.

### Modifications

- Présentation Player des annonces en zone dédiée selon le thème, avec typographie agrandie en mode basse vision et sans recouvrir le contenu.
- Correction du décalage entre les jours affichés lundi→dimanche dans le calendrier et les jours de récurrence attendus par l’API dimanche→samedi.
- Le calendrier utilise le fuseau horaire configuré pour l’instance pour ses plages, événements et saisies, y compris les transitions d’heure d’été.
- Vue liste du calendrier filtrable par plage de dates et triable par nom ; l’annulation d’une série récurrente distingue une occurrence de la série entière.
- La création d’un événement reprend la date de la vue calendrier active, et ajuste sa fin à une heure après le début si elle lui est antérieure.
- Réduction du bundle d’installation Windows du serveur aux seules dépendances API/serveur, sans les modules UI inutilisés, et suppression de la copie redondante des dépendances.
- Manifestes et lockfile racine alignés sur le runtime V2, ses dépendances et la version Node.js 22 minimum.
- CI de sécurité planifiée chaque semaine, contrôles applicatifs exclus de ce cycle pour limiter les builds redondants, et releases bloquées tant que les contrôles de sécurité ou les tests Flutter échouent.
- Nom du paquet Player aligné sur `digital-kiosk-player` et version Flutter CI alignée sur Flutter 3.44.8.
- Identifiant de bundle Flutter iOS aligné sur l'identifiant Android `com.stravaxx.dkclient`.
- Gestionnaire Flutter compatible avec les serveurs HTTP et HTTPS, avec recommandation HTTPS et avertissement sur le trafic HTTP non chiffré.
- URL d’enrôlement Flutter alignée sur `/mobile/connect/enroll`; version du client, système/version et adresse IP observée côté serveur transmis et affichés.
- Entitlement Keychain Sharing ajouté aux configurations Debug et Release du gestionnaire Flutter macOS pour corriger l'erreur Keychain `-34018`.
- Scripts documentés pour distinguer l'API/Panel Node natif, les shells Electron, le Player Capacitor et le client Flutter.
- README mis à jour avec les prérequis, commandes de build par plateforme et limites de signature iOS.
- Smoke test Electron packagé ajouté au job macOS de release après la création du paquet Admin.
- Layouts utilisables dès leur sauvegarde, affectation réservée aux paramètres des écrans et aperçu des layouts sauvegardés dans l’administration.
- Annonces activées selon leur programmation dès l’enregistrement, avec modification, retrait/réactivation et diffusion urgente sans étape de publication.
- Diagnostic d’écran rendu plus lisible avec l’état de connexion et la dernière synchronisation.
- Fin des sessions navigateur créées depuis une credential mobile historique : `/api/mobile/connect/web-session` retourne désormais `410` et les profils distants restent confinés au Gestionnaire.
- Réduction maximale des credentials mobiles à 24 heures, maintien temporaire du Bearer pour les anciens Gestionnaires compatibles, révocation immédiate depuis le panel et sessions navigateur strictement interdites.
- Renforcement du modèle de menaces avec le scénario `TM-11` pour les appareils mobiles distants et les sessions navigateur.
- Accès distant hors réseau local basé sur Tailscale/Headscale : IP Tailnet privée, aucune redirection de port, aucune redirection WAN et aucun nom DNS public obligatoire.
- Gestionnaire mobile distant limité aux credentials Ed25519 approuvés, avec scopes et instances restreints.
- Endpoint mobile `/api/mobile/connect/remote/status` indiquant explicitement le transport privé, l’absence de session navigateur et l’exigence de signature.
- Aperçu des prochaines occurrences récurrentes avant enregistrement, modification/déplacement d’une seule occurrence et détection des conflits de salles.
- Import/export iCalendar `.ics`, récurrence RRULE, exclusions EXDATE et identifiant externe stable.
- Notifications navigateur locales pour rappels, modifications et annulations d’événements.
- Snapshot hors ligne du runtime Player avec rétention configurable et purge automatique lors d’un nouveau pairing ou d’une révocation.

### Suppressions

- Autorisations d'installation et métadonnées résiduelles Prisma du manifeste racine, le runtime actif utilisant TypeORM.
- Commandes historiques qui faisaient référence à l'ancien périmètre Prisma et ne décrivaient pas les migrations V2.
- Dépendance du build Capacitor à un jeu d'icônes iOS préexistant : les icônes natives sont maintenant générées depuis le branding du Player.
- Suppression du pont de session navigateur permettant à une credential mobile historique de devenir une session admin Web.

### Validations et limites

- Typecheck, build Admin/API et validation i18n réussis ; Vitest complet : 68 fichiers, 440 tests réussis. Tests Node Electron/Player : 74 réussis.
- Réglages mobiles distants testés côté API : credential Ed25519 obligatoire, sessions navigateur interdites, scopes limités et expiration courte.
- Empaquetage macOS Admin vérifié sur un `.app` réel : les 20 dépendances serveur sont présentes dans `app-bundle/node_modules` et le smoke packagé réussi.
- Build Player Web/Node et démarrage du serveur natif vérifiés ; `/api/readiness` confirme base et stockage disponibles.
- Flutter : analyse sans erreur, 30 tests réussis ; builds iOS/iPadOS simulateur et appareil réussis sans signature.
- Player Capacitor : builds iOS/iPadOS simulateur et appareil réussis sans signature ; builds Android debug et release non signé réussis.
- Android : builds Flutter APK/App Bundle réussis après installation du JDK et des outils SDK.
- Paquets Electron macOS Admin et Player créés ; smoke test de l'Admin packagé réussi et démarrage du Player packagé confirmé.
- Les builds iOS appareil sont non signés ; App Store/TestFlight requiert identifiants de bundle enregistrés, profils et signature configurés. Aucun appareil physique ni déploiement de production n'a été validé.
- Le client Flutter Android utilise actuellement la signature de debug ; le Player Capacitor Android a été validé en debug seulement. La signature de distribution Android et les tests sur appareils physiques restent à configurer/exécuter.
- Le packaging serveur Windows/Linux reste hors de ce périmètre et est différé. Les tâches ouvertes restent suivies dans [la feuille de route V2](specs/001-V2-roadmap/tasks.md).
- Avertissements non bloquants à traiter séparément : 14 vulnérabilités npm de sévérité modérée, bundle Admin principal supérieur à 500 Ko et plugin Flutter `flutter_secure_storage` sans support Swift Package Manager.



## v1.2.0 - 2026-04-27

### Ajouté

- Système RBAC avancé : gestion multi-utilisateurs, groupes, privilèges lecture/écriture, matrice de permissions personnalisable.
- Monitoring temps réel des clients connectés au panel (Electron/Web/Flutter).
- Endpoint d’usage système : CPU %, RAM %, réseau Mb/s.
- Endpoint de téléchargement multi-plateformes (Windows/Linux/Android) prêt pour QR code.
- Synchronisation automatique des droits et groupes sur toutes les interfaces (web, Electron, Flutter).
- Ajout d’un onglet “Téléchargements” sur le web avec QR code et liens directs.
- Icône branding appliquée sur toutes les surfaces Electron (fenêtres, tray, notifications).
- Packaging Windows admin tout-en-un avec bundle serveur embarqué dans l’application Electron.
- App Electron player Windows dédiée avec mode plein écran, artefacts installables et portables.
- Persistance explicite de l’identité/token player côté Electron via stockage local dédié.
- Scripts de packaging Windows `package:admin:win` et `package:player:win`.
- Encoche paramètres (notch) bas-droite du player : configuration de l'URL, de l'instance, du mode plein écran et du démarrage automatique au login Windows.
- Persistance des paramètres player via `player-config.json` dans le dossier utilisateur Electron.
- Prise en charge du démarrage automatique au login Windows/macOS via `app.setLoginItemSettings`.
- Handlers IPC `player:settings-load`, `player:settings-save`, `player:settings-apply` exposés dans le player et dans le shell admin.
- Pipeline CI/CD GitHub Actions complet : build web/API, renderer Electron, Flutter manager Windows/APK/AAB, déclenché sur push et pull-request.
- Pipeline de release GitHub Actions : extraction automatique de la section la plus récente du changelog, création de release taguée, upload des artefacts renommés.
- Option `--latest` dans `scripts/extract-release-notes.cjs` pour extraire uniquement la dernière version du changelog.
- Raccourcis bureau créés automatiquement par les installateurs NSIS pour "Digital Kiosk Desktop" et "Digital Kiosk Player".
- Internationalisation FR/EN du panel admin avec bascule de langue persistée.
- Billet de documentation complet sur le tour du projet v1.2.0 dans le blog VitePress.

### Modifié

- Sécurisation et centralisation de la logique d’authentification et de permissions sur toutes les routes API.
- Refactorisation du backend pour supporter la matrice de permissions dynamique et les groupes.
- Amélioration du système de logs et de la traçabilité des actions admin.
- Mise à jour du système d’update web : affichage détaillé de l’état, gestion avancée des erreurs, meilleure UX lors des mises à jour.
- Uniformisation des fenêtres Electron (manager/settings/player/admin) pour utiliser la même logique de titlebar custom.
- Refonte de l’édition des playlists côté Flutter avec un mode guidé par blocs médias (assets locaux, URL, iframes, markdown) et réordonnancement visuel.
- Refonte complète du README et des guides principaux avec contenu FR/EN aligné sur le runtime actuel.
- Mise à jour des guides d’installation, déploiement, modes d’exécution, pairing player et dépannage.
- Normalisation du runtime Electron packagé pour utiliser des répertoires de données utilisateur en écriture.
- Script `prepare-electron-bundle.cjs` renforcé : copie du dossier `node_modules` complet dans le bundle pour garantir la résolution des dépendances du serveur en mode packagé.
- Stratégie de reset du bundle rendue robuste sur Windows (rotation + retries sur `ENOTEMPTY`).
- Injection de `NODE_PATH` dans l'environnement du processus serveur enfant en mode packagé.
- Documentation VitePress : suppression de l'entrée "Agent Kiosk C++" de la sidebar et du guide dédié.

### Corrigé

- Correction de la gestion des sessions admin et de la révocation des droits en temps réel.
- Correction de la propagation des droits sur les endpoints sensibles.
- Correction de la détection des clients connectés et du rafraîchissement temps réel.
- Correction de la collecte des métriques système (CPU/RAM/réseau) sur tous les OS supportés.
- Correction de la saisie Flutter qui injectait `-` dans plusieurs formulaires (écrans, layouts, salles, événements, playlists), causant des enregistrements invalides.
- Correction de l’enregistrement des événements Flutter pour une compatibilité de rendu player/web alignée avec les champs attendus.
- Correction de l’upload assets Flutter pour conserver le nom de fichier (et son extension), afin de restaurer la prévisualisation navigateur.
- Correction des boutons minimise/maximise/fermeture du panneau admin Electron via preload et titlebar custom câblée au renderer web.
- Correction du player Electron pour conserver son identité même hors `localStorage` persistant.
- Correction du lancement du serveur packagé pour qu'il démarre depuis le bundle embarqué au lieu d'un environnement Node externe.
- Correction de l'erreur `MODULE_NOT_FOUND` pour `express` et autres dépendances lors du démarrage du serveur en mode packagé.
- Correction du verrouillage de fichier Windows (`ENOTEMPTY`) lors de la reconstruction du bundle Electron.

### Supprimé

- Suppression du code legacy Next.js et des dépendances inutilisées.
- Nettoyage des scripts de build et de migration obsolètes.
- Suppression de l'agent natif C++ (`kiosk-agent-cpp`) et de tous ses scripts, guides et références — remplacé par l'app Electron player Windows.

---

## v1.1.0 - 2026-03-18

### Ajouté

- Refonte de l’interface admin sur la stack Vite + React Router + composants Radix.
- Nouveau parcours calendrier avec recherche depuis la navbar, panneau de filtres latéral, tri par date/nom/salle et remise à zéro globale.
- Système de mise à jour en arrière-plan avec sauvegarde automatique de la base et du storage avant exécution.
- Suivi de progression de mise à jour côté backend et exposition d’un état détaillé pour l’interface d’administration.
- Intégration d’un statut visuel “En mise à jour” dans l’interface admin.
- Migration des données JSON vers SQLite/Prisma avec conservation d’une sauvegarde.

### Modifié

- Standardisation du runtime autour de Vite pour le frontend d’administration.
- Simplification de la CI/CD GitHub pour ne plus construire de panel Next.js séparé.
- Packaging de release recentré sur le build Vite et le serveur Node principal.
- Vérification des releases GitHub basée sur la version applicative et les tags sémantiques.

### Corrigé

- Correction des erreurs TypeScript, CSS et accessibilité bloquantes sur les pages admin.
- Correction du routage WebSocket système pour le développement local.
- Gestion non bloquante des réponses GitHub 404 lors de la vérification de release.
- Nettoyage des tests legacy liés à Next.js et exclusion explicite de ces tests dans Vitest.

## v1.0.0 - Version initiale

### Fonctionnalités initiales

- Première release stable de Digital Kiosk.
- Panel d’administration pour la gestion des écrans, layouts, playlists, assets et salles.
- API Node.js/Express pour la persistance, les logs et la synchronisation système.
- Player et télémétrie de base pour le suivi des écrans.
- Documentation initiale d’installation, d’exploitation et de déploiement.
