# Digital Kiosk CMS V2 — audit et état de livraison

## Conclusion

Le dépôt contient déjà une base CMS/Player fonctionnelle et plusieurs éléments
importants du brief V2 : édition visuelle par widgets, séparation brouillon /
publication, contrôle des permissions, rendu Player des layouts publiés,
catalogue de sept widgets, modèles, historique d’annulation et calendrier
mensuel avec événements couvrant leur durée.

Cette passe améliore l’usage mobile de l’éditeur, ajoute les actions
contextuelles décrites ci-dessous et vérifie l’enregistrement automatique
réel d’un brouillon. Elle ne termine pas la refonte complète demandée. Les
versions V2.0.0 et V2.1.0 ne peuvent donc pas être déclarées prêtes à publier
sur la seule base de ces vérifications.

## Périmètre vérifié

L’inventaire du dépôt est résumé dans [l’audit initial](./initial-audit.md).
Il identifie l’Admin React/TypeScript/Vite, le serveur Fastify/TypeORM,
les contrats partagés Zod, les clients Player React/Electron/Capacitor,
le gestionnaire Flutter, les migrations et les suites de tests disponibles.
Le dépôt était déjà très modifié localement ; aucune réinitialisation,
suppression globale ou opération de staging n’a été faite.

Les références Figma demandées n’ont pas pu être inspectées : le compte
connecté n’avait pas accès au fichier source. Voir
[l’audit Figma](../design/figma-audit.md).

## Changements livrés dans l’éditeur

- Sur petits écrans, l’éditeur expose les panneaux **Widgets**, **Écran** et
  **Propriétés** séparément au lieu de masquer l’interface.
- Les widgets disposent d’un menu d’actions par clic droit, clavier, bouton
  explicite et appui prolongé tactile. Il couvre notamment duplication,
  copier/couper/coller, verrouillage, visibilité, réordonnancement, renommage
  et suppression avec confirmation.
- Les raccourcis d’annulation/rétablissement et d’édition sont limités au
  contexte de l’éditeur ; les champs de saisie ne les interceptent pas.
- Une sauvegarde automatique en brouillon intervient après environ
  1,2 seconde d’inactivité, pour un layout nommé. L’éditeur affiche les états
  d’enregistrement et d’échec. L’avertissement du navigateur protège la
  fermeture et le rechargement quand des modifications sont en attente.
- Après un échec réseau, serveur ou limitation temporaire, l’autosauvegarde
  réessaie au plus trois fois, après 3, 8 et 20 secondes. Les conflits de
  version et erreurs de validation ne sont pas réessayés automatiquement.
- La navigation SPA est également bloquée par React Router lorsqu’il reste
  des modifications non enregistrées. Refuser la confirmation maintient
  l’éditeur actif; la confirmation autorise la navigation. Ce flux a été
  vérifié dans le navigateur avec des changements non sauvegardés.
- Les mises à jour du layout transmettent maintenant leur version attendue.
  Le serveur effectue une mise à jour conditionnelle atomique et refuse une
  version périmée (HTTP 409) au lieu d’écraser les changements d’un autre
  utilisateur. L’éditeur conserve localement les modifications en conflit et
  propose de les enregistrer sous un nouveau layout.
- La documentation française et anglaise décrit ces comportements. Les liens
  anglais inexistants ont été retirés afin que la génération du site passe.

La sauvegarde a été exercée dans un navigateur connecté à une instance locale
isolée : un brouillon nommé puis un widget Date ont été retrouvés dans la
réponse de l’API après le délai d’autosauvegarde. Les données d’essai étaient
dans une base temporaire isolée, supprimée après l’arrêt du serveur de test.

## Vérifications exécutées

| Vérification | Résultat |
| --- | --- |
| `npm test` | Réussi : 26 fichiers, 203 tests |
| `npm run typecheck` | Réussi : vérifications TypeScript Admin et serveur |
| `npm run build` | Réussi : build Admin et compilation serveur |
| `npm run player:build` | Réussi : build Player |
| `npm run test:player:backend` | Réussi : 2 tests |
| `npm run test:electron` | Réussi : 42 tests |
| `cd clients/flutter-manager && flutter test --no-pub` | Réussi : 37 tests |
| `cd clients/flutter-manager && flutter analyze --no-pub` | Réussi : aucune anomalie |
| `npm run i18n:validate` | Réussi : 2 locales et 2 catalogues statiques |
| `npm run docs:build` | Réussi après correction des liens anglais ; 8 avertissements TypeDoc non bloquants |
| `git diff --check` | Réussi |
| Navigateur à 320 × 568 | Aucun débordement horizontal du document ; bibliothèque, ajout de widget et panneau de propriétés utilisables |
| Persistance de l’autosauvegarde | Brouillon et widget confirmés par `GET /api/layouts` ; aucune publication n’a été effectuée |
| Conflit d’édition concurrente | Test API vérifiant la mise à jour conditionnelle et qu’une version périmée ne modifie pas le brouillon courant |
| Navigation SPA avec modifications non enregistrées | Navigateur isolé : refuser l’avertissement garde l’éditeur ouvert; l’accepter termine la navigation |
| Politique de nouvelle tentative de sauvegarde | 2 tests vérifient les délais croissants de 3/8/20 secondes, la limite de trois reprises et les catégories d’erreurs réessayables |

