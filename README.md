# Nemu v12 Simplified Tasks

This release keeps the working v11 task list, completion controls, mobile layout, outcomes, and progress. It improves only instruction simplification.

## New simplification rules
- Task titles begin with an actionable verb where possible.
- Purpose clauses such as “to ensure…” and “so that…” are kept as context, not copied into titles.
- Greetings, bullets, role prefixes, modal words, and short parenthetical notes are removed from titles.
- Multiple action clauses are separated into subtasks.
- Long titles are shortened at word boundaries.
- The complete original instruction is preserved under “View original instruction.”
- Dates and times remain task properties rather than title clutter.
- Parent task → subtask remains the maximum managed hierarchy; execution details stay as checklist items.

## Deploy
Upload `index.html` and `manifest.webmanifest` to the GitHub Pages root. Delete any old service worker, clear site data once, and reload.
