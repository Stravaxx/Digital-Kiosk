# Configurer une connexion OpenID Connect (OIDC)

Ce guide détaille la configuration d’une fédération OIDC dans **Paramètres >
Accès et sécurité**. L’exemple utilise Authentik, mais les mêmes notions
s’appliquent à Keycloak, Google, Microsoft Entra et aux autres fournisseurs
compatibles OIDC.

## Prérequis et URI de redirection

1. Déployez Digital Kiosk sur une origine HTTPS stable en production, par
   exemple `https://kiosk.example.org`.
2. Créez dans le fournisseur un client OpenID Connect de type **confidentiel**
   (confidential client) et conservez son identifiant et son secret.
3. Autorisez exactement cette URI de callback dans le fournisseur :

   ```text
   https://kiosk.example.org/api/auth/oidc/callback
   ```

   Remplacez l’hôte par l’origine publique réelle de Digital Kiosk. Il doit
   correspondre à `PUBLIC_ORIGIN`; aucun chemin différent, paramètre ou
   fragment n’est accepté. En production, la callback doit être en HTTPS.
4. Si le fournisseur propose une liste de *post-logout redirect URIs*,
   ajoutez `https://kiosk.example.org/login`.
5. Conservez un administrateur local fonctionnel pour les essais et les
   interventions en cas d’indisponibilité de l’IdP.

## Découverte automatique

La découverte automatique récupère les métadonnées normalisées du fournisseur
depuis son document OpenID Configuration. Dans **Paramètres > Accès et
sécurité > Fédération OIDC** :

1. Activez la connexion OIDC et sélectionnez le fournisseur.
2. Choisissez **Découverte automatique**.
3. Renseignez l’**URL OpenID Configuration** si le fournisseur fournit une URL
   dédiée. Elle se termine généralement par
   `/.well-known/openid-configuration`. Si elle est laissée vide, Digital Kiosk
   utilise la découverte standard à partir de l’émetteur.
4. Renseignez l’**émetteur (Issuer)** exactement comme dans le champ `issuer`
   du document de configuration. Il s’agit de l’identité de l’IdP, pas de
   l’URL de callback ni nécessairement de l’URL du document.
5. Renseignez le **Client ID**, l’URI de redirection et le secret client.
6. Configurez les claims de rôle et de groupe décrits plus bas, puis
   enregistrez.

### Exemple Authentik

Dans Authentik, créez un fournisseur OAuth2/OpenID et liez-le à une
application. Les URL ressemblent généralement à ceci ; utilisez toujours les
valeurs publiées par votre propre document de découverte :

```text
OpenID Configuration URL:
https://auth.example.org/application/o/digital-kiosk/.well-known/openid-configuration

Issuer:
https://auth.example.org/application/o/digital-kiosk/
```

Le `slug` (`digital-kiosk` dans l’exemple) dépend de l’application Authentik.
Pour vérifier les valeurs exactes, ouvrez le document de configuration et
relevez `issuer`, `authorization_endpoint`, `token_endpoint`,
`userinfo_endpoint`, `jwks_uri` et, si disponible, `end_session_endpoint`.
L’émetteur du document doit correspondre à celui enregistré.

## Saisie manuelle des endpoints

La saisie manuelle est destinée aux fournisseurs ou déploiements pour lesquels
la découverte standard ne peut pas être utilisée. Dans le même panneau :

1. Choisissez **Configuration manuelle**.
2. Renseignez l’émetteur, puis les endpoints ci-dessous avec les valeurs
   publiées par le fournisseur :

| Champ | Métadonnée OIDC | Obligatoire | Utilisation |
| --- | --- | --- | --- |
| Authorize URL | `authorization_endpoint` | Oui | Redirige le navigateur vers la connexion. |
| Token URL | `token_endpoint` | Oui | Échange le code d’autorisation contre les jetons. |
| Userinfo URL | `userinfo_endpoint` | Oui | Récupère les claims du profil et des rôles/groupes. |
| JWKS URL | `jwks_uri` | Oui | Vérifie cryptographiquement la signature du jeton d’identité. |
| Logout URL | `end_session_endpoint` | Non | Après la déconnexion locale, redirige vers la fin de session de l’IdP si elle est fournie. |

