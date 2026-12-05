# Phase 5: Context-aware translation provider

Built:
- Browser translation client with timeout, cancellation, validation, and local fallback.
- Secure server-side proxy so provider keys are never shipped to the browser.
- Azure Translator adapter.
- DeepL adapter with surrounding-context support.
- Automatic provider selection from server configuration.
- Protected-term masking and restoration.
- Domain glossary injection.
- Provider metadata, warnings, request IDs, and fallback status.
- Mocked automated tests that require no credentials or network access.

## Security
Do not put provider keys in frontend JavaScript. Configure server environment variables:

- `AZURE_TRANSLATOR_KEY`
- `AZURE_TRANSLATOR_REGION`, when applicable
- `AZURE_TRANSLATOR_ENDPOINT`, optional
- `DEEPL_API_KEY`
- `DEEPL_ENDPOINT`, optional
- `ALLOWED_ORIGIN`

Run the proxy with `node translation-server-phase5.mjs`.

Next: Phase 6, ambiguity detection and focused clarification.
