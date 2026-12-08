# Calendrier

## Consulter et gérer les événements

La vue **Liste** conserve les listes d’événements passés et à venir. Les vues **Jour**, **Semaine** et **Mois** affichent la période choisie; utiliser les flèches pour naviguer et **Aujourd’hui** pour revenir à la date courante. Les événements correspondent au fuseau local du navigateur.

La recherche et les filtres disponibles s’appliquent aux vues de période. Sélectionner un événement pour l’ouvrir et le modifier. Les salles doivent exister avant de leur affecter un événement. Dans la vue **Mois**, un événement qui couvre plusieurs jours occupe toutes les colonnes de dates concernées, y compris lorsqu’il traverse une semaine. Les vues **Jour** et **Semaine** affichent les heures et durées détaillées.

## Consulter les durées d’occupation

Ouvrir **Occupation des salles** dans la navigation. Choisir une plage de dates, un fuseau IANA et, au besoin, un identifiant ou un état de salle. Les résultats sont paginés et exportables en CSV.

La durée est calculée à partir des événements non annulés associés à chaque salle. Les chevauchements sont fusionnés et les événements découpés aux jours du fuseau choisi; le temps écoulé réel est utilisé lors des changements d’heure. Cette mesure représente une occupation planifiée et ne prouve pas la présence physique. Les salles supprimées restent identifiables à partir de leur snapshot historique.

## Vérifier l’affichage

1. Vérifier la salle, les heures de début/fin et le jour concerné.
2. Confirmer le fuseau configuré dans Paramètres et celui sélectionné pour le rapport.
3. Vérifier que l’écran utilise un layout capable d’afficher les informations de calendrier.
4. Contrôler le rendu depuis le Player après synchronisation.

Si aucun événement n’apparaît, vérifier la période affichée, les filtres et la salle. Si les heures sont décalées, comparer le fuseau du système, les paramètres de l’instance et l’heure de l’appareil.

> Les séries quotidiennes, hebdomadaires, mensuelles et annuelles sont développées dans les plages affichées du calendrier. Les rapports de salles développent également les occurrences lorsqu’une période est fournie ; ces métriques représentent la durée planifiée, pas une mesure de présence réelle.
