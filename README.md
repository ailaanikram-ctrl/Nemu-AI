# Nemu Next (blueprint build)

Built from `Nemu Master Functional Blueprint v1.0`. Separate from the live `nemu/` app, which keeps working untouched.

## How to run
`npm test` runs 161 tests with Node 22.18+ (TypeScript runs directly, no install needed). `npm run typecheck` needs `tsc`.
This build was made offline, so Vite, React, Dexie, Zod and Vitest are **not installed yet**. The core has no dependencies. `tests/node-shim.d.ts` stands in for `@types/node`; delete it after `npm i -D @types/node`.

## Implementation plan (blueprint section 23.2)
| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | domain schemas, trust-zone storage, repositories, outbox, migrations, backup/import, Result errors | **Done and tested (20 tests, typecheck clean)** except the IndexedDB adapter |
| 1b | `IndexedDbDatabase` (same `Database` interface) | Not built. Needs a browser to test |
| 2 Commitment Core | offline English/Malay interpreter, capture service, confirmation, duplicate detector, steps, Inbox and Tasks view models | **Logic done and tested (49 tests)**. Screens (Today, Inbox, Tasks, preview card) not built: they need React/browser |
| 3 Deterministic intelligence | deadline engine, priority stages, DecisionSnapshot, startability, recovery diagnostic, Today model | **Logic done and tested (69 tests)**. Screens not built |
| 4 Calendar and planning | events, work blocks, free slots, scheduler, Plan compiler, approval policy, execute + verify, full-plan Undo, calendar view models | **Logic done and tested (90 tests)**. Calendar screens not built |
| 5 Wellbeing | private vault, consents, check-ins, capacity suggestion, Recovery Mode, insights, safety route, mind unload | **Logic done and tested (111 tests)**. Screens not built |
| 6 Qwen | protected server endpoint, keyless client, constitution, per-operation prompts and schemas, validation, fallback | **Logic done and tested (128 tests)**. Deno entry and real model calls untested here |
| 7 Sync | outbox sender, cursors, conflict handling, Web Locks, server handler, schema | **Logic done and tested (146 tests)**. Postgres store and Deno entry are a first draft, untested here; conflict screen not built |
| 8 Teams | workspaces, memberships and roles, projects, shared commitments, dependencies, personal projection, audit, tenant isolation | **Logic done and tested (161 tests)**. Multi-user transport and the RLS migration are drafts, untested here |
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

## Phase 5 additions
- **Private by default:** seven separate consents (save on device, private sync, use for planning, insights, wearable import, backup, export), all off until turned on. Wellbeing is only queued for sync if private sync is on. Personal and team code cannot read the vault.
- **Check-ins:** Mind and Health fields are all optional, validated (for example mood must be one of a fixed list), never scored or streaked. Medication and appointment reminders are text the user writes; Nemu never writes or changes them.
- **Capacity suggestion:** a plain-language planning suggestion from the user's own recent entries, with its effect shown first. Applied only on acceptance, only with consent, ignored if consent is withdrawn. Language is checked by a guard that blocks diagnosis, medication advice, blame, causation and "you are safe" claims.
- **Recovery Mode:** gentle day, rest-focused, essential-only, custom. Hard commitments are kept, rest is protected, other work is paused and listed (never silently dropped), notifications go quiet, and a plan never records why.
- **Insights:** only with consent, with a date range, entry count, neutral wording and a fixed "observation, not a diagnosis, not causation" line. Hide, stop using a field, or delete related data (unsent copies are purged from the outbox too).
- **Safety route (deterministic, English + Malay):** urgent text shows support first, pauses ordinary coaching, and works even with no consent or storage. **The resource directory ships EMPTY on purpose**: emergency and support numbers must come from official sources, with a source link and a verified date, and are never generated. Fill `ResourceDirectory` before any real use. Stale, unsourced or other-region entries are never shown.
- **Capture routing:** a confirmed worry goes to the private vault as a note (with consent, once, never a task).
- **Not built:** wearable import, Mind and Health screens, notification delivery of Recovery Mode quiet settings (needs the reminders layer), team availability sharing UI.

## Logo
`assets/logo.png` and `assets/icons/` hold the Nemu logo and its icon set (see the live `nemu/` folder README for sizes).

