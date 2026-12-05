# Nemu 10-phase knowledge expansion

Each phase now contains exactly:
- 100 action-verb knowledge records
- 100 built-in interpretation examples
- 100 learned-plan seed patterns

Totals:
- 1,000 action-verb records
- 1,000 built-in examples
- 1,000 plan seed patterns
- 3,000 built-in knowledge records

“Learned-plan seeds” are clearly marked as built-in seed patterns (`learned: false`, `source: built_in_seed`). They are not represented as genuine user history. Genuine approved plans are stored separately as `locally_learned_plan` records.
