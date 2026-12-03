# Nemu Next (blueprint build)

Built from `Nemu Master Functional Blueprint v1.0`. Separate from the live `nemu/` app, which keeps working untouched.

## How to run
`npm test` runs 90 tests with Node 22.18+ (TypeScript runs directly, no install needed). `npm run typecheck` needs `tsc`.
This build was made offline, so Vite, React, Dexie, Zod and Vitest are **not installed yet**. The core has no dependencies. `tests/node-shim.d.ts` stands in for `@types/node`; delete it after `npm i -D @types/node`.

## Implementation plan (blueprint section 23.2)
| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | domain schemas, trust-zone storage, repositories, outbox, migrations, backup/import, Result errors | **Done and tested (20 tests, typecheck clean)** except the IndexedDB adapter |
| 1b | `IndexedDbDatabase` (same `Database` interface) | Not built. Needs a browser to test |
| 2 Commitment Core | offline English/Malay interpreter, capture service, confirmation, duplicate detector, steps, Inbox and Tasks view models | **Logic done and tested (49 tests)**. Screens (Today, Inbox, Tasks, preview card) not built: they need React/browser |
| 3 Deterministic intelligence | deadline engine, priority stages, DecisionSnapshot, startability, recovery diagnostic, Today model | **Logic done and tested (69 tests)**. Screens not built |
| 4 Calendar and planning | events, work blocks, free slots, scheduler, Plan compiler, approval policy, execute + verify, full-plan Undo, calendar view models | **Logic done and tested (90 tests)**. Calendar screens not built |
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

## Phase 2 additions
- **Capture flow:** save raw text first, then interpret, ask at most one blocking question (plus one more only to prevent a serious mistake), preview, and save only what you confirm, all in one all-or-nothing transaction.
- **Never invented:** vague dates ("next week", "next Friday") become a question. A time with no day is only an inference. `12/11` asks whether it is 12 Nov or 11 Dec. AI-suggested or inferred values need an explicit `confirmInferred` yes.
- **AI is optional and untrusted:** failures or invalid output fall back to the offline result. AI can never mark a fact as `confirmed`.
- **A worry is not a task:** it stays a private reflection with a separate *suggested* task. Reflections, wellbeing and team items are kept as the raw capture only until Phases 5 and 8 add their own zones.
- **Known limits:** a brain dump with one shared date only applies the date to the item it is written on. Event end times default to 1 hour (disclosed in `notices`). Today needs the Phase 3 priority engine.

Deviations: added an `interpretations` store and a `link` field on commitments.

## Phase 3 additions
- **Deadline engine:** date-only deadlines mean "end of that day" without storing a time. Capacity removes busy events, protected lunch, sleep hours and a 15% contingency buffer. Pressure bands follow the blueprint (0.30 / 0.60 / 0.90 / 1.00). If you gave no size estimate, Nemu says `unknown_estimate` instead of inventing one.
- **Countdown copy:** "Due 18 December", "4 days remaining", "Due tomorrow", "8 hours remaining", "1 hour 20 minutes remaining", "Overdue by 2 days".
- **Priority in three stages** (eligibility, obligation pressure, current fit) giving `act_now / plan_today / upcoming / can_wait / blocked`. A `DecisionSnapshot` carries reason codes only, never a score. Same inputs always give the same answer.
- **Startability:** "Work on assignment" is rejected as a first step, "Open the instructions and list the three sections" is accepted, in English and Malay. A suggested step does not count until accepted.
- **Recovery:** calm wording ("This no longer fits before Friday."), a postponement question after three moves in 30 days, minimum useful progress, reversible release. A draft note asking for more time is only a draft: Nemu never sends it.
- **Today model:** one Now (only if something genuinely fits), up to three Next, fixed events, capacity status, attention items. Never the full list.
- **Settings still hard-coded:** planning rules (08:00-21:00, lunch 12:30-13:30, 15% buffer) and the pressure points are product defaults, not user settings yet. `Postponement` history is passed in; saving it comes in Phase 4.

## Phase 4 additions
- **Scheduler (deterministic):** takes eligible work in pressure order, finds free slots (events with a 10 minute buffer, protected lunch, sleep hours), keeps a contingency buffer, respects daily focus and demanding-block limits from the capacity level, splits only when useful (never below the minimum session), and places dependents after their blockers. A short lead (10 minutes) avoids plans that are stale on arrival.
- **Nothing is hidden:** anything that does not fit is listed with a reason (`needs_estimate`, `capacity_limited`, `no_free_time_before_deadline`, `no_free_time_in_horizon`, `missing_context`, `blocked_by_other_work`) and a plain-language risk line.
- **Plan lifecycle:** `propose` -> `approve` (one exact version) -> `execute` -> verify -> `undo` (whole plan). Editing a plan raises its version and drops the approval. Apply is idempotent. If the calendar changed, nothing is changed and the plan becomes `needs_attention` ("Your Nemu plan is safe"). Success is only reported after the saved blocks are read back and match.
- **Approval policy:** risk levels from the blueprint. Unknown actions get the strictest level. Autonomy 0 proposes nothing, 1 asks first, 2 prepares tentative private blocks with Undo. Fixed blocks are never moved automatically; preferred only if required.
- **Blocks:** moving, missing and completing are transactional. Missed and moved blocks are saved as postponements and feed the Phase 3 diagnostic. Completing a block adds its minutes to the commitment so deadline pressure reflects real progress.
- **Calendar view models:** Agenda, Day, Week (Monday start), Month with four labelled kinds (Fixed event / Event, Work block, Deadline, Reminder).

Deviations: plans gained `autonomy`, `approvedVersion` and `unscheduled`; a `postponements` store was added. Not built: external calendar writes (Phase 9), autonomy levels 3 and 4 (Autonomy Contract), user-editable planning hours, soft preferences such as batching similar tasks.
