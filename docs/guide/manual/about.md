# À propos

La route `/about` présente la version de l’application, le build, les
composants, le dépôt et les statistiques publiques GitHub lorsqu’une connexion
Internet est disponible. Elle affiche aussi les mainteneurs du dépôt et la
dernière release avec son lien. La lecture des métadonnées publiques ne
nécessite pas de secret OAuth GitHub ; une erreur de chargement n’empêche pas
l’utilisation du panel.

La liste des mainteneurs provient de `maintainers.json` à la racine du dépôt.
Pour l’actualiser, renseigner pour chaque entrée un nom, une URL de profil
GitHub HTTPS valide et la version depuis laquelle la personne maintient le
projet (`sinceVersion`, au format SemVer). L’interface affiche ces informations
dans une fenêtre dédiée.

Cette page est accessible après authentification, mais n’est pas présente dans
la navigation latérale. Les notes de version et le tutoriel peuvent être
ouverts depuis cette page ; le tutoriel peut être relancé à tout moment.

Digital Kiosk est un projet indépendant, sans affiliation avec Apple, Google ou
Microsoft, ni avec les fabricants de macOS, iOS/iPadOS, Android ou Windows.
Ces noms de produits et d’entreprises sont des marques de leurs propriétaires
respectifs.
