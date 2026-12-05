# Nemu V36: Tasks That Matter

V36 adds `TaskWorthinessEngine` between outcome grouping and task construction.

Pipeline:

input -> normalize -> discourse -> extract -> retrieve -> outcomes -> **worthiness** -> construct -> confidence -> validate

The worthiness layer returns CREATE, CLARIFY, or IGNORE and records the reasons and score. Context-only statements are kept out of the task list. Deadlines, commitments, consequences, controls, and fallback dependencies increase task worthiness.

Run: `npm test`