Le build Admin a signalé un bundle JavaScript minifié supérieur à 500 kB.
Le build Player a signalé l’usage de `__dirname` dans sa configuration Vite
avec `configLoader: 'native'`. La documentation API a émis huit avertissements
de symboles référencés mais non inclus. Ces avertissements n’ont pas empêché
les builds. `npm run test:electron:packaged` n’a pas pu être validé ici, car
il exige un binaire Electron empaqueté fourni via
`DK_ELECTRON_PACKAGED_APP`; les tests Player backend inclus dans cette commande
ont réussi indépendamment.

Le test navigateur n’est pas un test sur appareil physique. Il ne valide pas
les gestes réels sur iOS/Android, les tailles tablette, les résolutions de
Players, les conflits réseau, ni le parcours de publication jusqu’au rendu
sur un Player matériel.

## État des exigences et travaux restant à planifier

### V2.0.0 — exigences de base et critères de sortie

| État | Domaine |
| --- | --- |
| Présent dans le dépôt | Éditeur libre à sept widgets, modèles existants, géométrie des widgets, annulation/rétablissement, brouillon distinct de la version publiée, publication contrôlée par permission, lecture Player de la version publiée |
| Amélioré et vérifié ici | Commandes mobiles, menus contextuels, sauvegarde automatique d’un brouillon nommé, reprises bornées sur erreurs réseau/serveur temporaires, refus des écritures concurrentes périmées, garde des navigations SPA et documentation associée |
| À réaliser / valider avant annonce de complétion | Parcours guidé complet, validation sur appareils physiques de la poignée tactile de redimensionnement (44 × 44 px), fusion/résolution de conflits concurrents au-delà de l’enregistrement en copie, validations bloquantes et explicites de publication, matrice d’essais multi-résolution, essais d’accessibilité WCAG 2.2 AA, tests de bout en bout du cycle publication → Player |

Le catalogue observé comporte Horloge, Date, Texte Markdown, Calendrier,
Média, Météo et Bandeau avec logo. Le brief exige également Messages urgents,
Statut système et d’autres scénarios de contenu spécialisés ; ils ne sont pas
déclarés livrés par ce rapport. La couverture des sources météo, calendriers
externes, bibliothèques de médias et erreurs de synchronisation doit être
vérifiée widget par widget.

La vue mensuelle du calendrier étend déjà les événements multi-jours sur les
jours occupés avec une grille CSS (la largeur de bande suit le nombre de jours
de l’événement). Le calcul des segments et le passage aux changements
d’heure sont couverts par
[canvas-calendar-layout.test.ts](../../tests/server/canvas-calendar-layout.test.ts).

### V2.1.0 — extension fonctionnelle

| État | Domaine |
| --- | --- |
| À spécifier et implémenter | Projets et espaces de travail, scènes et planifications, ensembles de layouts, connecteurs de données extensibles, sources de données configurables et versionnées |
| À spécifier et implémenter | API publique documentée/OpenAPI, SDK TypeScript, cycle de vie et permissions des extensions/plugins |
| À valider | Compatibilité ascendante des contrats CMS/API/Player, migrations, publication et lecture des configurations historiques, supervision et erreurs opérationnelles |

Ces éléments ne doivent pas être assimilés à des fonctionnalités existantes au
seul motif que des routes ou ressources proches sont présentes.

## Plan d’action — agent

### V2.0.0

- Ajouter des tests ciblés pour l’autosauvegarde, ses reprises et leur
  épuisement, la reprise manuelle, la navigation interne et la résolution
  complète des conflits de version ; le refus atomique des écritures périmées
  et l’enregistrement en copie sont maintenant implémentés.
- Finaliser et tester les parcours de création guidée et libre, les validations
  de publication et les interactions tactiles sur appareils physiques sans
  gestes obligatoires.
- Ajouter des tests d’intégration reproductibles pour la navigation SPA
  bloquée, l’annulation et la reprise du parcours après réponse de l’utilisateur;
  la garde est implémentée et vérifiée manuellement dans le navigateur.
- Compléter la matrice de widgets avec les contrats partagés, l’interface de
  configuration, la persistance, le rendu Player, les états d’erreur et les
  tests de chaque widget retenu pour la version.
- Ajouter des essais de bout en bout Admin → API → Player et une matrice
  responsive/accessibilité reproductible.

### V2.1.0

- Concevoir les contrats versionnés pour projets, scènes, planifications,
  connecteurs, sources de données et extensions avant d’ajouter les écrans UI.
