export class NemuKnowledgeStore {
  constructor({data,storageKey='nemu-learned-plans-v27'}={}) { if(!data) throw Error('Knowledge data is required'); this.data=data; this.storageKey=storageKey; this.learned=this.load(); this.validate(); }
  validate(){if(this.data.phases?.length!==10)throw Error('Exactly 10 phases are required');for(const p of this.data.phases){if(p.actionVerbs.length!==100||p.builtInExamples.length!==100||p.learnedPlanSeeds.length!==100)throw Error(`Phase ${p.phase} must contain 100 records per type`)}return true}
  load(){try{return JSON.parse(localStorage.getItem(this.storageKey)||'[]')}catch{return[]}}
  save(){localStorage.setItem(this.storageKey,JSON.stringify(this.learned))}
  counts(phase='all'){const ps=phase==='all'?this.data.phases:this.data.phases.filter(x=>x.phase===Number(phase));return{actionVerbs:ps.reduce((n,x)=>n+x.actionVerbs.length,0),builtInExamples:ps.reduce((n,x)=>n+x.builtInExamples.length,0),learnedPlanSeeds:ps.reduce((n,x)=>n+x.learnedPlanSeeds.length,0),locallyLearnedPlans:this.learned.filter(x=>phase==='all'||x.phase===Number(phase)).length,total:ps.reduce((n,x)=>n+x.counts.total,0)}}
  search(query,{phase='all',type='all',limit=50}={}){const q=String(query||'').toLowerCase(),rows=[];for(const p of this.data.phases){if(phase!=='all'&&p.phase!==Number(phase))continue;if(type==='all'||type==='verbs')rows.push(...p.actionVerbs);if(type==='all'||type==='examples')rows.push(...p.builtInExamples);if(type==='all'||type==='plans')rows.push(...p.learnedPlanSeeds)}if(type==='all'||type==='learned')rows.push(...this.learned);return rows.filter(x=>!q||JSON.stringify(x).toLowerCase().includes(q)).slice(0,Math.max(1,Math.min(500,limit)))}
  learnPlan(plan){const row={...plan,id:plan.id||crypto.randomUUID(),type:'locally_learned_plan',learned:true,source:'approved_task',createdAt:new Date().toISOString()};if(!row.title||!row.phase)throw Error('A learned plan requires title and phase');this.learned.unshift(row);this.save();return row}
  clearLearning(){this.learned=[];this.save()}
  export(){return{schemaVersion:1,exportedAt:new Date().toISOString(),builtIn:this.data,learnedPlans:this.learned}}
  import(payload){if(!Array.isArray(payload.learnedPlans))throw Error('Invalid learned-plan file');this.learned=[...new Map([...this.learned,...payload.learnedPlans].map(x=>[x.id,x])).values()];this.save();return this.counts()}
}
