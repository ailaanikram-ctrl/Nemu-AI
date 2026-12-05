# Nemu Engine Suite V35

Engine-only package. No knowledge batches, generated examples, UI, or task input library are included.

## Engines
1. NormalizationEngine
2. DiscourseEngine
3. ExtractionEngine
4. RetrievalEngine
5. OutcomeEngine
6. TaskConstructionEngine
7. ConfidenceEngine
8. ValidationEngine
9. LearningEngine
10. EventBus and NemuEngineSuite orchestrator

## Pipeline
Raw text -> normalise -> classify clauses -> extract facts -> retrieve knowledge -> group shared outcomes -> construct real tasks -> score confidence -> validate -> optionally learn approved corrections.

## Core rules
- One shared outcome becomes one task.
- Conditional clauses become fallback procedures.
- Control clauses become checklist or completion criteria.
- Context is never promoted to a task by itself.
- Missing owner or schedule creates a targeted clarification question.
- Only approved corrections enter the learning store.
- Retrieval providers use a common `search(query, options)` contract.
- Every stage emits lifecycle events for future integrations.

Run `npm test` to verify cross-engine integration.
