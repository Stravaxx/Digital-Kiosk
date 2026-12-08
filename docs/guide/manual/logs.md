# Journaux

## Rechercher un événement

Filtrer les journaux par niveau (`debug`, `info`, `warn`, `error`), source,
période et texte. Commencer par une fenêtre temporelle courte et l’élargir
seulement si nécessaire. La liste est paginée ; les filtres restent appliqués
pendant la navigation entre les pages.

Chaque ligne affiche le niveau, la source, le message et l’heure. Déplier
**Afficher les détails de diagnostic** pour consulter l’identifiant du journal,
l’identifiant de requête lorsqu’il existe et le contexte structuré. Les
secrets et tokens connus sont expurgés par le serveur avant d’être renvoyés.

## Diagnostic

1. Noter l’heure, l’écran et l’action qui a échoué.
2. Rechercher les événements correspondants dans Journaux avec le niveau et la
   source appropriés.
3. Ouvrir les détails et corréler l’identifiant de requête avec l’état courant
   dans Écrans/Ops et l’historique d’alertes.
4. Ne pas partager publiquement les journaux avant d’avoir vérifié qu’aucune
   information personnelle ou donnée opérationnelle sensible n’est exposée.

Si la recherche ne retourne rien, réduire les filtres et vérifier la période.
Une absence d’événement ne prouve pas qu’aucune panne n’a eu lieu : la collecte
dépend du service et de la rétention configurée.
