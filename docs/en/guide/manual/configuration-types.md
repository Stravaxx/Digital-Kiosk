# Configuration types

Configuration data is represented by validated Zod/resource schemas. API
clients must use the contracts under `packages/contracts/src/index.ts` and the
corresponding route handlers.

Do not send secrets inside public settings. Unknown fields may be rejected.
Optimistic updates require the current `version` or `expectedVersion`.
