# Lecteur (Player)

## Ouvrir le lecteur

Le runtime web est servi sur `/player`. Pour un essai local, ouvrir `http://127.0.0.1:4173/player?instance=1`. Le shell Electron player lance ce runtime dans une fenêtre dédiée plein écran.

## Jumeler un nouvel appareil

1. Au premier démarrage, le lecteur crée ou restaure son identité locale et rejoint le parcours de jumelage du serveur.
2. Il affiche un PIN de jumelage et attend l’autorisation.
3. Dans **Écrans**, un administrateur associe ce PIN à un écran.
4. Une fois autorisé, le lecteur récupère son contexte, son layout et ses médias.

Le parcours détaillé et les erreurs de PIN sont décrits dans [Player & Pairing](../player-pairing).

## Fonctionnement et dépannage

Le lecteur envoie des heartbeats et des informations de télémétrie. Il conserve un instantané valide du contexte et du layout ainsi que les médias locaux déjà téléchargés, afin de continuer l’affichage lors d’une perte temporaire de réseau. Un média serveur jamais téléchargé, une URL externe ou un contenu intégré peut nécessiter une connexion.

L’adresse du serveur n’est pas saisie dans le lecteur. L’association s’effectue via le parcours prévu par le serveur, notamment le QR code ou le PIN. Si l’écran reste en attente, vérifier que le serveur et le lecteur sont sur le réseau attendu et que le PIN est valide. Si l’identité est perdue, vérifier le stockage local ; sous Electron, l’identité peut également être persistée par le shell.
