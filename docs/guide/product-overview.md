# Digital Kiosk — description du produit et brief d’interface

## Objet de ce document

Ce document décrit **l’application Digital Kiosk**, ses usages, ses interfaces et la direction à donner à une refonte complète dans Figma. Il présente aussi la cible d’architecture souhaitée : un panneau d’administration indépendant, une API centrale et un Player séparé, disponible sur autant de plateformes que les contraintes techniques le permettent.

Il distingue volontairement :

- **l’existant** : les fonctions présentes dans le produit à ce jour ;
- **la cible** : l’architecture et l’expérience multiplateforme souhaitées, qui restent à concevoir et à réaliser.

Ce n’est ni un inventaire de fichiers techniques ni une liste de tâches de développement.

## Brief Figma — refondre intégralement le panneau d’administration

> **Objectif à donner à Figma :** concevoir une nouvelle interface complète pour le panneau d’administration Digital Kiosk. Ne pas se limiter à moderniser le tableau de bord : refaire le système visuel, la navigation, les composants et toutes les pages d’administration listées ci-dessous. Inclure impérativement la page de connexion et le parcours de première initialisation. Le résultat doit être cohérent, responsive, accessible et suffisamment spécifié pour être implémenté ensuite. Le Player reste une application séparée : ne pas lui appliquer le shell ni les écrans d’administration.

### Ce que Figma doit produire

1. **Une bibliothèque UI réutilisable** : couleurs et thèmes, typographie, espacements, grilles, icônes, boutons, champs, menus, onglets, tableaux/listes, cartes, badges d’état, dialogues, notifications, filtres, pagination, chargements, erreurs et états vides. Fournir des variantes et états interactifs (repos, survol, focus clavier, sélectionné, désactivé, chargement, succès et erreur).
2. **Le shell complet du panel** : navigation globale avec sections métier, identité de l’instance, titre/contexte de page, statut de connexion au serveur, recherche lorsqu’appropriée, compte/langue et déconnexion. Définir son comportement desktop, tablette et téléphone.
3. **Toutes les pages d’administration** : connexion/initialisation, tableau de bord, écrans et pairing, salles, médias, playlists, calendrier, Message express, layouts (actuellement en travaux), modèles, rapport d’utilisation des salles, Ops, alertes, journaux, stockage, paramètres, À propos et suivi des releases.
4. **Les états et parcours** de chaque page, et pas seulement les écrans remplis avec des données : vide, chargement, erreur réseau/API, accès refusé, session expirée, données périmées, action en cours, succès, validation incorrecte et confirmation d’action destructive lorsque cela s’applique.
5. **Des prototypes cliquables** des parcours prioritaires décrits plus bas, avec transitions, menus, dialogues et retours d’action.
6. **Des annotations de remise** : règles responsive, interactions, permissions requises, textes d’état, comportement lorsque les données manquent et composants à utiliser.

### Page de connexion et première initialisation — obligatoire

Créer une page dédiée hors du shell authentifié, qui fonctionne aussi bien en navigateur qu’en fenêtre desktop :

- état **connexion** à une instance déjà initialisée : adresse/identité du service si nécessaire au contexte, identifiant et mot de passe locaux, action de connexion, visibilité du mot de passe et messages d’erreur ;
- état **première initialisation** lorsque l’instance n’a pas encore d’administrateur : création du premier compte administrateur, exigences de mot de passe visibles et confirmation de réussite ;
- états **serveur inaccessible**, **identifiants invalides**, **validation de formulaire** et **session expirée** avec une explication compréhensible et une action possible ;
- ne présenter que les méthodes de connexion réellement disponibles ; OIDC est configurable dans Accès et sécurité, sans inscription publique ;
- ne jamais afficher ni demander au lecteur/public les identifiants d’administration ;
- prévoir desktop, tablette et téléphone, avec une zone de formulaire claire, lisible, utilisable au clavier et sans dépendre d’une illustration décorative.

La maquette doit distinguer la première initialisation de l’instance de la connexion habituelle. Les deux parcours sont des états d’une même porte d’entrée, mais ne doivent pas être affichés simultanément si le serveur n’en propose qu’un.

### Pages d’administration à refaire

Utiliser cette liste comme checklist obligatoire ; les détails fonctionnels et états sont décrits dans la section **Inventaire complet des surfaces à refondre** plus loin dans le document.

- **Vue d’ensemble** : santé du parc, éléments demandant une action, activité et événements proches.
- **Écrans** : liste et détail, état, association PIN/QR, commandes et confirmations.
- **Salles** : tableau/liste, création, édition et suppression protégée lorsqu’un événement est lié.
- **Médias** : bibliothèque, import/progression, aperçu, recherche et erreurs de type/taille/stockage.
- **Playlists** : liste, composition ordonnée, durée et aperçu selon les options existantes.
- **Calendrier** : liste, jour, semaine et mois ; événements, recherche et filtres de salles.
- **Layouts** : ouvrir l’éditeur visuel existant, ses modèles intégrés, ses modes libre/flux, son aperçu, son brouillon et sa publication. Le catalogue et l’expérience mobile restent à compléter. **Message express** publie séparément du texte, un média ou une playlist.
- **Modèles** : bibliothèque et aperçu des modèles réutilisables.
- **Rapport de salles** : période, fuseau, filtres, mesures et export disponible.
- **Ops** : indicateurs de supervision et périodes disponibles.
- **Alertes** : liste/détail, sévérité, prise en charge, silence et résolution.
- **Journaux** : recherche, filtres et détail d’un événement.
- **Stockage** : consommation, limites et avertissements.
- **Paramètres** : catégories Général, Diffusion/Player, Stockage, Accès et sécurité, Alertes, Rapports/SMTP et Mises à jour ; ne pas afficher de mode Maintenance.
- **À propos et mise à jour** : version/build, notes et liens des releases GitHub ; le Gestionnaire Electron propose les mises à jour confirmées sur Windows installé et Linux AppImage, tandis que le Web, macOS et les autres formats restent manuels.
- **Écrans système** : accès refusé, page inconnue, session expirée et API indisponible.