## Phase 6 additions: bounded AI
- **Qwen proposes, Nemu decides.** Eleven operations, each with its own short prompt, minimum context, tool list and strict output schema. Every request is the permanent Constitution (14 rules) + one operation prompt, assembled on the SERVER only.
- **Protected endpoint** (`supabase/functions/qwen-interpret/handler.ts`): checks origin, method, sign-in, size and a per-user rate limit, rebuilds the minimum context itself (a client cannot smuggle extra fields), wraps user content as data, calls the model, validates the answer, and returns it only if valid. Logs hold metadata only. The model key exists only in the Deno entry (`index.ts`) and is never returned or logged.
- **Browser client:** no key and no prompts. Handles offline, sign-in, bounded retries with backoff, and timeouts.
- **Validation (blueprint 14.4):** JSON, prompt and schema version, unknown fields, enums, lengths, ISO dates, timezones, URLs, referenced ids must come from the request, tool allow-list (read and proposal tools only; `send_message`, `execute_sql`, `change_medication` and the rest never exist for the model), duplicate actions, no claimed execution, "extracted" must quote real words from the input, links must be in the input, AI can never mark a fact `confirmed`, no diagnosis, medication advice, blame or causation, no wellbeing wording in team output, AI cannot write reminders.
- **Fails safely:** invalid output, provider errors, offline or no client all fall back to the offline reader (capture and mind unload) or simply "unavailable" (other operations). The router never touches storage, so a capture is never lost or changed.
- **Policy before any call:** urgent-support text is routed by Nemu's deterministic safety route and never sent to the model. Wellbeing operations need their consent. Suggestions pause when the safety pause is on. Sharing availability needs approval.
- **Adversarial tests:** prompt injection in a capture and in a document, invented tools, forbidden tools, cross-zone data, wellbeing in team output, oversized requests.
- **Before real use:** deploy with JWT verification ON, set `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `ALLOWED_ORIGIN`, then test `index.ts` and prompt quality against the real model. The older `supabase/functions/api` function in this folder is the simple earlier one; `qwen-interpret` replaces it.
- **Not built:** Qwen function-calling loop (read tools are listed but not executed yet), streaming, a live evaluation harness against the real model (the fixtures in `tests/unit/ai.test.ts` are the starting set).

## Phase 7 additions: local-first sync
- **Local writes never wait.** Every change is saved on the device and queued in the same step. Sync runs later: shortly after a write (debounced), on start, on returning to the app, as a hint when the browser says it is online, on manual Retry. "Online" is only a hint: the engine always tries and handles failure.
- **Safe by construction.** Server writes are idempotent by `operationId` (a lost reply never creates a duplicate). One change per item per batch, in order. Stale writes become conflicts, never overwrites. Deletions are tombstones. Pull uses a monotonic per-user cursor. Pulled data is applied without queuing anything back, so there is no echo loop.
- **Conflicts are questions.** Identical edits resolve themselves. A real difference becomes a calm card ("This changed on two devices.") with Keep this device's version / Keep the other version. Kinds: deadline, completion versus deletion, work block, plan approval, other. A pulled change that collides with a pending local edit also asks, and never overwrites the local text. Private wellbeing items show no content on the card.
- **Wellbeing privacy at send time.** Private items are only sent while "sync privately" is on (checked again right before sending). A device without "save on this device" never stores pulled wellbeing rows.
- **Retry:** backoff 1s, 2s, 4s ... up to 15 minutes, 8 attempts, then it is shown as needing attention. Sign-in problems keep the change and ask the user to sign in. Rejected changes are shown, never retried forever.
- **Tabs:** one sync loop per origin (Web Locks with `ifAvailable`; other tabs skip), and BroadcastChannel tells other tabs to re-read when something changed.
- **Calm states:** saved_on_device ("Saved on this device. Cloud sync is waiting."), syncing, synced, needs_attention.
- **Server** (`supabase/functions/sync/handler.ts`): every row is keyed by the signed-in user (no cross-user reads or writes), payloads are validated with the same schemas, owner fields cannot be forged. `supabase/migrations/0001_sync.sql` adds the tables with Row Level Security.
- **Not done / honest gaps:** the Deno entry and Postgres store are a first draft. Before using several devices for real, move the apply step into ONE SQL function so check, write and operation log are a single transaction. No conflict screen yet (only the card model). No Background Sync registration or service worker changes yet. No "keep both" option. Settings-style last-write-wins fields are not synced (settings stay on each device).

## Phase 8 additions: Teams
- **Teams only appears when you belong to a workspace** (`hasWorkspace`). Teams data lives in its own zone: team code cannot read personal tasks, work blocks, or anything wellbeing, and the tests prove it.
- **Deny by default.** Identity, membership, role, permission, ownership and assignment are separate. Roles: owner, project manager, contributor, viewer, guest. Only owners manage membership; owners and project managers manage projects and work and read the audit history. Being assigned work lets you report progress on your own item and grants nothing administrative.
- **Tenant isolation.** Every service loads the target and checks the actor against THAT item's workspace, never a workspace the caller claims. "Missing" and "someone else's" return the identical answer, so nothing leaks about what exists. A role in one workspace grants nothing in another. Denied attempts are filed under the target's workspace, so its owners can see who tried, and the caller is never told which workspace that was.
- **Audit.** Every team change writes an AuditEvent in the same transaction. Append-only (no update or delete path). Snapshots hold only team fields; anything that looks private is stripped, and the schema rejects it.
- **Shared commitments.** Date-only versus explicit-time rules as in personal tasks, version checks, dependencies kept inside one project with no loops and no duplicates. Guests, and everyone in a "managers only" project, see only items assigned to them (including hidden dependency titles).
- **Personal-team projection.** An assigned shared commitment appears in the person's Personal Tasks (idempotent; personal estimate, energy and plan are never overwritten; released if reassigned or removed, restored if reassigned back). Going the other way, the ONLY thing that leaves is a progress state the person chooses to report (accepted, in progress, at risk, completed). Finishing privately does not tell the team by itself. Availability can be shared only as one of three states with an explicit yes each time, and there is no field for a reason.
- **No ranking.** Project summaries are counts by progress. There is no per-person number and a test checks the team code for ranking or performance wording.
- **AI.** The project-update operation gets only team data the asker may see; AI wording about wellbeing in team output is refused.
- **Not built / honest gaps:** these services are the rules. In production they must run SERVER-side against Postgres (the local copy is only each user's cache), and there is no team sync channel or invitation delivery yet (inviting takes a user id; email invitations and acceptance are not built). `supabase/migrations/0002_teams.sql` is a draft of tables and Row Level Security; it has not been run. No Teams screens. Milestones, decisions, risks and team update messages from the blueprint are not built.
