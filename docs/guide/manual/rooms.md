# Salles

## Rôle

Créer les salles utilisées dans le calendrier et les vues d’affichage des événements.

## Gérer les salles

La page **Salles** présente les salles dans un tableau. Créer une salle ou modifier son nom, son numéro, son emplacement et sa capacité depuis les contrôles de la page. Les numéros doivent rester uniques.

Une salle référencée par un événement ne peut pas être supprimée. L’interface affiche une erreur et l’API refuse également la suppression. Retirer ou réaffecter d’abord les événements concernés.

Le serveur ne configure pas de persistance historique dédiée aux salles. Les vues d’usage s’appuient sur les données de calendrier disponibles.

## Si une salle n’apparaît pas

Vérifier qu’elle a bien été enregistrée, que les filtres sont corrects et que l’écran/layout utilise un mode qui affiche les événements de salle. Les données du player ne sont pas forcément actualisées à la seconde.

## Maintenance

Sauvegarder la base avant toute migration ou opération de maintenance.
