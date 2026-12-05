# Nemu Engine Suite V35.1 Rewired

This is the canonical, cleaned Nemu engine package reconstructed from the source dump.

## Integrated pipeline

`input -> normalization -> discourse -> extraction -> retrieval -> outcome grouping -> task construction -> confidence -> validation`

Learning is connected to retrieval through `LearningEngine.provider()`. Approved corrections become retrievable plans on the next interpretation. `EventBus` publishes pipeline and per-engine lifecycle events.

## Structure

- `src/orchestrator.js`: single entry point and engine wiring
- `src/index.js`: public exports
- `src/contracts.js`: shared envelope, stages, contract errors
- `src/event-bus.js`: integration events
- `src/*-engine.js`: one responsibility per engine
- `tests/integration.test.mjs`: end-to-end task creation and learning test
- `tests/lifecycle.test.mjs`: verifies all engines, stages, and events are connected

## Run

```bash
npm test
```

## Basic use

```js
import { NemuEngineSuite } from './src/index.js';

const nemu = new NemuEngineSuite();
const result = await nemu.interpret('Prepare and submit the daily report by 5 pm.');
console.log(result.tasks);
```