Ne pas inventer d’écran ou de fonction opérationnelle pour combler un espace. OIDC et les rôles personnalisés sont configurables dans Accès et sécurité. Distinguer les options SMTP des rapports réellement envoyés et ne présenter les mises à jour intégrées que pour les paquets Electron compatibles. Le widget météo réel s’appuie sur Open-Meteo et doit signaler le transfert de ville/coordonnées au fournisseur externe.

### Comment réaliser le fichier Figma

1. **Créer une page `00 — Brief & flux`** avec les rôles, la séparation Panneau/API/Player, l’architecture de navigation et les parcours prioritaires.
2. **Créer `01 — Foundations`** et définir les styles/tokens partagés avant les pages. Choisir une direction visuelle nouvelle, professionnelle et lisible ; l’identité sombre bleu nuit/cyan actuelle est une référence, pas une obligation pour le nouveau panneau.
3. **Créer `02 — Components`** avec les composants réutilisables et leurs variantes. Utiliser Auto Layout, contraintes, grilles et redimensionnement ; ne pas figer les éléments dans des coordonnées desktop seulement.
4. **Créer `03 — Admin / Desktop`** pour toutes les pages listées, en commençant par le shell et les flux prioritaires.
5. **Créer `04 — Admin / Tablet` et `05 — Admin / Mobile`**. Recomposer réellement l’information : tiroir/rail de navigation, filtres repliables, tables transformées en listes/cartes et formulaires mono-colonne. Ne pas simplement réduire la frame desktop.
6. **Créer `06 — States & overlays`** avec les états d’erreur, chargement, vide, dialogues, menus contextuels et confirmations.
7. **Créer `07 — Prototypes`** et relier les parcours afin qu’un utilisateur puisse réaliser chaque tâche sans interaction manquante.
8. **Créer `08 — Handoff`** : règles de comportement, breakpoints proposés, composants, focus/clavier, responsive, libellés et limites produit. Les breakpoints sont à valider avec l’implémentation ; Figma ne les transforme pas en valeurs contractuelles par défaut.

Employer des composants liés plutôt que des copies indépendantes, nommer les frames et calques par leur fonction, utiliser des exemples de données plausibles sans divulguer de données réelles, et garder les composants métier distincts des composants génériques.

### Tailles et règles responsive à présenter

Créer au minimum ces frames de référence pour l’administration :

| Cible | Frames de départ | Règles à démontrer |
| --- | --- | --- |
| Desktop large | 1440 × 900 et 1920 × 1080 | Navigation complète, actions visibles, listes denses lisibles ; afficher l’état en travaux pour Layouts et le parcours Message express. |
| Laptop | 1280 × 800 | Contenu prioritaire conservé, navigation repliable, pas de débordement horizontal de page. |
| Tablette | 834 × 1112 portrait et 1024 × 768 paysage | Tiroir/rail, zones tactiles confortables, détails affichés dans un panneau ou écran séparé. |
| Mobile | 390 × 844 et 360 × 800 | Une colonne, navigation mobile, actions prioritaires accessibles, filtres repliables, aucune page dépendante d’un tableau très large. |

Utiliser des cibles tactiles d’environ 44 × 44 px ou plus lorsque l’espace le permet, une typographie lisible et un ordre de focus prévisible. Pour les pages complexes comme le calendrier et Message express, expliciter les adaptations au lieu de supposer qu’elles se compressent naturellement. Le Canvas CMS reste une cible future. Référencer les tailles du Player séparément : elles ne sont pas des breakpoints du panneau.

### Ordre conseillé des maquettes et prototypes

1. Connexion → première initialisation/connexion valide → shell authentifié.
2. Shell → tableau de bord → écran hors ligne → diagnostic depuis Ops/Journaux.
3. Médias → playlist → publication Message express → vérification du Player ; l’édition de layout est différée.
4. Calendrier → création/modification d’un événement → salle concernée.
5. Écrans → pairing par PIN/QR → association réussie ou code expiré.
6. Paramètres → groupe/permissions existants → navigation adaptée au compte autorisé.
7. Erreur réseau/API → état récupérable et reprise sans perdre les saisies non enregistrées.

**Critère de complétude Figma :** un administrateur peut se connecter ou initialiser une instance, naviguer vers chaque domaine, réaliser les tâches centrales et comprendre les états d’échec sur desktop, tablette et téléphone ; l’éditeur CMS a ses propres règles d’interaction ; aucune maquette d’administration ne se confond avec l’écran diffusé par le Player.

## 1. Qu’est-ce que Digital Kiosk ?

Digital Kiosk est un système d’affichage dynamique. Une organisation l’utilise pour préparer des contenus, les organiser en présentations, décider où et quand ils sont diffusés, puis suivre les appareils qui les affichent.

