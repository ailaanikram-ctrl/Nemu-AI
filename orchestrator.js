import { envelope, assertContract } from './contracts.js';
import { EventBus } from './event-bus.js';
import { NormalizationEngine } from './normalization-engine.js';
import { DiscourseEngine } from './discourse-engine.js';
import { ExtractionEngine } from './extraction-engine.js';
import { RetrievalEngine } from './retrieval-engine.js';
import { OutcomeEngine } from './outcome-engine.js';
import { TaskWorthinessEngine } from './task-worthiness-engine.js';
import { TaskConstructionEngine } from './task-construction-engine.js';
import { ConfidenceEngine } from './confidence-engine.js';
import { ValidationEngine } from './validation-engine.js';
import { LearningEngine } from './learning-engine.js';

export class NemuEngineSuite {
  constructor({ retrievalProviders = [], learningEngine = new LearningEngine(), bus = new EventBus() } = {}) {
    this.bus = bus;
    this.learning = learningEngine;
    this.engines = [
      new NormalizationEngine(), new DiscourseEngine(), new ExtractionEngine(),
      new RetrievalEngine({ providers: [this.learning.provider(), ...retrievalProviders] }),
      new OutcomeEngine(), new TaskWorthinessEngine(), new TaskConstructionEngine(),
      new ConfidenceEngine(), new ValidationEngine()
    ];
  }
  async interpret(input, options = {}) {
    assertContract(String(input || '').trim(), 'Input text is required');
    const ctx = envelope(input, options);
    ctx.version = 36;
    await this.bus.emit('pipeline.started', ctx);
    for (const engine of this.engines) {
      const result = await engine.run(ctx);
      await this.bus.emit(`engine.${engine.constructor.name}.completed`, result);
    }
    ctx.meta.completedAt = new Date().toISOString();
    await this.bus.emit('pipeline.completed', ctx);
    return ctx;
  }
  async approveCorrection(sourceText, approvedTask, transformation) {
    const record = await this.learning.learn({ sourceText, approvedTask, transformation, approved: true });
    await this.bus.emit('learning.approved', record);
    return record;
  }
}
