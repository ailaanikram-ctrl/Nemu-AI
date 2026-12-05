# Phase 9: Multilingual regression tests and benchmarks

Built:
- Versioned JSON benchmark datasets.
- Language-detection accuracy.
- Protected-token preservation.
- Domain terminology accuracy.
- Character n-gram reference similarity.
- Phase 8 quality-score aggregation.
- Average and p95 latency.
- Category-level pass rates.
- Configurable quality and latency gates.
- Current-versus-baseline regression comparison.
- JSON and JUnit XML reports for CI pipelines.
- Browser benchmark dashboard.
- Initial original English–Malay synthetic regression suite.

The built-in character similarity score is a lightweight regression signal, not SacreBLEU, COMET, or a replacement for human evaluation. Optional external metrics can be added in production.

Next: Phase 10, production integration, privacy, observability, and safe rollout.
