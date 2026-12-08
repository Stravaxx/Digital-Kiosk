# Playlists

## Créer une séquence

1. Créer une playlist avec un nom identifiable.
2. Ajouter les médias disponibles et les déplacer par glisser-déposer ou avec les commandes de déplacement accessibles.
3. Régler les options exposées par chaque élément, notamment la durée lorsqu’elle s’applique. La durée réelle est lue pour les vidéos locales; les images et sources externes commencent à 30 secondes et peuvent être ajustées.
4. Choisir éventuellement des écrans et/ou des groupes. Les cibles choisies sont réunies; sans cible, la playlist reste disponible sur tous les écrans dont le layout la référence.
5. Enregistrer comme brouillon, puis publier pour figer la version envoyée aux Players. Les modifications suivantes ne changent pas la version diffusée avant une nouvelle publication. Retirer une playlist publiée la retire du Player.
6. Sélectionner la playlist publiée dans la zone média d’un layout et tester celui-ci sur le Player avant le déploiement au parc.

Le Player V2 lit les médias locaux image, vidéo, audio et PDF d’une playlist dans l’ordre configuré, avec les éléments audio dotés de commandes de lecture et les documents PDF affichés par le lecteur intégré du navigateur. Chaque élément reste affiché pendant sa durée ; une durée absente ou invalide utilise 30 secondes. À la fin, la séquence recommence. Un média local absent (404), inaccessible ou de type non pris en charge est ignoré ; une erreur d’authentification ou du serveur n’est pas masquée. Si aucun média n’est accessible, la zone affiche un message d’erreur. Les diagnostics de lecture sont conservés localement jusqu’à leur acceptation par le serveur. Les médias locaux autorisés sont mis en cache pour la lecture hors ligne selon la politique de rétention du Player ; les sources externes ne sont pas mises en cache. Le démarrage audio automatique peut être soumis à la politique autoplay du navigateur/kiosque.

Les sources externes admises sont limitées à :

- **YouTube** : liens `youtu.be`, `youtube.com`, `www.youtube.com`, `m.youtube.com` et `www.youtube-nocookie.com` correspondant à une vidéo valide. Le Player utilise l’embed `youtube-nocookie.com`.
- **Vimeo** : liens de vidéo `vimeo.com/<id>` ou `player.vimeo.com/video/<id>`. Le Player utilise l’embed `player.vimeo.com`.
- **Images directes** : HTTPS depuis `images.unsplash.com` ou `images.pexels.com`.
- **Vidéos directes** : HTTPS depuis `videos.pexels.com`.

Les URL directes doivent utiliser HTTPS et le port standard ; les autres origines, les URL HTTP et les URL avec identifiants intégrés ne sont pas acceptées. Les embeds dépendent des autorisations de lecture et des règles du fournisseur. Pour un embed bloqué ou une ressource directe indisponible, un lien permet d’ouvrir la source ; les erreurs des médias directs sont signalées au Player. Le navigateur ne permet pas toujours de détecter qu’un iframe a été bloqué, le lien d’ouverture reste donc disponible. Les contenus Markdown et les iframes arbitraires ne sont pas pris en charge dans une playlist.

Les anciennes playlists qui n’ont pas encore de snapshot de publication restent compatibles. Lors de leur première modification, leur contenu courant devient le snapshot publié; les nouvelles playlists créées dans l’Admin commencent en brouillon.

## Bonnes pratiques

- Commencer par une séquence courte et vérifier le résultat sur l’écran cible.
- Garder des durées lisibles et des fichiers adaptés à la bande passante.
- En cas d’écran vide, vérifier que les éléments sont valides, accessibles et affectés à la bonne zone.
