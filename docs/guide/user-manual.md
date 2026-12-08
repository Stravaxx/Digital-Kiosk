# Manuel utilisateur

Ce manuel décrit le fonctionnement opérateur actuel du panel Digital Kiosk
V2. Les fonctions peuvent varier selon les permissions : un élément masqué
n’est pas une autorisation, les routes restent protégées côté API.

## 1. Installation et premier accès

1. Démarrer l’application selon le [guide d’installation](./installation).
   En développement, l’API et le panel utilisent normalement
   `http://127.0.0.1:4173`.
2. Ouvrir `/login`. Si aucune instance n’est initialisée, créer le premier
   compte administrateur. Conserver un mot de passe long hors du dépôt et des
   journaux.
3. Après connexion, ouvrir **Paramètres > Général** pour définir le nom
   d’instance, la locale et le fuseau horaire. Ces valeurs peuvent aussi être
   requises pour les heures du calendrier et les rapports.
4. Vérifier que la base de données et le stockage sont prêts. Une erreur
   readiness signifie que le démarrage doit être corrigé avant les opérations.
5. Depuis **À propos**, lancer le tutoriel interactif si nécessaire. Il est
   optionnel et peut être relancé.

## 2. Tableau de bord

Le tableau de bord résume les écrans en ligne, hors ligne ou en attente,
l’activité récente, les prochains événements et les raccourcis. Lors d’une
perte API, le tableau peut afficher une limitation ou des données temporaires ;
rafraîchir après restauration du réseau. Les compteurs ne remplacent pas les
pages **Écrans**, **Journaux** et **Alertes**.

## 3. Salles

Dans **Salles**, créer une salle avec son nom et les informations disponibles.
Ouvrir sa fiche pour modifier ou supprimer l’enregistrement. Une salle déjà
référencée par un événement ne peut pas être supprimée tant que cette référence
existe. Affecter les Players aux salles afin de tenir compte du calendrier et
des cibles de groupe.

## 4. Écrans et pairing

Dans **Écrans**, consulter les statuts, salles, layouts assignés et commandes
en attente. Pour appairer un Player :

1. Sur le Player, démarrer un pairing afin d’obtenir un identifiant, une clé
   publique et un PIN à huit chiffres.
2. Dans **Écrans**, rechercher ou approuver la demande, selon le client
   utilisé. [Le guide de pairing détaillé](./player-pairing) décrit les preuves
   cryptographiques et les limites de durée.
3. Assigner le nom d’écran, la salle et, si disponible, le contenu souhaité.
4. Valider l’autorisation. Un PIN ou ticket expiré doit être relancé.
5. Vérifier l’état en ligne et envoyer une commande de rechargement si nécessaire.

Les route directes d’écrans, les PIN et les jetons sont sensibles. Ne jamais
publier les tokens dans les captures, tickets ou historiques shell.

## 5. Médias

Dans **Médias**, téléverser un ou plusieurs fichiers avec un navigateur
compatible. Vérifier les types acceptés, la taille maximale et le quota. Une
erreur `STORAGE_QUOTA` indique que le quota est atteint ; `FILE_TOO_LARGE`
indique la limite effective ; `ASSET_IN_USE` signifie que le média reste
référencé.

L’import de fichier transformé est actuellement désactivé. Utiliser
l’upload standard. Supprimer uniquement les médias qui ne sont plus utilisés
par une playlist, une annonce ou un contenu publié.

## 6. Playlists

Dans **Playlists**, créer une liste, lui donner un nom, ajouter des médias ou
types autorisés, les ordonner, régler les durées et choisir les écrans ou
groupes ciblés. Publier pour créer un snapshot livré au Player. Les modifications
d’un brouillon ne modifient pas automatiquement le snapshot publié : publier
de nouveau après modification.

Dépublier retire la disponibilité au Player. Les médias supprimés ou devenus
inaccessibles peuvent être signalés pendant la lecture.

## 7. Calendrier

Dans **Calendrier**, choisir une salle, un titre, des horaires et les champs
de mise à disposition. Les vues Liste, Jour, Semaine et Mois offrent différents
contrôles d’inspection. Les événements multi-jours apparaissent sur toutes les
dates occupées dans la vue Mois.

Une modification simultanée peut provoquer un conflit de version. Ne pas
refaire la modification sans relire le serveur : choisir explicitement la
version à conserver puis resoumettre.

## 8. Message express et annonces

