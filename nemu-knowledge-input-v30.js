export class NemuKnowledgeInput {
  constructor({data,storageKey='nemu-knowledge-input-v28'}={}){if(!data)throw Error('Knowledge input is required');this.data=data;this.storageKey=storageKey;this.imported=this.load();this.validate()}
  validate(){if(this.data.phases?.length!==30)throw Error('30 input batches are required');for(const b of this.data.phases){if(b.actionVerbs.length!==100||b.builtInExamples.length!==100||b.learnedPlans.length!==100)throw Error(`Batch ${b.phase} must contain 100 inputs for each type`)}return true}
  load(){try{return JSON.parse(localStorage.getItem(this.storageKey)||'{"actionVerbs":[],"builtInExamples":[],"learnedPlans":[]}')}catch{return{actionVerbs:[],builtInExamples:[],learnedPlans:[]}}}
  save(){localStorage.setItem(this.storageKey,JSON.stringify(this.imported))}
  counts(batch='all'){const rows=batch==='all'?this.data.phases:this.data.phases.filter(x=>x.phase===Number(batch));return{actionVerbs:rows.reduce((n,x)=>n+x.actionVerbs.length,0)+this.imported.actionVerbs.length,builtInExamples:rows.reduce((n,x)=>n+x.builtInExamples.length,0)+this.imported.builtInExamples.length,learnedPlans:rows.reduce((n,x)=>n+x.learnedPlans.length,0)+this.imported.learnedPlans.length}}
  records(type,batch='all'){const rows=batch==='all'?this.data.phases:this.data.phases.filter(x=>x.phase===Number(batch));const key={verbs:'actionVerbs',examples:'builtInExamples',plans:'learnedPlans'}[type]||type;return rows.flatMap(x=>x[key]||[]).concat(this.imported[key]||[])}
  import(payload){for(const key of ['actionVerbs','builtInExamples','learnedPlans'])if(Array.isArray(payload[key]))this.imported[key]=dedupe([...this.imported[key],...payload[key]]);this.save();return this.counts()}
  clearImported(){this.imported={actionVerbs:[],builtInExamples:[],learnedPlans:[]};this.save()}
  export(){return{exportedAt:new Date().toISOString(),actionVerbs:this.records('verbs'),builtInExamples:this.records('examples'),learnedPlans:this.records('plans')}}
}
function dedupe(rows){return [...new Map(rows.map((x,i)=>[x.id||JSON.stringify(x)||i,x])).values()]}
