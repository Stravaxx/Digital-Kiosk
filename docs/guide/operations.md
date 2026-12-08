# Exploitation

## Contrôles quotidiens

- Vérifier l’API via `GET /api/health` ou `npm run api:verify`.
- Examiner Tableau de bord et Écrans pour repérer les lecteurs en attente, hors ligne ou sans heartbeat récent.
- Utiliser les vues d’exploitation auxquelles le compte a accès, puis Alertes et Journaux pour l’investigation.
- Après un changement de contenu, vérifier le rendu sur le player lui-même.

## Mise en service d’un lecteur

1. Vérifier que l’appareil peut joindre l’URL du serveur.
2. Ouvrir `/player`, récupérer le PIN, puis l’associer dans **Écrans**.
3. Affecter écran, salle, layout et contenu requis.
4. Confirmer l’affichage et la réception des heartbeats.

Le player conserve un instantané de dernière configuration connue pour les coupures temporaires. Le statut et la télémétrie reflètent les dernières données reçues et peuvent avoir du retard.

## Diagnostiquer les incidents

- **Lecteur hors ligne** : vérifier réseau, processus du player, heure de l’appareil et dernier heartbeat.
- **Écran vide** : confirmer l’association, le layout, les éléments actifs de la playlist et l’accès aux médias.
- **Alerte récurrente** : consulter Journaux avant d’ajuster un seuil.
- **Espace insuffisant** : consulter `/storage` si le compte y a accès et réduire les fichiers volumineux.

## Rapports d’occupation

La page **Occupation des salles** rapporte les durées planifiées à partir des événements du calendrier. Les intervalles chevauchants d’une même salle ne sont comptés qu’une fois; les durées sont ventilées par jour dans le fuseau IANA demandé. Les salles supprimées restent identifiables grâce aux snapshots d’archivage.

L’export CSV suit les filtres visibles. La rétention cible est de 365 jours pour les métriques, 30 jours pour les journaux et 7 jours pour le cache local du player. Une durée planifiée ne doit pas être interprétée comme une mesure de présence physique.

## Sauvegardes et mises à jour

Sauvegarder la base active et le stockage média avant une intervention
destructive. Pour SQLite, V2 fournit les commandes suivantes ; elles vérifient
l’intégrité et refusent d’écraser un fichier existant. Pour les autres moteurs,
utiliser leurs outils natifs.

```bash
npm run commands -- database backup --path /secure/backups/digital-kiosk.sqlite
npm run commands -- database restore --source /secure/backups/digital-kiosk.sqlite --path /secure/restore/digital-kiosk.sqlite
```

Le contrôle de mise à jour V2 vérifie un manifeste Ed25519 configuré par
`UPDATE_MANIFEST_URL` et `UPDATE_PUBLIC_KEY`. Pour une installation gérée,
démarrer le serveur avec `digital-kiosk server start`, utiliser SQLite et
configurer l'artefact serveur `.tar.gz` correspondant à la plateforme. Une
personne autorisée doit vérifier le manifeste, puis confirmer l'installation
depuis l'Admin. Le worker télécharge et vérifie l'archive avant remplacement;
le superviseur redémarre ensuite le serveur. Le retour arrière restaurera les
fichiers applicatifs, mais ne revient pas sur les migrations de base de données.
Les autres moteurs SQL, déploiements Web non supervisés par la CLI et
plateformes/formats sans artefact compatible restent à mettre à jour
manuellement. Les scripts historiques `update:monitor*` ne pilotent pas l'API
V2.

## Données et sécurité

Ne pas effacer la base ou le stockage média pendant que le serveur écrit.
Anonymiser les journaux avant partage et ne jamais publier tokens, clés API ou
secrets SMTP. Voir le [guide de déploiement et exploitation](./deployment.md)
et le [dépannage](./troubleshooting).
