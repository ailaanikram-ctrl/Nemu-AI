# Phase 3: Sentence and clause understanding

Built:
- Sentence segmentation that respects brackets and quotations.
- Bullet cleanup.
- English and Malay coordinated-action splitting.
- Action verb, actor, object, time, purpose, and condition extraction.
- Basic before/after/when dependency inference.
- Action and non-action context separation.
- Comprehension coverage metrics.
- Focused clarification when an action lacks an object.

This is a deterministic browser-safe parser. A production neural dependency parser can replace or supplement it later.

Next: Phase 4, pronoun, actor, role, and cross-sentence reference resolution.