Le produit répond à quatre besoins complémentaires :

1. **Créer** des compositions d’écran à partir de widgets et de médias.
2. **Programmer** les contenus et les événements en fonction des salles, des écrans et du temps.
3. **Diffuser** ces compositions sur des écrans physiques avec un Player autonome.
4. **Exploiter** le parc à distance : association des appareils, état, alertes, journaux et maintenance.

Il est particulièrement utile lorsque plusieurs écrans doivent être pilotés depuis un point central, avec des contenus différents selon le lieu ou la période, sans configurer chaque écran manuellement.

## 2. À qui s’adresse le produit ?

- **Administrateur** : configure l’instance, les accès, les écrans, les salles et les paramètres de fonctionnement.
- **Opérateur de contenu** : prépare les médias, playlists, modèles et layouts, puis organise leur diffusion.
- **Opérateur du parc** : associe les Players, contrôle leur disponibilité et intervient en cas d’incident.
- **Lecteur / public** : voit uniquement le contenu plein écran publié sur l’appareil ; il n’utilise pas le panneau d’administration.

Le même compte peut couvrir plusieurs responsabilités selon les permissions qui lui sont attribuées.

## 3. Ce que l’application permet actuellement

### Gérer les appareils et le parc d’écrans

- Consulter la liste des écrans et leur état connu : connecté, hors ligne ou en attente d’association.
- Associer un Player à un écran à l’aide du parcours de pairing par code ou QR lorsqu’il est pris en charge.
- Identifier les écrans, leur attribuer une configuration et suivre les heartbeats remontés au serveur.
- Envoyer certaines commandes à distance, par exemple actualiser/recharger ou changer le layout, selon les capacités du Player.
- Consulter des informations de supervision, alertes et journaux pour diagnostiquer des problèmes.

### Préparer les contenus

- Importer et gérer des fichiers médias.
- Créer des playlists à partir des contenus disponibles et les utiliser dans la diffusion.
- Utiliser Message express pour publier temporairement un texte, un média ou une playlist ; les layouts restent indisponibles dans le panel.
- Réutiliser des modèles de layout.
- Configurer les widgets disponibles : horloge, texte Markdown, météo réelle Open-Meteo (ville ou géolocalisation autorisée), calendrier filtré par salle/groupe de salles et média.
- Placer, déplacer et redimensionner les widgets sur une grille ; modifier, renommer ou supprimer un widget depuis son menu contextuel.
- Prévisualiser les compositions et enregistrer leurs paramètres avec le layout.

### Programmer et organiser par lieu

- Gérer des salles et les rattacher aux usages concernés.
- Créer et consulter les événements associés aux salles.
- Parcourir le calendrier sous forme de liste, jour, semaine ou mois. La liste est le mode initial ; la vue mensuelle tient compte de la durée représentée de l’événement.
- Consulter les rapports d’utilisation des salles calculés à partir des événements et utiliser les options d’export disponibles.

### Administrer et exploiter l’instance

- Utiliser un tableau de bord avec synthèse du parc, activité récente et raccourcis.
- Suivre les indicateurs d’exploitation, les alertes, les journaux et le stockage.
- Configurer le nom facultatif de l’instance, le fuseau horaire, la diffusion, les limites de stockage, les accès, les alertes et les releases GitHub.
- Gérer des comptes locaux, des rôles personnalisés, des groupes et une fédération OIDC ; conserver un compte local de secours.
- Créer des groupes et ajuster des permissions par ressource dans le modèle actuel.
- Consulter et appliquer les mises à jour disponibles à partir de l’interface prévue à cet effet.

### Continuer à diffuser en cas de coupure

Le Player peut réutiliser un instantané local valide lorsque le serveur ou le réseau est temporairement inaccessible. Cette capacité dépend des contenus déjà mis en cache : elle ne rend pas disponibles hors ligne des médias distants qui n’ont jamais été téléchargés.

## 4. Les interfaces du produit

### 4.1 Panneau d’administration

Le panneau est l’outil de préparation et de pilotage, destiné principalement aux écrans d’ordinateur, avec une adaptation tablette et mobile pour la consultation et les actions essentielles.

Son organisation fonctionnelle :

| Zone du panneau | Responsabilité |
| --- | --- |
| **Vue d’ensemble** | Voir rapidement la santé du parc, les écrans qui demandent une action, les événements proches et l’activité récente. |
| **Parc** | Rechercher les écrans, vérifier leurs détails et leur état, les associer et déclencher les commandes disponibles. |
| **Contenus** | Parcourir les médias et gérer les playlists qui alimentent la diffusion. |
| **Programmation** | Gérer les événements, consulter le calendrier et les associer aux salles. |
| **Création** | Construire les layouts et modèles de diffusion dans un éditeur visuel. |
| **Exploitation** | Consulter Ops, alertes, journaux, stockage et rapports disponibles. |
| **Administration** | Configurer les paramètres et, pour les administrateurs autorisés, les comptes et groupes. |

La navigation actuelle est latérale et les pages s’affichent dans une zone de travail centrale. Une barre supérieure apporte le contexte de la page, certains contrôles communs et l’état du serveur. Une refonte complète peut revoir cette organisation, mais doit préserver la distinction entre préparation de contenu, opérations de parc et administration.

### 4.2 Layouts / Canvas CMS

