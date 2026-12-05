import { TaskWorthinessEngine } from '../src/task-worthiness-engine.js';
const run = groups => new TaskWorthinessEngine().run({outcomeGroups:groups,stages:[]});
const c=(id,text,type='primary')=>({id,text,type});
let r=run([
 {id:'g1',primary:[c('1','I need to submit the geography assignment tomorrow.')],control:[],fallback:[],context:[]},
 {id:'g2',primary:[c('2','Remember that the library closes at 9.')],control:[],fallback:[],context:[]}
]);
if(r.taskWorthiness[0].decision!=='CREATE') throw Error('important task was not created');
if(r.taskWorthiness[1].decision!=='IGNORE') throw Error('context became a task');
if(r.worthyOutcomeGroups.length!==1) throw Error('wrong worthy group count');
console.log(JSON.stringify({passed:true,create:r.taskWorthiness[0],ignore:r.taskWorthiness[1]},null,2));
