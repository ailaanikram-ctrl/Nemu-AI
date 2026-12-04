# Nemu v10 Outcome Engine

This build implements the brainstormed core model:

- One paste becomes one major outcome.
- One action creates one major task without redundant subtasks.
- Multiple actions become subtasks.
- Small execution details become checklist items.
- Context, rules, and examples stay separate from actions.
- Mixed unrelated actions are flagged for grouping review.
- Users review and edit before creation.
- Creation is idempotent and produces a receipt.
- Parent progress is calculated from required subtasks.
- Today recommends the next concrete action.

## Deploy
Upload `index.html` and `manifest.webmanifest` to the GitHub Pages root. Remove old files and clear the previous service worker/cache before testing.

## Important
This is a reliable local prototype. Data is stored in browser localStorage. Production sync, accounts, calendar integration, and push reminders require a backend and authenticated connectors.
