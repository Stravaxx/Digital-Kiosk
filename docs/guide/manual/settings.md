# Paramètres

Les réglages sont séparés par catégorie. Les formulaires d’instance utilisent
**Enregistrer les modifications** ; les actions de gestion des comptes et des
rôles s’appliquent immédiatement. Le mode Maintenance a été retiré.

## Général

Le **Nom de l’instance** est facultatif. Lorsqu’il est renseigné, il apparaît
dans l’interface à la place de l’ancien nom statique ; s’il est vide, aucun nom
d’instance n’est affiché. Le fuseau horaire et la langue sont enregistrés pour
l’instance. Le bandeau de logos du Player se règle dans cette catégorie :
importer ou sélectionner des images de la bibliothèque, puis définir leur ordre
de défilement. Le bandeau est rendu uniquement si l’option d’instance est active
et si le widget « Bandeau de logos » est présent et visible dans le layout de
l’écran.

## Diffusion / Player

Régler la durée par défaut d’un élément, l’intervalle des heartbeats, l’effet
et la durée des transitions (`none`, `fade`, `slide`, `wipe` ou `zoom`). Ces
valeurs sont transmises au Player au démarrage et lors des heartbeats. Vérifier
le rendu après un changement ; les préférences système de réduction des
animations restent respectées.

## Stockage

Les limites de taille de fichier et de quota acceptent des unités lisibles
(par exemple `500 Mo`, `2 Go` ou `1 To`) plutôt que des octets. La taille
maximale d’un fichier ne peut pas dépasser le quota. Le panel vérifie également
la capacité actuellement allouable sur le disque, en tenant compte de l’espace
libre et de l’usage média existant ; le serveur répète cette validation avant
d’enregistrer le quota.

## Accès et sécurité

Un administrateur peut créer des comptes et choisir un rôle. Les rôles système
`admin`, `operator` et `viewer` sont disponibles, et les rôles personnalisés
peuvent assembler les permissions autorisées. Les permissions sont présentées
dans des panneaux repliables. Les groupes s’ouvrent dans un panneau de
sélection avec leur matrice de permissions ; plusieurs groupes peuvent être
attribués à un utilisateur. Les droits de groupe s’ajoutent aux droits du rôle
et ne les retirent pas. Le rôle `admin` conserve l’accès complet.

La fédération utilise le flux OpenID Connect (authorization code avec PKCE).
Les fournisseurs configurables comprennent OIDC générique, Authentik,
Keycloak, Google et Microsoft Entra. L’administrateur renseigne l’émetteur,
l’URL de configuration ou les endpoints manuels, l’identifiant, l’URI de
redirection, les claims et les correspondances de rôles/groupes. Le secret
client est chiffré côté serveur et n’est jamais réaffiché. Une surcharge OIDC
par variables d’environnement reste prioritaire sur la configuration
enregistrée ; conserver un compte local administrateur de secours et tester
les correspondances avec un compte à permissions limitées. Voir le
[guide complet de configuration OIDC](../oidc-configuration).

## Alertes et seuils

Configurer les seuils d’indisponibilité, d’occupation du stockage et du CPU.
Le système produit des alertes selon la télémétrie reçue ; un Player hors ligne
ne fournit pas de nouvelles mesures pendant sa déconnexion.

## Rapports et SMTP

Les options SMTP sont regroupées dans leur catégorie. Leur disponibilité
dépend des capacités du serveur ; une configuration n’atteste pas à elle seule
qu’un envoi externe a abouti.

## Mises à jour

La page présente les informations des releases GitHub du dépôt, leurs notes
Markdown et les liens des fichiers téléchargeables. Un manifeste de mise à jour
signé peut également être vérifié lorsqu’il est configuré. L’installation
automatique et le rollback ne sont pas disponibles : ne pas utiliser un lien
de release comme preuve qu’une mise à jour de l’instance a été appliquée.