La création et l’édition des layouts sont actuellement en travaux. La page
`/layouts` et toutes ses routes directes doivent afficher un avis
d’indisponibilité, sans présenter de contrôles fonctionnels. Tant que l’éditeur
n’est pas livré, **Message express** est le parcours opérationnel de
remplacement : publier du texte avec un média ou une playlist de l’instance.

Lorsque l’éditeur sera réactivé, il devra être un outil de composition et non
une page de diffusion. L’utilisateur devra pouvoir :

- choisir une résolution ou un format cible ;
- sélectionner un widget dans une bibliothèque ;
- déposer le widget sur un canevas qui représente l’écran ;
- déplacer, redimensionner et aligner les éléments ;
- ouvrir les paramètres propres au widget ;
- renommer ou supprimer une zone ;
- voir les contraintes de taille et la grille d’alignement ;
- prévisualiser le résultat et l’enregistrer.

Les paramètres dépendent du widget. Par exemple, un widget calendrier a des filtres de salles/groupes, un widget texte un contenu Markdown et un widget média une source de contenu. Le Player restitue ensuite les widgets à partir du layout enregistré.

Pour une refonte Figma, prévoir cette page comme un espace de travail dédié : canevas dominant, bibliothèque d’éléments, panneau de propriétés et barre d’actions/sauvegarde. Ces éléments peuvent être placés autrement si une nouvelle proposition améliore le flux de travail.

### 4.3 Player d’affichage

Le Player est une application d’exécution plein écran. Il affiche le contenu destiné au public, sans navigation d’administration. Au premier démarrage, il s’identifie, contacte le serveur, attend ou effectue son association, puis récupère sa configuration et ses médias. En fonctionnement normal, il restitue les contenus et envoie son état au serveur.

**Son apparence historique est une contrainte produit** : cartes à coins arrondis, marges confortables, contenu hiérarchisé et rendu lisible à distance. Une nouvelle identité du panneau ne doit pas transformer automatiquement le Player en interface d’administration, ni lui appliquer la navigation, les formulaires ou les cartes de supervision du panneau.

### 4.4 Application de gestion mobile souhaitée

L’application mobile a vocation à aider sur le terrain : scanner un QR de pairing, retrouver un écran, consulter son état et réaliser les opérations adaptées à un téléphone. Elle ne doit pas être considérée comme un Player : gérer les appareils et diffuser sur l’écran sont deux rôles d’application différents.

Dans l’état documenté du dépôt, le client Flutter est un prototype partiel. La liste d’écrans et les médias ne sont pas encore complètement reliés à l’API ; il ne faut donc pas le présenter comme offrant la parité complète du panneau Web.

## 5. Direction visuelle actuelle et objectifs pour Figma

### Style actuel à connaître

Le panneau existant utilise principalement :

- une interface sombre ;
- des fonds bleu nuit et des cartes de surface plus claires ;
- des bordures discrètes et des accents bleus/cyan ;
- des icônes linéaires ;
- une navigation latérale persistante ;
- des tableaux, panneaux de réglages et dialogues ;
- des couleurs d’état pour distinguer disponibilité, attention et erreur.

Le Player possède une identité distincte, plus orientée présentation visuelle que console administrative, avec des cartes arrondies et un contenu pensé pour être lu sur un écran distant.

### Intention de redesign

La nouvelle interface doit évoquer un **poste de contrôle de diffusion fiable**, plutôt qu’un tableau de bord générique. Elle doit rester accueillante pour les créateurs de contenu et rapide pour les opérateurs.

- Établir une hiérarchie nette entre le nom de page, les actions principales, les filtres et les données.
- Mettre en avant les éléments qui demandent une intervention : Players hors ligne, association en attente, erreurs de diffusion.
- Garder les tables et listes denses suffisamment lisibles, avec des actions prévisibles et des états visibles.
- Quand l’éditeur sera réactivé, lui donner une identité d’outil créatif : zone de composition, bibliothèque de widgets, réglages contextuels et aperçu. Aujourd’hui, cette page doit seulement exposer l’état en travaux et Message express.
- Éviter les effets décoratifs qui réduisent le contraste, la densité utile ou la lisibilité à long terme.
- Ne pas utiliser uniquement la couleur pour communiquer un état : associer texte et/ou icône.
- Concevoir les états vide, chargement, erreur, accès refusé, hors ligne et sauvegarde en cours dès les maquettes initiales.

La palette, le thème clair/sombre, la typographie et la navigation peuvent être repensés librement dans Figma. Le style historique du Player reste une décision séparée et explicite.

### Livrables Figma recommandés

Créer des composants et des frames pour :

1. **Système visuel** : couleurs, typographie, grille, espacements, rayons, ombres, icônes, contrôles et états.
2. **Panneau desktop** : vue d’ensemble, liste/détail d’un écran, médias/playlists, calendrier, éditeur CMS, paramètres de sécurité.
3. **Panneau tablette et téléphone** : navigation responsive, consultation des écrans et actions terrain essentielles.
4. **Player** : état d’association, code/QR, erreur de connexion, état hors ligne et composition diffusée ; conserver son caractère d’écran plein format.
5. **Canevas par format** : paysage 16:9, portrait 9:16 et, si nécessaire, 4:3 ; prévoir une prévisualisation à distance de lecture.
6. **Gestionnaire terrain** : connexion à une instance, scan QR, détail d’écran et résultat d’une action.

