
import{NemuEngineSuite}from'../src/index.js';
const suite=new NemuEngineSuite();
const result=await suite.interpret(`Effective today, all stores are required to complete the daily sales data entry every night during closing.
If there are issues or the normal entry cannot be completed, ensure all sales data is updated in the DSR file.
Confirm timely submission and avoid any delays.`);
const t=result.tasks[0];
const ok=[result.tasks.length===1,t.title==='Complete and submit the daily sales data during store closing',t.checklist.length===7,t.fallbackProcedure.length===1,t.priority==='High',result.valid===true];
if(ok.some(x=>!x))throw Error(JSON.stringify({ok,result},null,2));
await suite.approveCorrection(result.input,{...t,title:'Close and verify the daily sales record'});
const learned=await suite.interpret(result.input);
if(!learned.retrieval.matches.some(x=>x.type==='approved_task_plan'))throw Error('Learning provider not connected');
console.log(JSON.stringify({passed:true,engines:8,taskCount:result.tasks.length,learned:true,valid:result.valid},null,2));
