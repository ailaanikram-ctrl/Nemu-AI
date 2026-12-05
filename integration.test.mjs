import { NemuEngineSuite } from '../src/index.js';
const suite = new NemuEngineSuite();
const result = await suite.interpret(`Effective today, all stores are required to complete the daily sales data entry every night during closing.
If there are issues or the normal entry cannot be completed, ensure all sales data is updated in the DSR file.
Confirm timely submission and avoid any delays.`);
const t = result.tasks[0];
if (result.tasks.length !== 1 || !t || t.worthiness.decision !== 'CREATE' || result.valid !== true) throw Error(JSON.stringify(result,null,2));
await suite.approveCorrection(result.input,{...t,title:'Close and verify the daily sales record'});
const learned=await suite.interpret(result.input);
if(!learned.retrieval.matches.some(x=>x.type==='approved_task_plan')) throw Error('Learning provider not connected');
console.log(JSON.stringify({passed:true,version:result.version,tasks:result.tasks.length,worthiness:t.worthiness,learned:true},null,2));
