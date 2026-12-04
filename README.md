# Nemu Mobile Intelligence v6

Mobile-first, installable PWA with an on-device interpreter and an optional secure advanced interpreter endpoint.

## Deploy
Upload the entire folder to the GitHub Pages branch/root. Service workers require HTTPS, which GitHub Pages provides.

## Intelligence modes
- Local mode works offline with no API key.
- Advanced mode calls an optional server endpoint configured from Settings. Never embed a private model API key in browser code.
- If the service fails or returns invalid data, Nemu automatically uses the local result.

The endpoint receives `{ text, locale, timezone, localDraft }` and must return the same task structure. Validate the output server-side.

## Integration
Replace the demo localStorage Create action with Nemu's existing save function. Preserve the review screen before committing tasks.

## Test
`npm test`
