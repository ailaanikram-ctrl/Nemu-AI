export const makeContext=(input)=>({version:1,input,stages:[],clauses:[],subjectCandidates:[],majorSubject:null,tasks:[],ignored:[],warnings:[]});
export const addStage=(ctx,name)=>{ctx.stages.push({name,at:new Date().toISOString()});return ctx};
