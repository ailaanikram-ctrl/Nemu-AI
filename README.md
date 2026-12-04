# Heavy Universal Task Interpreter v3

A larger offline interpreter for free-form task text. It uses a curated English and Malay knowledge base, domain classification, date/time extraction, recurrence recognition, priorities, labels, multi-time splitting, list splitting, confidence scores, warnings, and safe fallbacks.

## Run

```bash
npm test
npm run demo
```

## Integrate

```js
import { interpret, interpretAndSave } from "./src/index.js";

const result = interpret(userText);
await interpretAndSave(userText, task => yourDatabase.tasks.create(task));
```

## Included data

- `src/knowledge/core.json`: language, calendar, recurrence, priority, domain, title, status, and time-alias knowledge.
- `src/knowledge/phrase-corpus.json`: a generated bilingual phrase corpus for regression, expansion, or later model training.
- `src/interpreter.js`: dependency-free deterministic engine.

## Coverage and safety

This version has wider offline knowledge, especially English and Malay task wording, but no finite ruleset can understand literally anything. Uncertain input is preserved with `dueAt: null`, warnings, and the original source text. For truly open-domain interpretation, connect an external language model behind a validated JSON schema and retain this engine as the local fallback.
