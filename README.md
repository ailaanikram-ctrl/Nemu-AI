# Nemu: tell it once, start when it matters

## Run it
Open `index.html` with any static server (`python3 -m http.server 8080`). Everything works offline; tasks stay on the device.

## Put it online (GitHub Pages)
1. Push this folder to a GitHub repo (branch `main`).
2. Settings > Pages > Source: GitHub Actions. The workflow publishes only the app files, never `supabase/`.

## Optional: AI reading (Supabase function)
1. `supabase functions deploy api`
2. `supabase secrets set --env-file supabase/.env` (copy `.env.example` first).
3. In `app.js` set `AI_URL` to `https://YOUR-PROJECT.supabase.co/functions/v1/api` and `AI_KEY` to your public anon key.
The function only turns one message into one task, never invents dates or links, and allows 20 requests a minute per address. If it fails, the offline reader still works.

## Optional: database
Run `supabase/schema.sql` in the SQL Editor. Sync from the app is not built yet.

## Rules
Never commit `supabase/.env`. Never paste an API key into the app.
