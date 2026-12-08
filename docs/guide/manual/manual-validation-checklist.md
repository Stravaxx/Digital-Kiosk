# Checklist de validation manuelle

Cette checklist regroupe les vérifications qui nécessitent votre environnement,
un fournisseur externe ou une interaction réelle. Les tests automatisés déjà
passés ne sont pas à refaire ici. Cochez chaque résultat et notez les étapes
qui échouent, sans partager de mots de passe, secrets client ou jetons.

## Gestion des instances

À faire sur une instance de test avec un compte administrateur :

- [ ] Ouvrir **Paramètres > Accès et sécurité > Instances**.
- [ ] Créer une instance portant un nom reconnaissable, par exemple
  `QA-instance-1`, puis l’ouvrir.
- [ ] Vérifier que son nom apparaît dans l’interface.
- [ ] Créer une donnée identifiable dans cette instance, par exemple une salle
  nommée `TEST-INSTANCE-1`.
- [ ] Basculer vers une autre instance accessible et vérifier que cette donnée
  n’y apparaît pas.
- [ ] Revenir à `QA-instance-1` et vérifier que la donnée est toujours présente.

**Résultat attendu :** la création et le changement d’instance fonctionnent,
et les données restent isolées.

## Connexion OIDC réelle

N’effectuer ce test que si vous disposez d’un fournisseur OIDC de test
(Keycloak, Authentik ou autre) et d’une application cliente configurée :

- [ ] Enregistrer auprès du fournisseur l’URI de callback correspondant à
  l’adresse publique de test :
  `https://<adresse-publique-de-test>/api/auth/oidc/callback`.
- [ ] Dans **Paramètres > Accès et sécurité**, configurer l’émetteur (*issuer*),
  l’identifiant client, le secret client et les correspondances de claims,
  rôles et groupes nécessaires. Ne pas transmettre le secret dans le compte
  rendu.
- [ ] Conserver un compte administrateur local de secours.
- [ ] Se connecter via OIDC avec un compte de rôle limité.
- [ ] Vérifier que le compte, le rôle et les groupes sont corrects et que les
  pages/actions interdites restent inaccessibles.
- [ ] Tester les correspondances de groupes si elles sont configurées.
- [ ] Se déconnecter et vérifier que le compte local de secours fonctionne.

**Résultat attendu :** la connexion aboutit et les permissions attribuées
correspondent aux claims configurés. Les tests OIDC automatisés ne remplacent
pas ce test avec un véritable fournisseur.

## Mise à jour gérée du serveur

À faire uniquement sur un serveur de test isolé, avec un manifeste signé pour
une version supérieure et une sauvegarde vérifiée :

- [ ] Préparer une instance de test avec ses propres données SQLite et ses
  propres fichiers importés.
- [ ] Configurer l’URL HTTPS du manifeste et la clé publique correspondante.
- [ ] Avec un compte `update:read`, vérifier l’état de la mise à jour et
  confirmer que l’installation n’est pas autorisée.
- [ ] Avec un compte `update:write`, vérifier qu’une version réellement
  supérieure est proposée.
- [ ] Lancer l’installation et la confirmer explicitement.
- [ ] Après le redémarrage, vérifier la version, les données SQLite et les
  fichiers importés.
- [ ] N’essayer le rollback qu’après avoir vérifié la sauvegarde et la
  compatibilité des migrations.

**Résultat attendu :** l’installation sauvegarde les données prises en charge
et le serveur redémarre sur la nouvelle version. Le rollback restaure les
fichiers applicatifs, mais n’annule pas les migrations de base de données.
L’installation gérée est limitée à SQLite ; les autres moteurs nécessitent une
sauvegarde native et une procédure manuelle. Voir aussi [le guide des mises à
jour](./updater).

## Application Electron

Les tests automatisés du gestionnaire Electron ont réussi. Le test réel doit
être effectué avec une installation de test sur une plateforme prise en charge :

- [ ] Windows : installation compatible NSIS.
- [ ] Linux : paquet AppImage compatible.
- [ ] Vérifier que la mise à jour demande une confirmation avant installation,
  affiche sa progression et redémarre correctement.
- [ ] Vérifier que le rollback ne propose que les versions antérieures
  compatibles et tester uniquement avec une sauvegarde.

L’installation intégrée n’est pas activée pour toutes les plateformes et tous
les formats. En particulier, les paquets macOS signés ad hoc et non notarisés,
Windows portable et Linux `.deb` restent manuels ; un refus pour plateforme
non prise en charge est attendu. Si vous avez déjà un paquet compatible construit,
le smoke test est disponible ainsi :

```sh
DK_ELECTRON_PACKAGED_APP="/chemin/vers/DK Server.app" npm run test:electron:packaged
```

Le chemin doit viser le paquet construit sur la plateforme où le test est lancé.

## Modes CLI

Utiliser un répertoire de données neuf, réservé au test. Cette commande démarre
le serveur dans un terminal interactif :

```sh
node scripts/digital-kiosk.cjs server start --terminal --host 127.0.0.1 --port 4188 --data-dir "/chemin/absolu/vers/dk-cli-test"
```

- [ ] Vérifier que le tableau TTY démarre et affiche l’état du serveur.
- [ ] Se connecter à cette instance puis vérifier l’activité et les logs affichés.
- [ ] Arrêter le serveur avec `Ctrl+C`.
- [ ] Relancer la même commande sans `--terminal` et vérifier que les logs
  restent lisibles dans le terminal.
- [ ] Arrêter le serveur avec `Ctrl+C`.

Ne pas utiliser le répertoire de données d’une instance réelle pour ce test.

## Compte rendu

Pour indiquer les résultats, copier ce modèle dans votre réponse. Remplacer les
crochets par `réussi`, `échoué` ou `non configuré` et noter l’étape concernée :

```text
Instances : [résultat] — étape :
OIDC réel : [résultat] — étape/message expurgé :
Mise à jour serveur : [résultat] — étape :
Electron : [plateforme et résultat] — observation :
CLI terminal : [résultat] — observation :
CLI sans tableau : [résultat] — observation :
```

Ne joignez aucun mot de passe, secret client, jeton ou donnée personnelle.