Dans **Message express**, saisir le texte temporaire, choisir un média ou une
playlist existante et publier. La publication remplace le contenu normalement
diffusé sur l’instance. Utiliser **Arrêter la diffusion** pour retirer le
Message express et reprendre le layout assigné ou l’écran d’accueil s’il n’y en
a pas.

Les annonces prennent une date/heure de début et de fin, une priorité, des
écrans ou groupes ciblés et un état activé. Les modifications restent
inédites jusqu’à publication. Une fin doit être postérieure au début.

## 9. Layouts : état réel

**La création et l’édition de layouts ne sont pas disponibles dans le panel
actuel.** Les pages directes exposent l’état « en travaux » et ne doivent pas
être présentées comme une fonction opérationnelle. Les playlists, snapshots
Media/Playlist et Message express sont les chemins disponibles. Les routes API
de layout restent documentées pour l’intégration technique, mais ne constituent
pas un workflow utilisateur prêt.

## 10. Modèles

La page Modèles peut afficher les éléments disponibles ou l’état de la page
selon l’implémentation installée. Ne pas supposer qu’un modèle publiable existe
si l’interface ne fournit pas l’action de création/édition.

## 11. Paramètres

Dans **Paramètres**, vérifier séparément :

- général : nom d’instance, locale, fuseau horaire ;
- lecture : diffusion, transitions et règles disponibles ;
- stockage : taille maximale d’upload, quota et rétention ;
- alertes : seuil hors ligne, stockage, CPU ;
- sécurité : utilisateurs, groupes, rôles personnalisés et permissions ;
- OIDC : fournisseur, URL de callback, découverte ou valeurs explicites,
  activation et mappage des rôles.

Ne pas activer une fédération sans vérifier les certificats, callback et
données du fournisseur. Les secrets OIDC ne sont jamais renvoyés comme texte
clair par la configuration publique.

## 12. Utilisateurs, rôles, groupes et OIDC

Créer les comptes depuis l’administration prévue et affecter un rôle intégré
ou personnalisé. Les permissions utilisent les domaines `dashboard`, `screens`,
`rooms`, `meetings`, `assets`, `playlists`, `layouts`, `operations`, `alerts`,
`logs`, `maintenance`, `security` et `update`. Limiter les groupes aux besoins
réels et retirer les sessions mobiles révoquées.

OIDC permet une connexion fédérée lorsque configurée. En cas d’échec,
vérifier le client/provider, l’URL de callback, les journaux et l’état
`federated/unavailable` sans exposer les secrets.

## 13. Journaux, audit et alertes

**Journaux** filtre par niveau, source et période. Développer le contexte
seulement si nécessaire et ne pas inclure de tokens dans les exports.
**Audit** montre les actions sensibles. Les alertes peuvent être acquittées,
silencées ou résolues selon les permissions ; une alerte générée peut être
supprimée automatiquement quand sa cause disparaît.

## 14. Mises à jour

La page **À propos/Update** vérifie les releases et affiche l’état. L’installation
automatique et le rollback sont actuellement indisponibles par défaut. Une
configuration ou un appel API positif ne garantit pas la disponibilité d’un
binaire, de droits plateforme ou d’un installer externe.

## 15. Sauvegarde, restauration et permissions

Avant toute opération sensible :

- arrêter ou restreindre les écritures ;
- faire une sauvegarde SQLite/snapshot vérifiable ;
- vérifier les droits sur les fichiers et dossiers ;
- documenter la version, l’heure et l’opérateur ;
- tester la restauration sur une copie séparée.

Consulter `npm run commands` pour lister les commandes de base de données :
`database backup`, `database restore`, `database migrate` et `database status`.
Ne pas restaurer un snapshot sur une version incompatible sans
migration ni sauvegarde préalable.

## 16. Dépannage

- **Login impossible :** vérifier l’initialisation, compte désactivé,
  mot de passe, cookies et horloge.
- **403 CSRF :** obtenir un nouveau jeton depuis `/api/auth/csrf` ou
  recharger la session après login.
- **Écran hors ligne :** vérifier le token Device, réseau, heure, heartbeat
  et révocation.
- **Média absent :** vérifier format, stockage, permissions, référence de
  playlist/snapshot et accès blob.
- **Conflit calendrier :** recharger l’événement et résoudre la version
  explicitement.
- **API 503 :** contrôler base, dossiers storage/import et readiness.
- **Layout inaccessible :** fonction volontairement indisponible ; utiliser
  Message express ou playlists.

Pour les détails techniques : [Dépannage](./troubleshooting),
[Référence API](../reference/api), [Métriques](./operational-metrics).
