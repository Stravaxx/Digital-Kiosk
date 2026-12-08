# Authentification et accès

## Compte administrateur local

Sur une instance vierge, initialiser le premier administrateur depuis le
parcours de bootstrap. Les connexions locales passent par `/api/auth/login` ;
la session est protégée par cookie et le panel utilise un jeton CSRF pour les
opérations d’écriture. Le logout invalide la session via `/api/auth/logout`.

Un compte administrateur peut créer des utilisateurs, réinitialiser leur mot
de passe et gérer leur appartenance aux groupes. Les rôles système
`admin`, `operator` et `viewer` sont complétés par des rôles personnalisés et
des permissions de groupe configurables depuis le catalogue de l’API. Les
permissions de groupe s’ajoutent aux permissions du rôle. Le contrôle côté
serveur demeure la source d’autorisation ; masquer une entrée de menu n’est pas
une mesure de sécurité.

## Connexion fédérée OIDC

Dans **Paramètres > Accès et sécurité**, un administrateur peut configurer
OIDC générique, Authentik, Keycloak, Google ou Microsoft Entra.
L’authentification utilise le flux authorization code avec PKCE, la découverte
du fournisseur et la validation des jetons. Il faut configurer l’issuer HTTPS,
le client, l’URI de redirection exacte, les claims de rôles/groupes, leurs
correspondances et un rôle par défaut.

Le secret client est chiffré côté serveur et n’est jamais retourné par l’API.
Les variables d’environnement configurées pour OIDC priment sur les réglages
enregistrés dans la base. Un administrateur doit conserver un compte local de
secours et tester les claims avec un compte à permissions limitées. Une
identité ou une correspondance invalide ne doit pas accorder d’accès par
défaut.

## Lecteurs et client mobile

Le Player utilise son identité/token d’appareil et le jumelage PIN ; il ne
réutilise pas la session admin. Voir le [guide de pairing](./player-pairing).

Le client mobile demande une autorisation avec `/api/mobile/connect/init`. Un
administrateur approuve la demande, puis le client échange le code
d’approbation contre une clé API dédiée. Révoquer les clés ou tokens après un
incident et ne jamais les copier dans les journaux ou tickets publics.

Consulter la [référence API](../reference/api) pour les contrats et routes
exposés.
