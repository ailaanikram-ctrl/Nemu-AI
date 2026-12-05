const ACTIONS={
  print:{ms:'cetak',kind:'preparation'},display:{ms:'pasang',kind:'delivery'},place:{ms:'pasang',kind:'delivery'},
  review:{ms:'semak',kind:'verification'},verify:{ms:'sahkan',kind:'verification'},submit:{ms:'hantar',kind:'delivery'},
  prepare:{ms:'sediakan',kind:'preparation'},notify:{ms:'maklumkan',kind:'communication'},update:{ms:'kemas kini',kind:'execution'},
  complete:{ms:'siapkan',kind:'execution'},count:{ms:'kira',kind:'verification'},approve:{ms:'luluskan',kind:'approval'}
};
const MAP={semak:'review',sahkan:'verify',hantar:'submit',sediakan:'prepare',cetak:'print',pasang:'display',papar:'display',letak:'place',naikkan:'display',maklumkan:'notify',kemas:'update',siapkan:'complete',kira:'count'};
export class NemuTaskConstructionEngineV33{
  constructor({reasoningEngine=null,clock=()=>new Date()}={}){this.reasoningEngine=reasoningEngine;this.clock=clock}
  construct(text,{language='ms'}={}){
    if(!text?.trim())throw Error('Text is required');
    const facts=this.extractFacts(text);
    const groups=this.groupByOutcome(facts);
    const tasks=groups.map((g,i)=>this.buildTask(g,i,language));
    return{version:33,sourceText:text,tasks,questions:tasks.flatMap(t=>t.questions),needsClarification:tasks.some(t=>t.questions.length),diagnostics:{statements:facts.statements.length,actionCount:facts.actions.length,outcomeGroups:groups.length}};
  }
  extractFacts(text){
    const normalized=clean(text),statements=splitStatements(text),actions=[];
    for(const s of statements){const n=clean(s);for(const [raw,canonical] of Object.entries(MAP))if(word(n,raw))actions.push({action:canonical,source:s,explicit:true});for(const canonical of Object.keys(ACTIONS))if(word(n,canonical)&&!actions.some(x=>x.source===s&&x.action===canonical))actions.push({action:canonical,source:s,explicit:true})}
    const actors=uniq([...text.matchAll(/\b(DM|BM|ABM|MP|manager|supervisor|administrator|admin|cashier|staff|team)\b/gi)].map(x=>x[0].toUpperCase()));
    const quantity=quantityOf(normalized),locations=extractLocations(text),deadline=extractDeadline(text),priority=/\b(urgent|segera|asap|critical|belum\s+(?:naik|siap|selesai))\b/i.test(text)?'High':'Normal';
    const object=extractObject(text),context=statements.filter(s=>isState(s)),conditions=statements.filter(s=>/\b(if|jika|when|apabila|unless|kecuali)\b/i.test(s));
    return{text,statements,actions,actors,quantity,locations,deadline,priority,object,context,conditions};
  }
  groupByOutcome(f){
    if(!f.actions.length)return[{...f,actions:[],outcomeAction:null}];
    const delivery=f.actions.filter(a=>ACTIONS[a.action]?.kind==='delivery'),outcomeAction=(delivery.at(-1)||f.actions.at(-1)).action;
    return[{...f,outcomeAction}];
  }
  buildTask(g,index,language){
    const actor=g.actors[0]||null,object=g.object||'item',qty=g.quantity,locations=g.locations;
    const title=buildTitle(g.outcomeAction,object,qty,locations,language);
    const outcome=buildOutcome(object,qty,locations,language);
    const checklist=buildChecklist(g,object,qty,locations,language);
    const criteria=buildCriteria(g,object,qty,locations,language);
    const questions=[];
    if(!actor)questions.push('Siapakah yang bertanggungjawab untuk task ini?');
    if(!g.outcomeAction)questions.push('Apakah hasil akhir yang perlu disiapkan?');
    if(!g.deadline)questions.push('Bilakah task ini perlu disiapkan?');
    return{id:`task-${index+1}`,type:'actionable_task',title,assignedTo:actor,due:g.deadline,priority:g.priority,status:'Not started',outcome,checklist,completionCriteria:criteria,dependencies:buildDependencies(checklist),context:g.context,questions,confidence:{title:score(!!g.outcomeAction,!!g.object),assignedTo:actor?.length?.valueOf()?0.98:0.25,due:g.deadline?0.9:0.25,outcome:score(!!g.outcomeAction,!!g.object,locations.length>0),checklist:checklist.length>=3?0.9:0.65,overall:score(!!g.outcomeAction,!!g.object,!!actor,!!g.deadline,checklist.length>=3)}}
  }
}
function clean(s){return String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}:]+/gu,' ').trim()}
function word(s,w){return new RegExp(`(^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?=\\s|$)`,'i').test(s)}
function splitStatements(s){return s.split(/\n+|(?<=[.!?;])\s+|\s+(?:kemudian|selepas itu|then|next)\s+/i).map(x=>x.trim()).filter(Boolean)}
function uniq(a){return[...new Set(a)]}
function quantityOf(s){const m=s.match(/\b(\d+|satu|dua|tiga|empat|lima|one|two|three|four|five)\s+(?:salinan|copies|copy|unit)?/i);if(!m)return null;return({satu:1,dua:2,tiga:3,empat:4,lima:5,one:1,two:2,three:3,four:4,five:5}[m[1]]||Number(m[1]))}
function extractLocations(s){const known=[...s.matchAll(/\b(Entrance|RA|cashier counter|kaunter juruwang|store room|stor|office|pejabat|entrance)\b/gi)].map(x=>titleCase(x[0]));const explicit=[...s.matchAll(/(?:di|dekat|at)\s+([A-Z][A-Za-z0-9_-]*(?:\s+[A-Z][A-Za-z0-9_-]*)?)/g)].map(x=>x[1]);return uniq([...known,...explicit])}
function extractDeadline(s){const tomorrow=/\b(esok|tomorrow)\b/i.test(s),beforeOpen=/\b(sebelum\s+(?:kedai\s+)?(?:dibuka|buka|opening)|before\s+(?:store\s+)?opening)\b/i.test(s),time=s.match(/\b(?:by|sebelum|before)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i)?.[1]||null;if(!tomorrow&&!beforeOpen&&!time)return null;return{date:tomorrow?'Esok':null,constraint:beforeOpen?'Sebelum kedai dibuka':time?`Sebelum ${time}`:null,display:[tomorrow?'Esok':null,beforeOpen?'sebelum kedai dibuka':time?`sebelum ${time}`:null].filter(Boolean).join(', ')} }
function extractObject(s){const patterns=[/\bposter\s+(?:promosi|promo|promotion(?:al)?)\b/i,/\b(?:promosi|promo|promotional)\s+poster\b/i,/\blaporan\s+jualan\b/i,/\bsales\s+report\b/i,/\bstock\s+record\b/i,/\brekod\s+stok\b/i];for(const p of patterns){const m=s.match(p);if(m)return normalizeObject(m[0])}const m=s.match(/(?:cetak|print|pasang|display|letak|place|semak|review|hantar|submit)\s+(?:\d+|satu|dua|tiga|two|three)?\s*(?:salinan|copies)?\s*(?:the)?\s*([^,.;]+?)(?=\s+(?:di|dekat|at|sebelum|before|esok|tomorrow)|[,.!;]|$)/i);return m?.[1]?.trim()||null}
function normalizeObject(x){return /poster/i.test(x)?'poster promosi':/laporan|report/i.test(x)?'laporan jualan':x.toLowerCase()}
function isState(s){return /\b(belum|masih|not yet|still|tiada|missing)\b/i.test(s)&&!/\b(tolong|sila|please|must|perlu)\b/i.test(s)}
function buildTitle(action,obj,qty,locs,lang){const verb=ACTIONS[action]?.ms||'Siapkan',q=qty?`${qty} salinan `:'',where=locs.length?` di ${joinMs(locs)}`:'';return `${cap(verb)} ${q}${obj}${where}`.replace(/\s+/g,' ').trim()}
function buildOutcome(obj,qty,locs){if(locs.length)return `${locs.length===2?'Kedua-dua':'Semua'} lokasi memaparkan ${obj} yang betul`;if(qty)return `${qty} unit ${obj} telah disiapkan dan disahkan`;return `${cap(obj)} telah disiapkan dan disahkan`}
function buildChecklist(g,obj,qty,locs){const out=[];const hasPrint=g.actions.some(x=>x.action==='print'),hasDisplay=g.actions.some(x=>['display','place'].includes(x.action));if(hasPrint||hasDisplay)out.push(`Dapatkan fail ${obj} yang diluluskan.`);if(hasPrint)out.push(`Cetak ${qty?numMs(qty)+' salinan':obj}.`);if(hasPrint)out.push('Semak kandungan, saiz dan kualiti cetakan.');if(hasDisplay&&locs.length)locs.forEach((l,i)=>out.push(`Pasang satu salinan di ${l}.`));else if(hasDisplay)out.push(`Pasang ${obj} di lokasi yang ditetapkan.`);if(hasDisplay&&locs.length)out.push(`Ambil gambar ${locs.length===2?'kedua-dua':'semua'} lokasi.`);out.push(`Tandakan task selesai selepas ${locs.length?'semua pemasangan':'hasil kerja'} disahkan.`);return uniq(out)}
function buildCriteria(g,obj,qty,locs){const c=[];locs.forEach(l=>c.push(`${cap(obj)} dipasang di ${l}`));if(qty)c.push(`Jumlah ${obj} yang digunakan ialah ${qty}`);c.push(`${cap(obj)} menggunakan bahan yang diluluskan`);if(locs.length)c.push('Bukti gambar tersedia');return uniq(c)}
function buildDependencies(list){const print=list.findIndex(x=>/^Cetak/i.test(x)),install=list.findIndex(x=>/^Pasang/i.test(x));return print>=0&&install>=0?[{step:list[install],dependsOn:list[print],type:'finish_to_start'}]:[]}
function joinMs(a){return a.length<2?a[0]||'':`${a.slice(0,-1).join(', ')} dan ${a.at(-1)}`}
function numMs(n){return({1:'satu',2:'dua',3:'tiga',4:'empat',5:'lima'}[n]||String(n))}
function titleCase(s){return s.toUpperCase()==='RA'?'RA':s.charAt(0).toUpperCase()+s.slice(1).toLowerCase()}
function cap(s){return s.charAt(0).toUpperCase()+s.slice(1)}
function score(...x){return Math.round((0.3+x.filter(Boolean).length/x.length*0.68)*100)/100}
