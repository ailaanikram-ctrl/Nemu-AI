# Nemu Language Engine, Phase 1

Import `NemuLanguageEngine` and call:

```js
const result = NemuLanguageEngine.analyze(userText, { targetLanguage: 'ms' });
```

The result includes detected language, conservative glossary translation, preserved tokens, actors, purpose, references, domain, actions, quality dimensions, and clarification needs.

This is deliberately not a full neural translator. It is the safe local foundation for Nemu. Phase 5 adds an authenticated translation provider.
