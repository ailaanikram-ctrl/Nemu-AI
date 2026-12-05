import { NemuOutcomeTaskEngineV34 } from './nemu-outcome-task-engine-v34.js';
const engine = new NemuOutcomeTaskEngineV34();
const input = `Effective today, all stores are required to complete the daily sales data entry every night during closing.
If there are any issues or you are unable to complete the data entry during closing, please ensure that all sales data is updated in the DSR file.
Confirm timely submission and avoid any delays.`;
const result = engine.construct(input);
const task = result.tasks[0];
const assertions = [
  result.tasks.length === 1,
  task.title === 'Complete and submit the daily sales data during store closing',
  task.assignedTo === 'All Stores',
  task.recurrence?.frequency === 'Daily',
  task.due === 'Every night during store closing',
  task.priority === 'Critical',
  task.checklist.length === 7,
  task.fallbackProcedure.length === 1,
  result.rejectedTaskCandidates.length === 2,
  result.diagnostics.mergedIntoSharedOutcome === true
];
if (assertions.some(x => !x)) throw new Error(JSON.stringify({ assertions, result }, null, 2));
console.log(JSON.stringify({ passed: true, result }, null, 2));
