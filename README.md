# Nemu v13 Major Task and Priority

Keeps the working v12 simplification, completion controls, progress percentage, Today view, mobile layout, and local creation receipts.

## Improvements
- One paste always creates one major task.
- Multiple detected actions become subtasks inside the major task.
- The Outcomes list shows compact major-task cards only.
- Selecting a major task opens a focused detail dialog containing all subtasks, instructions, checklists, and controls.
- Progress percentage remains visible on every major-task card.
- Parent and subtasks can be completed from the card or detail dialog.
- Automatic priority uses urgency keywords, importance signals, overdue state, and deadline proximity.
- Priorities are Critical, High, Medium, and Low.
- Outcomes and Today are sorted by computed priority.
- Today explains why the recommended action comes first.
- Date recognition includes today, tomorrow, lusa/day after tomorrow, weekday names, ISO dates, and Malaysian day/month dates.

## Deploy
Upload `index.html` and `manifest.webmanifest` to the GitHub Pages root. Delete old `sw.js`, clear site data once, and reload.
