# Annonces

Les annonces sont distinctes du Message express, des playlists, des alertes
d’exploitation et du calendrier des salles. Elles sont enregistrées comme
brouillons dans l’instance active et ne sont diffusées qu’après publication.

## Créer et publier

Dans **Annonces** (`/announcements`), créez ou modifiez le titre et le message,
choisissez une priorité, une date de début et une date de fin avec fuseau
horaire, puis sélectionnez des écrans et/ou des groupes de l’instance. L’aperçu
montre le message et son niveau de priorité avant publication.

La date de fin doit être strictement postérieure au début. Une annonce
programmée n’apparaît pas avant son début et cesse d’être affichée à son
expiration. Le Player ne reçoit que les annonces publiées, activées, dans leur
fenêtre de validité et ciblant directement son écran ou le groupe associé à sa
salle. Les annonces prioritaires sont présentées dans une région dédiée sans
remplacer le layout ni le calendrier.

La publication crée un instantané diffusé : les modifications ultérieures
restent en brouillon jusqu’à une nouvelle publication. Dépubliez une annonce
pour la retirer immédiatement. La suppression demande confirmation et est
définitive.

## API

Les routes `/api/announcements` requièrent une session d’administration et la
permission `assets:read` pour la lecture, ou `assets:write` pour les
modifications. Les écrans et groupes ciblés sont validés dans l’instance active.

Voir la [référence API](/reference/api#annonces-api-v2) pour les routes et le schéma.
