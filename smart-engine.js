import {understandInstruction as localUnderstand} from './engine.js';
const REQUIRED=['title','summary','notes','checklist','dueAt','repeat','priority','confidence','needsReview'];
function validTask(t){return t&&typeof t==='object'&&REQUIRED.every(k=>k in t)&&typeof t.title==='string'&&Array.isArray(t.notes)&&Array.isArray(t.checklist)}
export async function understandSmart(text,options={}){
 const local=localUnderstand(text,options);
 if(!options.endpoint)return {...local,mode:'local'};
 try{
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),options.timeout||8000);
  const res=await fetch(options.endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text,locale:options.locale||'en-MY',timezone:options.timezone||'Asia/Kuala_Lumpur',localDraft:local}),signal:controller.signal});clearTimeout(timer);
  if(!res.ok)throw new Error('Interpreter service unavailable');const data=await res.json();
  if(!Array.isArray(data.tasks)||!data.tasks.every(validTask))throw new Error('Invalid interpreter response');
  return {...data,mode:'advanced'};
 }catch(error){return {...local,mode:'local-fallback',serviceError:error instanceof Error?error.message:String(error)}}
}
export const INTERPRETER_SCHEMA={tasks:[{title:'string',summary:'string',notes:['string'],checklist:['string'],dueAt:'ISO string|null',repeat:'string',priority:'High|Medium|Low',confidence:'0..1',needsReview:'boolean'}]};