## 6. Architecture cible : panneau, API et Player découplés

### Principe souhaité

Le serveur ne doit pas être confondu avec l’interface d’administration ni avec le Player. La cible comprend trois composants qui peuvent être déployés indépendamment :

1. **API / service central** : authentification et autorisations, données, médias, layouts, playlists, événements, pairing, commandes et télémétrie. Elle fournit des contrats documentés consommés par les clients.
2. **Panneau d’administration** : application Web indépendante qui communique avec l’API par HTTP/WebSocket. Son hébergement et ses mises à jour ne doivent pas exiger que le Player soit packagé avec lui.
3. **Player** : application distincte qui ne reçoit que les droits et données nécessaires à la diffusion. Elle communique avec l’API, conserve une identité d’appareil, met en cache les données autorisées et remonte ses heartbeats. Elle n’embarque pas le panneau d’administration.

L’API reste le point de synchronisation entre administrateurs et Players. Le panneau publie la configuration ; le Player la récupère, l’exécute et renvoie son état. Si l’API est séparée du panneau, les URL, les sessions, le CORS, les WebSockets, le téléchargement des médias, les mises à jour de configuration et la révocation d’un Player doivent être définis comme des contrats stables.

### État par rapport à cette cible

Le projet possède déjà un panneau Web, un service Node/Express, un runtime Player Web et des shells Electron. Certaines éditions desktop peuvent encore embarquer ou lancer des composants serveur. La séparation complète et le cycle de vie indépendant de chacun de ces composants sont donc une **cible d’architecture**, pas une capacité à supposer déjà acquise.

## 7. Cible de diffusion multiplateforme et faisabilité

Le Player doit idéalement partager un seul cœur de rendu et un même contrat API. En revanche, la fenêtre plein écran, l’identité persistante, la mise en veille, l’autostart, la lecture vidéo et le mode kiosque exigent des adaptations par système.

| Plateforme | Approche envisageable | Points à valider avant de promettre la parité |
| --- | --- | --- |
| **Windows** | Player Web exécuté en mode kiosque dans Chromium/Edge ou dans une application Electron, qui embarque Chromium. | Démarrage automatique, verrouillage du poste, codecs, mises à jour et récupération après panne. |
| **Linux** | Même runtime Web dans Chromium/Chrome en mode kiosque ou dans Electron/Chromium empaqueté. | Variété des distributions, pilotes GPU, codecs, sessions graphiques, autostart et supervision du processus. |
| **macOS** | Runtime Web dans Chromium/Electron ou navigateur géré, avec une configuration kiosque adaptée au déploiement. | Permissions système, lancement au démarrage, veille, codecs et gestion des postes supervisés. |
| **Android** | WebView basé sur Chromium ou app Android avec rendu Web partagé ; mode kiosque possible sur appareils gérés. | Modèles matériels, codecs, politique de batterie, verrouillage kiosque, orientation, redémarrage et lecture continue. |
| **iPhone / iPad** | Application iOS avec WKWebView ou composants natifs partageant les mêmes contrats API et données. | iOS/iPadOS n’autorise pas Chromium comme moteur embarqué général. Lecture continue, lecture automatique, sortie vidéo, accès aux fichiers, fonctionnement en arrière-plan et mode App Store doivent être vérifiés. Guided Access ou mode appareil supervisé peuvent être nécessaires. |

### Recommandation produit

- Pour **Windows, Linux et macOS**, un runtime Web unique dans une fenêtre Chromium est une option réaliste. Electron est un chemin direct puisque le projet possède déjà des shells, mais son poids, ses mises à jour et sa maintenance doivent être comparés à un navigateur Chromium/Edge géré.
- Pour **Android**, réutiliser autant que possible l’interface et le moteur Web ; compléter par des fonctions natives pour le mode kiosque, le démarrage, l’identité et la gestion des médias.
- Pour **iOS/iPadOS**, partager l’expérience et les contrats de données, mais prévoir un conteneur WKWebView ou des composants natifs. Ne pas promettre que toutes les capacités d’un Player kiosque Android/desktop seront identiques sur iPhone/iPad.
- Concevoir une **matrice de capacités par plateforme** et des tests sur appareils réels avant de garantir la parité : vidéo/audio, codecs, affichage externe, rotation, mise en veille, lancement automatique, fonctionnement prolongé, récupération hors ligne et mises à jour.

Le but réaliste est une expérience cohérente et les mêmes configurations métier partout, avec des adaptations natives documentées lorsque le système d’exploitation l’exige — pas nécessairement un binaire ou un comportement technique identique sur chaque appareil.

## 8. Contraintes fonctionnelles à préserver dans la nouvelle interface

- Le Player est séparé visuellement et fonctionnellement du panneau.
- Un écran possède une identité, un statut, une configuration de diffusion et des informations de connexion.
- Le contenu d’un écran découle d’une composition/layout et des sources de contenus qui lui sont affectées.
- Le calendrier reste lié aux événements et aux salles ; conserver ses vues et la distinction de durée des événements.
- Lorsque le Canvas CMS sera réactivé, les widgets devront avoir des paramètres adaptés à leur type ; le texte pourra prendre en charge Markdown.
- Les contenus locaux disponibles doivent pouvoir continuer à être affichés pendant une interruption temporaire du réseau.
- La sécurité du pairing et les permissions serveur ne doivent pas dépendre uniquement des contrôles visuels du panneau.
- Ne pas maquiller les fonctions indisponibles en boutons opérationnels : l’installation automatique des releases et le rollback sont indisponibles ; la parité complète du client Flutter reste à valider. OIDC et les rôles personnalisés sont configurables dans Paramètres.

