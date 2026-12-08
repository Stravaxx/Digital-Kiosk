# Médias

## Importer et gérer un fichier

1. Ouvrir **Médias**, puis cliquer sur **Importer**.
2. Choisir jusqu’à 20 fichiers acceptés. Avant l’envoi, le panel vérifie le
   quota disponible et la limite de taille par fichier.
3. Suivre chaque transfert dans le panneau en bas à droite : nom, taille,
   progression et estimation du temps restant sont affichés. Jusqu’à trois
   fichiers sont transférés en parallèle; les autres attendent dans la file.
   Chaque fichier peut être annulé séparément.
4. Vérifier le nom, le type, la taille et l’aperçu lorsqu’il est disponible.
   Les PDF sont affichés dans le lecteur natif du navigateur. L’inspecteur vidéo
   lit le fichier envoyé depuis son endpoint média avec le décodeur natif du
   navigateur. Ses commandes accessibles permettent lecture, pause, recherche,
   volume et plein écran si le navigateur le prend en charge. La durée, la
   progression et les dimensions affichées proviennent des métadonnées
   réellement décodées par le navigateur ; elles ne sont pas enregistrées côté
   serveur.
5. Ajouter le média à une playlist avant de le diffuser.

Les médias locaux sont stockés par le serveur dans son espace de données. Les
noms de fichiers explicites, images optimisées et vidéos raisonnablement
compressées facilitent la maintenance. La vérification préalable est une
estimation côté client ; le serveur contrôle à nouveau le quota, le type réel
du fichier et la taille pendant l’envoi.

## Suppression et dépannage

Avant de supprimer un média, le retirer des playlists qui l’utilisent. Un upload refusé peut indiquer une limite de taille, un type non accepté ou un stockage plein. Si un fichier n’est plus lisible, vérifier qu’il existe encore côté serveur et que le player peut y accéder.
