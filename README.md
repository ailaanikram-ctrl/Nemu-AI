# Nemu v15 Recurring Tasks and Alarms

## Added
- Due date and time editor during review
- Daily, weekdays, weekly, monthly, and yearly recurrence
- Alarm offset selection
- Recurring completion advances the task to its next occurrence and resets subtasks/checklists
- Calendar `.ics` alarms with `RRULE` and `VALARM`
- Manual alarm download from the task detail dialog
- Notification permission request
- Service worker support for persistent notifications and future server push

## Alarm behavior
The downloaded calendar file is the durable local alarm path. Open it and add it to the device calendar. Browser notifications require HTTPS and permission. Exact alarms while the app is closed require either the calendar import or a backend Push API scheduler.

## Deploy
Upload `index.html`, `manifest.webmanifest`, and `sw.js`. Clear the previous service worker/site cache once.
