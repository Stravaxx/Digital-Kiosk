# Écrans

## Rôle

Cette page associe les lecteurs physiques à leurs identités Digital Kiosk et affiche leur statut connu. Elle permet aussi les commandes prises en charge par le player.

## Jumeler un lecteur

1. Ouvrir `/player` sur l’appareil et attendre l’affichage du PIN.
2. Dans **Écrans**, ouvrir l’action d’association et saisir/scanner le PIN.
3. Renseigner un nom reconnaissable et confirmer l’association.
4. Attendre un heartbeat et vérifier que l’appareil est connecté.

Un PIN expiré doit être renouvelé depuis le lecteur. Si l’appareil reste en attente, vérifier l’URL serveur, le réseau, la date/heure et l’état du token.

## Commandes et sécurité

Les commandes exposées incluent l’actualisation, le rechargement, le redémarrage et le changement de layout selon l’état du player. Les actions en lot ont un impact sur plusieurs appareils : les lancer hors période critique et confirmer ensuite les heartbeats. Révoquer/renouveler un token après une suspicion de compromission.

`online`, `offline` et `pending` reflètent le dernier état connu ; un délai de heartbeat peut entraîner un décalage temporaire.

## Paramètres d’affichage par écran

Depuis **Écrans**, ouvrez le détail d’un écran puis **Paramètres d’affichage**.
Le thème sombre conserve le rendu historique du Player; les thèmes clair et
institutionnel sont aussi disponibles. Le mode malvoyant applique un rendu
noir et blanc à contraste renforcé et réduit les animations non essentielles.

Ces choix sont enregistrés pour l’écran sélectionné et transmis au Player lors
de sa synchronisation. L’aperçu de la page montre le contraste et la hiérarchie
du thème, pas les contenus actuellement publiés. Le contenu diffusé ne change
pas quand on modifie ces réglages.