## 9. Résumé pour la refonte

Digital Kiosk est à la fois un **outil de création de contenu**, un **planificateur**, un **gestionnaire de parc d’écrans** et un **runtime de diffusion**. La refonte doit donc distinguer trois expériences : le panneau de contrôle, l’éditeur CMS et le Player plein écran.

La direction demandée est un produit où panneau et Player sont des clients indépendants d’une API commune. Le panneau sert à configurer et superviser ; le Player, distribué sur desktop et appareils mobiles/kiosque selon leurs contraintes, ne fait que récupérer sa configuration, diffuser et remonter son état. Les maquettes Figma doivent exprimer cette séparation clairement et montrer les adaptations nécessaires par format et plateforme.

## 10. Inventaire complet des surfaces à refondre

Cette section donne une liste de contrôle concrète pour que la refonte couvre le projet entier et pas uniquement le tableau de bord. Les écrans correspondent aux surfaces du produit ; les variantes « détail », « création » ou « erreur » sont des états de maquette à prévoir lorsqu’ils existent ou sont nécessaires au parcours.

### A. Panel d’administration

Maquetter un shell commun, puis chaque page ci-dessous :

| Surface | Contenu à représenter dans la maquette | Adaptation à prévoir |
| --- | --- | --- |
| **Connexion / initialisation** (`/login`) | Connexion au serveur, formulaire local, première création d’administrateur si l’instance n’est pas initialisée, erreur d’identifiants et serveur inaccessible. | Formulaire utilisable sur téléphone ; messages explicites sans exposer de détails sensibles. |
| **Shell d’administration** | Navigation, identité de l’instance, page courante, statut du serveur, langue, compte et déconnexion. Prévoir permissions limitées, session expirée et menu mobile. | Barre latérale persistante sur grand écran ; tiroir ou navigation repliée sur téléphone. |
| **Tableau de bord** (`/dashboard`) | Synthèse des écrans online/offline/pending, activité récente, prochains événements et raccourcis d’action. Inclure API en chargement ou indisponible. | Cartes réordonnées en une colonne ou en grille réduite ; ne pas laisser les chiffres et alertes secondaires éclipser l’action prioritaire. |
| **Écrans** (`/screens`) | Liste, recherche/filtre, états, identité et détail d’un écran, pairing PIN/QR, confirmation et commandes disponibles. Prévoir aucun écran, lecteur en attente, lecteur hors ligne et action en échec. | Tableau transformé en liste/cartes sur téléphone ; actions dangereuses regroupées et confirmées. |
| **Salles** (`/rooms`) | Liste/tableau, recherche, création/modification, validation de champs et confirmation ou explication d’une suppression bloquée par des événements liés. | Édition utilisable au tactile ; formulaires sur une colonne et actions conservées. |
| **Médias** (`/assets`) | Bibliothèque, import/progression, aperçu, type et taille, recherche, limites/refus d’upload, suppression et média manquant. | Grille de vignettes adaptative ; liste compacte disponible si la largeur manque ; zone d’upload accessible sans glisser-déposer. |
| **Playlists** (`/playlists`) | Liste, édition, ordre des éléments, ajout/retrait, durée et aperçu lorsque disponibles ; médias invalides ou indisponibles. | Sur petit écran, séparer clairement l’édition de liste et la file ordonnée ; commandes de réordonnancement utilisables au tactile et au clavier. |
| **Calendrier** (`/calendar`) | Vues liste, jour, semaine et mois ; navigation de période, recherche, filtres salles, création/modification d’événement, chevauchements et durées. | Préserver une vue liste exploitable sur téléphone ; ne pas réduire la grille mensuelle au point de rendre les événements illisibles. |
| **Layouts** (`/layouts`) | Éditeur visuel actif : sept types de widgets, modèles intégrés, composition libre/flux, aperçu, sauvegarde de brouillon et publication versionnée. | Compléter l’ergonomie tactile, le mode guidé, le catalogue demandé, l’autosauvegarde et la validation exhaustive. |
| **Modèles** (`/templates`) | Liste/choix de modèle, aperçu des zones et action de réutilisation ou d’adaptation. États vide et modèle indisponible. | Cartes en une colonne ou grille adaptative ; aperçu conservé. |
| **Rapport d’utilisation des salles** (`/reports/room-usage`) | Période, fuseau, filtres de salle, tableau/visualisation, pagination et export disponible ; état sans données et erreur. | Résumé visuel d’abord, tableau défilant ou colonnes essentielles sur téléphone. |
| **Ops** (`/ops`, ancien `/fleet`) | Indicateurs et agrégats disponibles, période/filtres et accès au détail opérationnel. Montrer quand les données sont absentes ou incomplètes. | Métriques en grille réductible avec unités et périodes toujours visibles. |
| **Alertes** (`/alerts`) | Liste et détail, sévérité, écran concerné, état nouveau/en cours/silencé/résolu et actions de prise en charge ou silence. | Actions clairement étiquetées ; un silence doit rester distinct d’une résolution. |
| **Journaux** (`/logs`) | Recherche, filtres temporels/niveau/source, lignes de log et détail. Prévoir aucun résultat, chargement et erreur API. | Lignes de log reformatées en blocs lisibles ; ne pas exiger un tableau très large sur téléphone. |
| **Stockage** (`/storage`) | Utilisation globale et par catégorie lorsque disponible, limites, avertissements et capacité restante. | Visualisation compacte accompagnée de valeurs textuelles, sans dépendre de la couleur. |
| **Paramètres** (`/settings`) | Catégories Général, Diffusion/Player, Stockage, Accès et sécurité, Alertes, Rapports/SMTP et Mises à jour ; absence de mode Maintenance. Sécurité inclut comptes, rôles personnalisés, groupes, permissions et OIDC. | Navigation des catégories en onglets/sections sur petit écran ; longs formulaires groupés et titres de section persistants si utile. |
| **À propos** (`/about`) | Version, date/build et informations du projet ; chargement ou échec des informations distantes. | Contenu simple, une colonne. |
| **Suivi de mise à jour** (`/updater`) | Étapes, progression, sauvegarde, résultat, erreur et action suivante ; ne pas laisser croire qu’une mise à jour est terminée si elle a échoué. | Progression lisible sans animation seule ; mise en page utilisable dans une fenêtre Electron. |
| **Accès interdit / route inconnue** | Permission refusée, redirection éventuelle, ressource inexistante et retour vers une page autorisée. | Même traitement dans le navigateur et la fenêtre desktop. |