Le **JWKS URL** est nécessaire à la validation de signature ; ne le remplacez
pas par une URL devinée. Les endpoints doivent être des URL HTTPS en
production, sans identifiants intégrés, paramètres ou fragment.

## Rôles, groupes et claims

OIDC authentifie l’identité ; Digital Kiosk attribue les permissions à partir
des correspondances configurées :

- **Claim des rôles** : nom de la claim qui contient les rôles/fonctions de
  l’utilisateur dans le jeton ou la réponse UserInfo. L’exemple est `roles`.
- **Correspondance des rôles** : une ligne par valeur envoyée par l’IdP, au
  format `valeur-IdP=role-Digital-Kiosk`. Exemple :

  ```text
  kiosk-admin=admin
  kiosk-operator=operator
  kiosk-reader=viewer
  ```

- **Rôle par défaut** : rôle local accordé lorsqu’aucune valeur reçue ne
  correspond. Choisissez un rôle peu privilégié, généralement `viewer`.
- **Claim des groupes** et **Correspondance des groupes** : facultatifs.
  Chaque ligne associe une valeur de groupe IdP à l’identifiant UUID d’un
  groupe déjà créé dans Digital Kiosk :

  ```text
  kiosk-operations=7e19a6b2-8c19-4bcb-9f38-76cf40d0c601
  ```

  Le claim de groupes doit être présent pour les comptes qui se connectent si
  un nom de claim est configuré. Les groupes locaux doivent exister avant de
  renseigner les correspondances.

Pour Authentik, configurez l’émission des claims `roles` et `groups` dans les
*property mappings* du fournisseur ou dans les scopes disponibles. Une valeur
non mappée ne reçoit jamais le rôle `admin` par défaut : configurez
explicitement un rôle de moindre privilège et testez les correspondances.

## Secret client et priorité de configuration

Le secret client est chiffré côté serveur. Il n’est jamais réaffiché dans
l’interface ni renvoyé par l’API. Laissez son champ vide lors d’une modification
pour conserver le secret déjà enregistré.

Si le serveur est configuré avec des variables d’environnement OIDC, celles-ci
priment sur la configuration enregistrée dans l’interface. Les variables
supportées sont :

```text
OIDC_ISSUER
OIDC_CLIENT_ID
OIDC_CLIENT_SECRET
OIDC_REDIRECT_URI
OIDC_ROLE_CLAIM
OIDC_ROLE_MAP
OIDC_GROUP_CLAIM        # optionnel, à fournir avec OIDC_GROUP_MAP
OIDC_GROUP_MAP          # optionnel, JSON
OIDC_CONFIGURATION_URL  # optionnel, découverte à partir d’un document précis
```

Pour les endpoints manuels, utilisez à la place de
`OIDC_CONFIGURATION_URL` l’ensemble suivant :

```text
OIDC_AUTHORIZATION_URL
OIDC_TOKEN_URL
OIDC_USERINFO_URL
OIDC_JWKS_URL
OIDC_LOGOUT_URL         # optionnel
```

Les correspondances d’environnement sont des objets JSON, par exemple
`OIDC_ROLE_MAP='{"kiosk-admin":"admin","kiosk-reader":"viewer"}'`. Ne configurez
pas en même temps `OIDC_CONFIGURATION_URL` et les endpoints manuels.
Redémarrez le serveur après une modification des variables.

## Vérification sûre

1. Enregistrez d’abord la configuration sans retirer le compte local de secours.
2. Utilisez une fenêtre privée ou un compte de test pour ouvrir **Se connecter
   avec OIDC**.
3. Testez un compte mappé en `viewer`, puis vérifiez que les pages et actions
   d’administration restent refusées.
4. Testez séparément les valeurs de rôles et groupes prévues.
5. Utilisez **Déconnexion** et vérifiez le retour vers la page de connexion
   après la déconnexion distante, si un Logout URL est configuré.
6. En cas d’échec, vérifiez l’heure système, l’issuer exact, les URI autorisées,
   le document de découverte, les claims et les journaux côté serveur. Ne
   partagez pas le secret client, les cookies ou les jetons dans un rapport.

Les tests automatisés couvrent les flux OIDC et la validation des jetons, mais
ne remplacent pas un essai avec le fournisseur et les comptes réels de votre
organisation. Consultez aussi [les paramètres de sécurité](./manual/settings)
et le guide de [dépannage](./troubleshooting).
