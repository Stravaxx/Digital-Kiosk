# Stockage

## Suivre l’espace

Consulter la capacité et l’espace utilisé présentés par le serveur, ainsi que les catégories disponibles (médias, cache ou journaux selon l’instance). Les informations reflètent l’hôte qui exécute l’API et peuvent différer du disque de l’ordinateur ouvrant le panel.

## Libérer de l’espace

Supprimer uniquement les fichiers dont l’équipe confirme qu’ils ne sont plus nécessaires, puis utiliser les commandes de nettoyage de cache disponibles. Ne pas effacer manuellement `database/` ni `storage/` pendant que le serveur tourne ; sauvegarder les données avant une maintenance.

Un import refusé ou un avertissement de capacité doit être traité en vérifiant les fichiers lourds, les limites configurées dans Paramètres et l’espace libre réel de l’hôte.

Dans **Paramètres > Stockage**, saisir la taille maximale de fichier et le
quota avec une unité lisible, par exemple `500 Mo`, `2 Go` ou `1 To`. La taille
maximale de fichier doit rester inférieure ou égale au quota. Le serveur refuse
un quota supérieur à l’espace actuellement allouable sur le disque ; cette
limite tient compte de l’espace libre et des médias déjà stockés par l’instance.