### B. Player

Le Player est une interface à part entière et doit avoir ses propres maquettes, distinctes du panneau :

1. **Premier lancement / instance inconnue** : URL ou configuration serveur nécessaire, test de connexion et instructions simples.
2. **Enrôlement / pairing en attente** : identifiant d’appareil, QR/code si disponible, échéance du code et indication d’attente.
3. **Association réussie** : transition vers le chargement de la configuration, sans exposer les contrôles d’administration.
4. **Chargement / synchronisation** : récupération du layout et des contenus, progression lorsqu’elle est connue, média en préparation.
5. **Diffusion normale** : contenu à la résolution cible, marges de sécurité, typographie lisible à distance et transitions non intrusives.
6. **Hors ligne** : maintien de la dernière configuration valide, indicateur discret uniquement si le produit l’exige, reprise automatique après reconnexion.
7. **Erreur récupérable** : contenu ou média manquant, serveur inaccessible, configuration invalide ; expliquer l’état sans bloquer inutilement un contenu encore valide.
8. **Écrans de formats** : paysage 16:9, portrait 9:16, 4:3 ou format personnalisé. Vérifier les widgets et le texte aux résolutions réelles.

La preview intégrée au panneau n’est pas le Player lui-même : elle peut afficher des cadres et outils d’édition, tandis que l’appareil final ne montre que le rendu publié.

### C. Gestionnaire mobile / client de terrain

Le client Flutter existant est partiel ; utiliser ce périmètre pour concevoir sa cible sans suggérer que les écrans prototype sont entièrement reliés à l’API :

- connexion/configuration de l’instance ;
- accueil et état synthétique ;
- liste et détail des écrans ;
- scanner QR ou saisir un code de pairing ;
- résultat d’association et erreurs (code expiré, refusé, serveur indisponible) ;
- bibliothèque média et réglages seulement lorsqu’ils seront effectivement intégrés ;
- paramètres locaux de l’application, thème et déconnexion.

Sur téléphone, prioriser les tâches terrain : scanner, identifier un appareil, comprendre son statut et déclencher une action sûre. Sur tablette, exploiter l’espace supplémentaire pour les listes et le détail côte à côte.

### D. Applications desktop et exploitation

Prévoir les variations de shell pour le panneau Electron et le Player desktop, sans confondre leurs fonctions :

- panneau d’administration dans une fenêtre avec barre de titre système ou personnalisée ;
- Player dans une fenêtre plein écran/kiosque, sans chrome d’administration ;
- états de lancement, reconnexion, redémarrage, mise à jour et arrêt ;
- résolutions multi-écrans et changements de fenêtre ;
- contraintes de clavier, focus, zoom système et affichage haute densité.

Les shells Electron sont des conteneurs desktop. La cible reste que le panneau et le Player puissent être empaquetés, mis à jour et lancés indépendamment, en communiquant avec l’API documentée.

## 11. Spécification responsive et système UI pour Figma

### 11.1 Règle générale

Concevoir d’abord une hiérarchie de contenu fluide et non une maquette desktop simplement réduite. Les tableaux, formulaires, filtres, menus, canvas et actions ont des comportements définis à chaque largeur. Les règles ci-dessous sont des **points de départ pour les maquettes** ; elles ne décrivent pas des breakpoints techniques déjà contractualisés.

### 11.2 Tailles de frames recommandées

| Usage | Frames de départ | Vérifications |
| --- | --- | --- |
| **Desktop large** | 1440 × 900 et 1920 × 1080 | Navigation complète, tables larges, dashboard en plusieurs colonnes, canvas et panneau de propriétés visibles. |
| **Laptop** | 1280 × 800 | Vérifier que la navigation ne mange pas la largeur utile et que les actions principales restent visibles. |
| **Tablette** | 834 × 1112 portrait et 1024 × 768 paysage | Navigation compacte, listes lisibles, détails en panneau secondaire ou page dédiée, interactions tactiles. |
| **Mobile** | 390 × 844 et 360 × 800 | Une seule colonne, navigation mobile, actions principales atteignables, champs utilisables, états accessibles sans tableau horizontal obligatoire. |
| **Player** | 1920 × 1080 paysage et 1080 × 1920 portrait, plus une résolution basse représentative | Lisibilité à distance, zones de sécurité, absence de contrôles d’admin, rendu widgets et transitions. |

