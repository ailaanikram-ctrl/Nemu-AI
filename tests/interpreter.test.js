import test from'node:test';import assert from'node:assert/strict';import{cleanNemuInput,understandNemuTask,createNemuTasks}from'../src/lib/nemuTaskInterpreter.js';const now=new Date('2026-12-04T12:00:00+08:00');
test('sales instruction becomes three tasks',()=>{let r=understandNemuTask('Dear MPs,<br>Moving forward, please use this format for the daily sales updates at 2:00 PM, 6:00 PM and 10:00 PM (EOD).<br>Please refer to the Daily Sales Record.',{now});assert.equal(r.tasks.length,3);assert.ok(r.tasks.every(x=>x.description.includes('Daily Sales Record')))});
test('bullet list',()=>assert.equal(understandNemuTask('- Pay bill tomorrow at 9 AM\n- Call client Friday at 3 PM',{now}).tasks.length,2));
test('Malay',()=>{let r=understandNemuTask('Bayar bil esok pukul 9 pagi',{now});assert.equal(r.tasks.length,1);assert.ok(r.tasks[0].dueAt)});
test('safe unknown',()=>{let r=understandNemuTask('Review proposal',{now});assert.equal(r.tasks[0].dueAt,null);assert.equal(r.needsReview,true)});
test('saves all',async()=>{let n=0,r=await createNemuTasks('Submit update at 2 PM and 6 PM',async t=>(n++,t),{now});assert.equal(n,2);assert.equal(r.ok,true)});
test('cleans html',()=>assert.equal(cleanNemuInput('A<br><br>B'),'A\n\nB'));
