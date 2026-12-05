
export const Stage = Object.freeze({NORMALIZED:'normalized',SEGMENTED:'segmented',CLASSIFIED:'classified',EXTRACTED:'extracted',RETRIEVED:'retrieved',GROUPED:'grouped',CONSTRUCTED:'constructed',VALIDATED:'validated',LEARNED:'learned'});
export function envelope(input, options={}) {return {id:crypto.randomUUID(),version:35,input,language:options.language||'auto',stages:[],warnings:[],questions:[],evidence:[],tasks:[],meta:{startedAt:new Date().toISOString()}}}
export function stage(ctx,name,payload={}){ctx.stages.push({name,at:new Date().toISOString()});Object.assign(ctx,payload);return ctx}
export function assertContract(condition,message,details={}){if(!condition){const e=new Error(message);e.code='CONTRACT_VIOLATION';e.details=details;throw e}}