### 11.3 Comportement par classe de largeur

- **Grand desktop** : barre latérale complète, contenu avec largeur maximale utile plutôt qu’étiré à l’infini ; permettre une densité élevée pour les listes et une disposition multi-panneaux pour l’éditeur CMS.
- **Laptop** : navigation repliable ; réduire les marges et colonnes secondaires avant de réduire la taille du texte ou des cibles.
- **Tablette** : navigation en tiroir ou rail compact ; filtres dans un panneau dédié ; convertir les actions hover en actions explicites accessibles au toucher.
- **Téléphone** : navigation en tiroir/bottom navigation limitée aux tâches fréquentes ; une action primaire par écran ; filtres dans une feuille ou page ; formulaires sur une colonne ; listes sous forme de cartes synthétiques.
- **Player** : aucune navigation responsive de type admin. Recalculer l’agencement du contenu selon le ratio d’écran et conserver les positions et proportions attendues du layout.

Ne pas imposer de breakpoint unique à toutes les pages : l’éditeur CMS, les tables et le Player ont des besoins différents. Dans Figma, noter les règles de reflow, masquage, déplacement et remplacement de chaque région.

### 11.4 Tokens et composants à créer

Le fichier Figma devrait contenir une bibliothèque centralisée avec :

- couleurs de surface, texte, bordure, accent, focus et statuts ; variantes clair/sombre si les deux thèmes sont retenus ;
- familles typographiques et échelles pour titre, section, corps, libellé, données tabulaires et contenu distant du Player ;
- grille, espacements, largeur de contenu, rayons et élévations ;
- boutons primaire/secondaire/tertiaire/destructif, champs, sélecteurs, recherche, cases à cocher, radios, bascules et contrôles de durée ;
- navigation, onglets, breadcrumb, barre d’action, menus et dialogues ;
- tables, lignes de données, cartes, métriques, pagination, filtres et composants de statut ;
- alertes, badges, toasts, confirmation destructive, progression, skeleton, empty state et erreurs ;
- composants spécifiques au calendrier, au Canvas CMS, au pairing, à la preview et à la diffusion ;
- variants interactifs : repos, hover, focus clavier, pressé, sélectionné, désactivé, validation, chargement et erreur.

Les couleurs de statut doivent toujours être accompagnées d’un libellé ou d’une icône. Prévoir le focus clavier, les contrastes, le zoom et les préférences de réduction des animations.

### 11.5 Comportements à annoter dans Figma

Pour chaque composant ou page, noter :

- ce qui est cliquable, déplaçable, réordonnable ou seulement informatif ;
- le résultat d’une action, son retour visuel et la possibilité d’annuler ;
- les confirmations requises pour suppression, révocation, pairing ou mise à jour ;
- le traitement des données longues, absentes, périmées ou en cours de chargement ;
- les erreurs réseau/API, la perte de connexion et la reprise ;
- les permissions nécessaires et l’apparence d’une action non autorisée ;
- la navigation clavier et tactile ;
- les zones qui deviennent tiroir, dialogue, panneau latéral ou page séparée sur petit écran.

### 11.6 Priorité de prototypage

Pour valider le système avant de dessiner toutes les pages en haute fidélité, prototyper ces parcours bout en bout :

1. connexion → tableau de bord → écran hors ligne → diagnostic ;
2. import média → playlist → layout CMS → affectation/diffusion ;
3. création d’un événement → association salle → vue calendrier et Player ;
4. nouveau Player → code/QR de pairing → association → première diffusion ;
5. téléphone terrain → scan de pairing → état du Player ;
6. réglage sécurité → ajout d’un utilisateur/groupe → interface filtrée par permissions ;
7. API indisponible → mode hors ligne du Player → retour du réseau et resynchronisation.

## 12. Cible multiplateforme à montrer dans les maquettes

Figma doit illustrer l’expérience, pas masquer les différences de capacités entre plateformes :

- **Windows, Linux et macOS** : même Player Web exécuté dans un conteneur Chromium/Electron ou navigateur kiosque. Les maquettes montrent les états plein écran et les comportements de reconnexion ; autostart, codecs, veille et gestion kiosque restent à valider sur OS réel.
- **Android** : Player réutilisant autant que possible le rendu Web, avec une enveloppe et des capacités natives pour le mode kiosque, le cycle de vie et le stockage. Maquetter portrait/paysage et les états de permission utiles.
- **iOS/iPadOS** : expérience basée sur WKWebView ou composants natifs partageant les contrats API. Maquetter la sortie d’association et le rendu, mais annoter explicitement les limites potentielles de lecture continue, d’autoplay, de mode kiosque, de tâches arrière-plan et d’accès aux médias.
- **Gestion mobile** : app terrain séparée du Player. Elle administre ou associe les appareils ; elle ne sert pas automatiquement de runtime de diffusion.

Un objectif réaliste est une cohérence de fonctions et de marque avec un cœur partagé, plus des adaptations natives validées. Ne pas promettre « un Player identique partout » avant des essais de lecture longue durée sur chaque famille d’appareils.
