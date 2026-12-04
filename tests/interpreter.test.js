import test from "node:test";import assert from "node:assert/strict";import{interpret}from"../src/index.js";
const now="2026-12-04T12:00:00+08:00";
test("multiple times",()=>{const r=interpret("Submit daily update every day at 2 PM, 6 PM and 10 PM",{now});assert.equal(r.tasks.length,3);assert.equal(r.tasks[0].recurrence.frequency,"daily")});
test("Malay",()=>{const r=interpret("Ingatkan saya untuk bayar bil esok pukul 9 pagi #kewangan",{now});assert.equal(r.tasks.length,1);assert.equal(r.tasks[0].language,"ms");assert.equal(r.tasks[0].domain,"finance")});
test("bullets",()=>{const r=interpret("- Call client tomorrow at 9 AM\n- Buy groceries at 6 PM",{now});assert.equal(r.tasks.length,2)});
test("safe fallback",()=>{const r=interpret("Review the proposal",{now});assert.equal(r.tasks[0].dueAt,null);assert.ok(r.tasks[0].warnings.length)});
test("priority and labels",()=>{const r=interpret("Urgent: submit report tomorrow at 8 AM #office",{now});assert.equal(r.tasks[0].priority,"high");assert.deepEqual(r.tasks[0].labels,["office"])});
