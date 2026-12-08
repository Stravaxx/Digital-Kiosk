# Digital Kiosk Constitution

## Principes fondamentaux

### I. Respecter l'architecture existante
Les changements suivent les frontières entre panel/player React, API Fastify/TypeORM, shells Electron et client Flutter. Réutiliser les services et conventions existants ; justifier toute dépendance ou abstraction supplémentaire.

### II. Sécurité et autorisations serveur
Toute action protégée vérifie les permissions côté API, pas seulement dans l’interface. Ne jamais écrire de secrets ou tokens dans le dépôt ou les logs. Valider les uploads, URL distantes et intégrations embarquées.

### III. Préserver les données et l’historique
Toute modification de schéma a une migration et une stratégie de restauration. Une suppression d’entité doit préserver l’historique nécessaire aux audits et métriques, ou documenter explicitement sa perte.

### IV. Vérifier les contrats et le comportement
Tout changement reçoit une vérification ciblée. Les routes API, permissions, migrations, player, authentification et plateformes natives nécessitent des tests adaptés. Ne pas déclarer un client validé si son analyse ou son build échoue.

### V. Interfaces cohérentes et accessibles
Respecter les conventions de chaque surface et traiter les états de chargement, erreur et absence de données. Les actions importantes doivent rester compréhensibles et accessibles au clavier.

### VI. Documenter les changements livrés
Mettre à jour les guides, références API et notes de version lorsque le comportement change. Distinguer clairement les fonctions livrées des travaux planifiés.

## Contraintes techniques

- Préserver les API publiques et compatibilité des données, sauf changement explicitement planifié.
- Réutiliser React/Vite, Fastify, TypeORM et les moteurs de base de données actuellement supportés, Electron et Flutter déjà présents. Ne pas introduire Express ou Prisma dans le serveur V2.
- Ne pas supprimer données, sauvegardes, répertoires runtime ou fichiers utilisateur lors d’un nettoyage de code.
- Dates, périodes et durées doivent tenir compte d’un fuseau explicite.
- Les fonctionnalités de courriel et rapports automatiques sont opt-in ; l’authentification externe ne doit jamais autoriser un compte sans vérification de l’émetteur.

## Flux de développement

1. Décrire les parcours et critères d’acceptation dans `spec.md`.
2. Clarifier les ambiguïtés avant de figer architecture et tâches.
3. Planifier des tranches ordonnées qui réutilisent les frontières existantes.
4. Vérifier la cohérence des artefacts avant implémentation, puis exécuter les contrôles ciblés.
5. Comparer le résultat à la spécification et consigner le travail restant avant convergence.

## Gouvernance

Cette constitution s’applique aux spécifications Spec Kit et au code associé. Toute dérogation est justifiée dans le plan. Les artefacts des fonctionnalités terminées sont conservés comme historique ; une évolution ultérieure reçoit une spécification dédiée.

**Version**: 1.1.0 | **Ratifiée**: 2026-10-07 | **Dernière modification**: 2026-10-19
