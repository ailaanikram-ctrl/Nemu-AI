# Nemu v7 Working Build

This build removes JavaScript module imports from the main page. The full working app is bundled into `index.html`, so GitHub Pages cannot lose a required `src` file.

## Deploy
Replace the files in the GitHub Pages root with `index.html` and `manifest.webmanifest`. Delete or unregister the old service worker because it may continue serving the broken v6 page.

## Important cache reset
In Chrome or Edge DevTools: Application > Service Workers > Unregister, then Application > Storage > Clear site data. On mobile, clear the site data or remove the installed Nemu app before opening the new deployment.

## Features
- Understand instructions with visible loading and error states
- Review and edit before creating
- Saved tasks, search, complete and delete
- Brainstorm and strategy modes
- Mobile navigation and touch-friendly controls
- English and Malay action cues
- No API key, build step, npm package, or module import required
