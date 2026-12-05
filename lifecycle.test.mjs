import { NemuEngineSuite, EventBus } from '../src/index.js';

const bus = new EventBus();
const events = [];
bus.on('pipeline.started', () => events.push('pipeline.started'));
bus.on('pipeline.completed', () => events.push('pipeline.completed'));
for (const name of [
  'NormalizationEngine','DiscourseEngine','ExtractionEngine','RetrievalEngine',
  'OutcomeEngine','TaskConstructionEngine','ConfidenceEngine','ValidationEngine'
]) {
  bus.on(`engine.${name}.completed`, () => events.push(name));
}

const suite = new NemuEngineSuite({ bus });
const result = await suite.interpret('Prepare and submit the daily report by 5 pm.');
const expectedStages = ['normalized','classified','extracted','retrieved','grouped','constructed','validated'];
for (const stage of expectedStages) {
  if (!result.stages.some(x => x.name === stage)) throw new Error(`Missing stage: ${stage}`);
}
if (!events.includes('pipeline.started') || !events.includes('pipeline.completed')) {
  throw new Error('Pipeline lifecycle events are not connected');
}
if (events.filter(x => x.endsWith('Engine')).length !== 8) {
  throw new Error(`Expected 8 engine completion events, got ${events.join(', ')}`);
}
console.log(JSON.stringify({ passed: true, lifecycleEvents: events.length, stages: result.stages.map(x => x.name) }, null, 2));
