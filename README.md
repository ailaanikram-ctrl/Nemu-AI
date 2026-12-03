# Nemu Next (blueprint build)

Built from `Nemu Master Functional Blueprint v1.0`. Separate from the live `nemu/` app, which keeps working untouched.

## How to run
`npm test` runs 20 tests with Node 22.18+ (TypeScript runs directly, no install needed). `npm run typecheck` needs `tsc`.
This build was made offline, so Vite, React, Dexie, Zod and Vitest are **not installed yet**. The core has no dependencies. `tests/node-shim.d.ts` stands in for `@types/node`; delete it after `npm i -D @types/node`.

## Implementation plan (blueprint section 23.2)
| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | domain schemas, trust-zone storage, repositories, outbox, migrations, backup/import, Result errors | **Done and tested (20 tests, typecheck clean)** except the IndexedDB adapter |
| 1b | `IndexedDbDatabase` (same `Database` interface) | Not built. Needs a browser to test |
| 2 Commitment Core | offline interpreter, capture confirmation, duplicate detector, steps UI, Today/Inbox/Tasks | Next |
| 3 Deterministic intelligence | deadline engine, priority stages, DecisionSnapshot, startability, recovery | Not started |
| 4 Calendar and planning | events, work blocks, free slots, Plan compiler, approval, undo | Not started |
| 5 Wellbeing | vault UI, check-ins, capacity suggestion, Recovery Mode, safety route | Not started |
| 6 Qwen | protected server client, constitution, schemas, validation | Not started |
| 7 Sync | outbox sender, cursors, conflict UI, Web Locks | Not started |
| 8 Teams | workspaces, roles, projection, audit | Not started |
| 9 External | calendar, availability, approved writes | Not started |

## What Phase 1 enforces (and the tests prove)
- Raw capture is saved before interpretation, and its original text can never be edited.
- A transaction runs in one trust zone. Team code cannot read or write the Wellbeing Vault (`zone_violation`).
- A data change and its outbox mutation commit together or not at all.
- No stored priority score: unknown fields are rejected. Date-only deadlines cannot carry an invented time.
- Stale edits fail with `version_conflict`. Deletes are recoverable tombstones.
- Backup leaves wellbeing out unless that separate consent is given. A corrupt file imports nothing. Re-importing is safe.
- Migrations run once, roll back on failure, and block downgrades.

## Deviations from the blueprint
`Capture` gained `updatedAt`, `CapacityProfile` gained `id` (storage keys). Event, work block, wellbeing and capacity records are validated but typed loosely until Phases 4 and 5.
