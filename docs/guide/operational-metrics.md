# Définition métier des métriques historiques

## Durée d’occupation par jour

La métrique est la durée cumulée des événements de calendrier non annulés associés à une salle. Elle mesure une occupation planifiée, pas une présence physique.

Règles retenues :

- Exclure les événements annulés et les événements sans salle ou sans intervalle valide.
- Fusionner les intervalles qui se chevauchent dans une même salle avant de calculer la durée, afin d’éviter le double comptage.
- Découper chaque intervalle aux minuits du fuseau IANA demandé pour le rapport; en l’absence de fuseau explicite, utiliser le fuseau système configuré.
- Calculer les durées en temps écoulé réel, y compris lors des changements d’heure, puis grouper par date locale.
- Conserver l’identifiant et le nom de salle tels qu’ils étaient connus pour chaque enregistrement historique.

## Rétention historique

Rétentions métier retenues :

- 7 jours de cache local sur les lecteurs hors ligne.
- 30 jours de journaux système et de traces d’opérations.
- 365 jours pour les données d’usage et de reporting métier, sauf règle spécifique de suppression validée par l’administrateur.

## Règles de suppression

- Une salle supprimée reste visible dans les snapshots historiques sous forme archivée.
- Les données d’usage sont conservées au niveau historique pour garantir la lisibilité des métriques et la traçabilité.
- Un état de suppression ne doit pas masquer les événements déjà consommés dans les rapports.
