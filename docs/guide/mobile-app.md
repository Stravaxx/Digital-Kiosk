# Gestionnaire Flutter

Le Gestionnaire est le client Flutter Material 3 de Digital Kiosk. Il se
connecte à une instance V2 et permet d’associer des Players, consulter les
écrans et alertes, et gérer les événements des salles sans ouvrir une page CMS
embarquée.

## Installation et lancement

Prérequis : Flutter/Dart compatibles avec `clients/flutter-manager/pubspec.yaml`.
Pour développer, depuis le dépôt :

```bash
cd clients/flutter-manager
flutter pub get
flutter analyze
flutter test
flutter run
```

Le projet comprend les cibles Android, iOS/iPadOS, macOS, Windows et Linux.
Les builds mobiles nécessitent les outils de plateforme correspondants
(Android SDK et JDK, ou Xcode et CocoaPods pour Apple). Les commandes et
contournements spécifiques aux plateformes sont décrits dans le
[guide d’installation](./installation.md).

Dans l’écran de connexion, saisir l’URL complète de l’instance en `https://`.
HTTP est refusé sur toutes les plateformes afin d’empêcher l’interception des
credentials et des tickets d’association. Pour la découverte locale du Player,
configurer `PUBLIC_ORIGIN` avec une origine HTTPS canonique et un certificat
valide; cette origine sécurisée est annoncée séparément du port local HTTP.
Changer l’URL du serveur efface les credentials et demandes
d’association liés à l’ancienne adresse. La première connexion et chaque
renouvellement de session mobile passent par l’approbation demandée à un
utilisateur connecté sur l’instance.

## Navigation et fonctionnalités

### Écrans

L’onglet **Écrans** liste les Players associés et les demandes en attente.
Les écrans, alertes, compteurs de lecteurs du tableau de bord et prochains
événements sont actualisés automatiquement toutes les minutes lorsque leur
onglet est ouvert.
S’il n’y a aucun écran, l’application affiche **« Aucun écran n’a été ajouté
dans votre instance, en ajouter un ? »** et le bouton **Ajouter un écran**.
Sur Android et iOS/iPadOS, ce bouton ouvre le scanner QR ; sur les autres
plateformes, il place le curseur dans le champ PIN. Le pairing demande une
preuve cryptographique du Player et l’approbation de l’utilisateur de
l’instance ; le PIN seul n’autorise pas l’accès.

### Calendrier

L’onglet **Calendrier** utilise les composants Material 3 de Flutter et l’API
de planification V2 :

* **Jour**, **Semaine** et **Mois** changent la période consultée.
* Les flèches et le sélecteur de date permettent de parcourir les périodes.
* La vue mensuelle présente toujours les six semaines de la grille, y compris
  les jours adjacents, et indique les événements qui traversent plusieurs jours.
  Le calendrier se synchronise automatiquement chaque minute et propose le tri
  chronologique, A → Z ou Z → A.
* **Événement** ouvre le formulaire de création. Un événement nécessite un
  titre, une salle, un début et une fin.
* Les actions d’un événement permettent de modifier ou de supprimer la série.
  La suppression d’un événement récurrent retire toute sa série.
* Les répétitions acceptent quotidien, hebdomadaire, mensuel ou annuel, un
  intervalle, des jours de semaine pour le mode hebdomadaire et une fin par
  nombre d’occurrences ou par date.

Les horaires saisis sont convertis en instants UTC et la série conserve
l’identifiant de fuseau IANA local de l’appareil (par exemple
`Europe/Paris`) pour que les répétitions restent à l’heure locale lors des
changements d’heure. Il faut créer les salles dans l’instance avant de leur
attribuer des événements.

Le calendrier utilise `GET /api/meetings`, `POST /api/meetings`,
`DELETE /api/meetings/:id` et `GET /api/rooms`. Le `POST` crée un événement
sans identifiant ou met à jour celui dont le champ `id` est fourni ; une mise à
jour transmet aussi `expectedVersion`. Si l’événement a changé depuis sa
lecture, le serveur répond `409 MEETING_VERSION_CONFLICT` avec les deux versions
et l’application demande laquelle conserver avant toute nouvelle écriture. Les
permissions mobiles correspondantes sont `meetings:read`, `meetings:write`
et `rooms:read`. Voir la [référence API V2](../reference/api.md) pour les
schémas et réponses.

### Alertes, thèmes et informations

L’onglet **Alertes** affiche les signalements de l’instance et distingue
l’indisponibilité réseau des listes vides. Une alerte peut être supprimée après
confirmation ; le droit `alerts:write` est demandé à l’approbation du client
mobile. Les alertes générées masquées ne réapparaissent pas tant que le problème
source persiste.

Dans **Réglages**, l’utilisateur peut choisir la langue, le mode clair/sombre
et une couleur d’accent (bleu, rouge, vert, orange, gris ou violet). Les
préférences d’apparence sont locales et persistent sur l’appareil. Les
champs et sélecteurs utilisent le thème Material 3 commun aux boutons.

**Informations sur l’application** présente l’icône, le nom, la description,
le dépôt GitHub, la version, le numéro de build et les dépendances directes.

