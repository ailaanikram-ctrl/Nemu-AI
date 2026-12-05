# Nemu source audit

## Confirmed problem

The recovered repository mixed the V35 engine suite at repository root with an older `src/` interpreter implementation and many phase/version experiments. The package test command pointed to `tests/integration.test.mjs`, while the V35 integration test was stored at repository root. The test itself expected the V35 orchestrator from `src/index.js`, but that file exported the older interpreter. This made the canonical engine suite inaccessible through the declared package structure.

## Rewire performed

1. Selected the V35 engine suite described by the root README as the canonical implementation.
2. Moved the shared contracts, EventBus, orchestrator, eight processing engines, and learning engine under one `src/` boundary.
3. Created one public module, `src/index.js`.
4. Connected the learning provider to retrieval through the orchestrator.
5. Preserved lifecycle events for pipeline start, each engine completion, learning approval, and pipeline completion.
6. Corrected the package test path and added a lifecycle integration test.
7. Kept historical phase files out of the canonical package to prevent accidental imports and version conflicts.

## Verification

`npm test` executes:

- End-to-end interpretation and task construction
- Fallback/checklist/priority/validation assertions
- Approved-correction learning and subsequent retrieval
- All eight engine completion events
- Expected pipeline stage completion
