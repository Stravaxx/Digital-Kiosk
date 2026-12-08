# Tableau de bord

## Rôle

Le tableau de bord résume l’activité du serveur et l’état du parc pour orienter le diagnostic. Il ne remplace pas les listes détaillées d’Écrans, Ops ou Journaux.

## Parcours conseillé

1. Vérifier les états des écrans et repérer les appareils en attente ou sans heartbeat récent.
2. Examiner les événements du jour (jusqu’à cinq affichés) et les écrans du parc.
3. Ouvrir Ops pour les mesures de supervision, puis Alertes ou Journaux pour investiguer.
4. Après une modification de contenu, vérifier le lecteur concerné dans Écrans.

## Interpréter les écarts

Les alertes et l’activité détaillée sont consultables dans leurs pages dédiées,
pas dans le tableau de bord. Les heartbeats et les requêtes du panel ne sont pas
nécessairement instantanés. Si un compteur paraît en retard, attendre un cycle
de synchronisation et confirmer l’état dans la page source avant d’agir. Une
page vide peut aussi signaler une session expirée ou une API indisponible.