- Implémenter les migrations rétrocompatibles, validations côté serveur,
  permissions, API/OpenAPI, SDK, tests d’intégration et documentation.
- Ajouter les scénarios de reprise, de mise à niveau et de compatibilité Player
  pour les clients maintenus.

## Décisions et validations humaines

### V2.0.0

- Confirmer la liste des widgets réellement exigée dans la première version,
  les formats Player supportés et les critères d’acceptation de publication.
- Fournir l’accès Figma ou confirmer que l’équipe doit avancer sans référence
  design source.
- Valider sur appareils réels les parcours tactiles, les formats d’écran et
  les critères d’accessibilité avec les utilisateurs concernés.
- Choisir les seuils produit pour les erreurs bloquantes, les contenus longs
  et le comportement hors connexion.

### V2.1.0

- Choisir les fournisseurs et protocoles officiels pour météo, calendriers et
  autres connecteurs ; configurer les secrets par le mécanisme sécurisé prévu,
  jamais dans le code source.
- Valider les règles métier de planification, de ciblage des messages urgents,
  de groupes d’écrans, de rétention et d’audit.
- Approuver le modèle de projets, les rôles, la gouvernance des plugins et la
  politique de compatibilité des SDK/API.

## Continuation du diagnostic — 7 novembre 2026

### Changements complémentaires

- Le Player affiche maintenant l’état `offline` après le claim et avant son
  premier heartbeat, plutôt que de laisser l’écran dans un état d’attente.
  Son polling d’association est séquentiel, reprend avec un délai croissant
  plafonné et présente les erreurs au lieu de les ignorer.
- Le mode malvoyant conserve les couleurs et le thème de l’écran ; il ne
  modifie que la typographie. Les réglages de mise à jour sont accessibles
  sur `/update`, l’ancien onglet redirige, et la barre latérale des paramètres
  reste fixe au défilement.
- Les contrats partagés acceptent des manifestes/catalogues d’extensions
  JSON strictement déclaratifs, peuvent lire du JSON importé ou charger un
  catalogue HTTP(S) sans cookies ni redirections, limitent sa taille à 1 Mio
  et construisent les valeurs de configuration par défaut. Aucun code
  d’extension n’est exécuté ; le magasin, la persistance, les permissions et
  le cycle de vie des extensions restent à implémenter.
- `/extensions/marketplace` conserve une réponse 404 et écrit un message
  discret dans la console. Aucun lien ou libellé de fonctionnalité n’a été
  ajouté dans l’interface ou le changelog.
- Le test d’intégration du backend Player utilise maintenant un port
  d’affichage éphémère et nettoie aussi le processus déjà arrêté, évitant
  les conflits avec un Player déjà lancé et les tests bloqués.

### Vérifications complémentaires

| Vérification | Résultat |
| --- | --- |
| `npm test` | Réussi : 37 fichiers, 272 tests |
| `npm run typecheck` | Réussi |
| `npm run build` | Réussi ; avertissement du bundle Admin supérieur à 500 kB |
| `npm run player:build` | Réussi ; avertissement existant `__dirname` dans Vite |
| `npm run test:player:backend` | Réussi : 2 tests |
| Flutter `analyze --no-pub` et `test --no-pub` | Réussi |
| `git diff --check` | Réussi |
| `npm audit` | 9 occurrences modérées, 0 élevée/critique, sur `glob` et `minimatch` |
| `npm audit --omit=dev` | 4 occurrences modérées, 0 élevée/critique |
| Audit pnpm du Player | 2 vulnérabilités modérées, mêmes avis `glob` et `minimatch` |
| Recherche de secrets suivis | Aucun nom de fichier ou motif de secret à haute confiance trouvé ; contrôle limité, sans historique Git |
| `npm run api:verify` | Non concluant : aucun serveur n’écoutait sur `127.0.0.1:8787` |

Les avis de dépendances `glob`/`minimatch` sont corrigés. TypeDoc est patché
pour fonctionner avec `minimatch@11.0.1`; les audits npm d’exécution et
complet sont propres et le build documentaire passe. L’audit pnpm du Player
n’a pas été relancé pendant ce recontrôle, faute de pnpm/Corepack. Le signalement historique
`sprintf-js` reste à revalider, car il n’est plus rapporté par l’audit courant
bien que cette version soit encore transitive. Les détails sont dans
[l’audit de sécurité](../security-audit/README.md). La matrice complète routes
× rôles × instances demeure non vérifiée.

## Limites de ce rapport

Ce document est un état vérifiable de la passe décrite et une liste de critères
restants, pas une certification de sécurité ou de conformité. Aucun audit
exhaustif de sécurité, déploiement, migration en production ou campagne
physique multi-plateforme n’a été effectué ici. Les manifestes racine, Electron
et Player affichent `2.0.0`, mais cela ne valide pas les artefacts natifs ni
la politique de version des applications Flutter.
