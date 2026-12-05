import{NemuTaskConstructionEngineV33}from'./nemu-task-construction-v33.js';
const e=new NemuTaskConstructionEngineV33();
const input='Poster promo belum naik. Minta ABM print dua salinan, letak satu dekat Entrance dan satu lagi di RA sebelum kedai buka esok.';
const r=e.construct(input),t=r.tasks[0];
const checks=[t.title==='Pasang 2 salinan poster promosi di Entrance dan RA',t.assignedTo==='ABM',t.due?.display==='Esok, sebelum kedai dibuka',t.priority==='High',t.status==='Not started',t.outcome==='Kedua-dua lokasi memaparkan poster promosi yang betul',t.checklist.length===7,t.completionCriteria.includes('Poster promosi dipasang di Entrance'),t.dependencies.length===1];
if(checks.some(x=>!x))throw Error(JSON.stringify({checks,t},null,2));
console.log(JSON.stringify({passed:true,task:t},null,2));