## Stockage et sécurité

Les URLs de serveur, préférences d’affichage et métadonnées non sensibles des
profils sont conservées dans `SharedPreferences`. Les credentials d’accès
mobiles sont conservés dans le stockage sécurisé fourni par la plateforme,
pas dans les préférences ordinaires. La déconnexion tente de révoquer le
credential auprès du serveur et le retire du stockage local.

Les appels authentifiés utilisent le credential mobile et les permissions
accordées par l’instance. Toutes les requêtes vers l’API du gestionnaire
nécessitent HTTPS ; configurer TLS ou un reverse proxy HTTPS avant de connecter
l’application.

### Accès distant sécurisé hors réseau local

Pour utiliser le gestionnaire depuis Internet sans ouvrir le routeur ni publier
une adresse publique du serveur, l’architecture recommandée est un réseau
overlay privé basé sur Tailscale ou Headscale :

* le serveur Digital Kiosk rejoint le tailnet et reçoit une adresse CGNAT
  `100.64.0.0/10` ;
* le téléphone rejoint le même tailnet via la fonctionnalité VPN native de
  Tailscale ou via un profil WireGuard géré par le gestionnaire ;
* aucune règle NAT, port WAN ou nom DNS public n’est obligatoire ;
* l’application mobile joint directement `http://<adresse-tailnet>:4173` ou
  une origine HTTPS configurée sur le tailnet ;
* les appels HTTP privés sont encore chiffrés par le tunnel overlay ;
* aucune authentification via mot de passe, cookie ou navigateur n’est
  nécessaire pour le gestionnaire distant ;
* seuls les appels Ed25519 signés avec un credential mobile approuvé sont
  acceptés.

Le serveur doit imposer une ACL permettant uniquement au téléphone d’accéder
au port API Digital Kiosk. Le réseau LAN reste hors route : aucun trafic
subnet routing vers les imprimantes, webcams, NAS ou autres services ne doit
être activé. Headscale peut remplacer le service de coordination Tailscale
avec une infrastructure propre à l’organisation.

Sécurité exigée :

* approbation humaine de chaque appareil depuis le panel ;
* `MOBILE_SIGNATURE_REQUIRED` pour tout profil distant ;
* expiration courte des credentials distants, renouvellement automatique ;
* révocation immédiate depuis **Sessions mobiles** ;
* aucune session cookie administrateur créée par le Gestionnaire ;
* aucune ouverture de navigateur pour administrer les ressources ;
* télémétrie de dernière connexion et journal d’audit des décisions ;
* mise à jour automatique du logiciel VPN et verrouillage biométrique de
  l’application mobile.

## Architecture

* Code Flutter : `clients/flutter-manager/lib/`.
* Interface et navigation : `src/companion_app.dart`.
* Calendrier natif : `src/native_calendar.dart`.
* Connexion, renouvellement sécurisé et appels API : `src/mobile_session.dart`.
* Comptes et profils multi-serveurs : `src/mobile_accounts.dart`.
* Textes français/anglais : `src/mobile_localization.dart`.
* L’API partagée est définie par les routes du serveur et les contrats de
  `packages/contracts/`; le calendrier mobile ne maintient pas une seconde
  base de données d’événements.

## Erreurs courantes

| Symptôme | Vérification |
| --- | --- |
| Serveur introuvable ou inaccessible | Vérifier le schéma `http`/`https`, l’hôte, le port, le réseau et `/api/health`. |
| Demande en attente | Un utilisateur autorisé doit accepter l’enrôlement dans l’instance. Refuser la demande ou recommencer le pairing si elle a expiré. |
| Accès mobile expiré/révoqué | Reconnecter le profil ; l’instance doit autoriser à nouveau le client. |
| Aucun événement affiché | Vérifier la période, le fuseau, les droits `meetings:read` et l’instance active. |
| Création/modification refusée | Vérifier les droits `meetings:write`, l’existence de la salle et que la fin est postérieure au début. |
| Suppression d’alerte refusée | Vérifier le droit mobile `alerts:write` ; si l’ancien credential ne l’inclut pas, ré-enrôler le profil et approuver ce droit. |
| Salle indisponible dans le formulaire | Vérifier `rooms:read`, le réseau et qu’au moins une salle est configurée. |
| Répétition décalée | Vérifier le fuseau local de l’appareil et celui enregistré sur l’événement. Les séries existantes conservent leur fuseau d’origine lors d’une modification. |
| Scan QR indisponible | Autoriser l’accès caméra ; sinon saisir le PIN temporaire du Player dans Écrans. |

Les erreurs renvoyées par le serveur sont affichées dans l’interface ; réessayer
après avoir corrigé les droits ou la connectivité. Une erreur de chargement des
salles n’empêche pas de consulter les événements et fournit une action de
nouvelle tentative.

## Validation locale

```bash
cd clients/flutter-manager
flutter analyze
flutter test
flutter build apk --debug
```

Les tests widget couvrent le calendrier jour/semaine/mois, la création, la
modification, la suppression d’une série récurrente, l’affichage du fuseau,
l’état vide des écrans, les thèmes et la page d’informations.
