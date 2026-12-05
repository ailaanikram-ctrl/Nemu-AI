import { NemuLanguageEngine as Phase1 } from './nemu-language-engine-phase1.js';

export class NemuGlossaryManager {
  constructor(storageKey='nemu-glossary-v2') {
    this.storageKey=storageKey;
    this.entries=this.load();
  }
  load(){try{return JSON.parse(localStorage.getItem(this.storageKey)||'[]')}catch{return[]}}
  save(){localStorage.setItem(this.storageKey,JSON.stringify(this.entries));return this.entries}
  normalize(entry){
    const e={
      id:entry.id||crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`,
      source:String(entry.source||'').trim(),
      target:String(entry.target||'').trim(),
      sourceLanguage:entry.sourceLanguage||'en',
      targetLanguage:entry.targetLanguage||'ms',
      domain:entry.domain||'general',
      caseSensitive:Boolean(entry.caseSensitive),
      preserve:Boolean(entry.preserve),
      notes:String(entry.notes||'').trim(),
      updatedAt:new Date().toISOString()
    };
    if(!e.source)throw Error('Source term is required');
    if(!e.preserve&&!e.target)throw Error('Target term is required');
    if(e.sourceLanguage===e.targetLanguage)throw Error('Source and target languages must differ');
    return e;
  }
  add(entry){const e=this.normalize(entry);const duplicate=this.entries.find(x=>x.source===e.source&&x.sourceLanguage===e.sourceLanguage&&x.targetLanguage===e.targetLanguage&&x.domain===e.domain);if(duplicate)throw Error('This glossary entry already exists');this.entries.unshift(e);this.save();return e}
  update(id,patch){const i=this.entries.findIndex(x=>x.id===id);if(i<0)throw Error('Glossary entry not found');this.entries[i]=this.normalize({...this.entries[i],...patch,id});this.save();return this.entries[i]}
  remove(id){this.entries=this.entries.filter(x=>x.id!==id);this.save()}
  list({sourceLanguage,targetLanguage,domain,query}={}){return this.entries.filter(x=>(!sourceLanguage||x.sourceLanguage===sourceLanguage)&&(!targetLanguage||x.targetLanguage===targetLanguage)&&(!domain||domain==='all'||x.domain===domain)&&(!query||(x.source+' '+x.target+' '+x.notes).toLowerCase().includes(query.toLowerCase())))}
  import(data,{replace=false}={}){const rows=Array.isArray(data)?data:data.entries;if(!Array.isArray(rows))throw Error('Invalid glossary format');const valid=rows.map(x=>this.normalize(x));if(replace)this.entries=[];for(const e of valid){const i=this.entries.findIndex(x=>x.source===e.source&&x.sourceLanguage===e.sourceLanguage&&x.targetLanguage===e.targetLanguage&&x.domain===e.domain);if(i>=0)this.entries[i]=e;else this.entries.push(e)}this.save();return{imported:valid.length,total:this.entries.length}}
  export(){return{version:2,exportedAt:new Date().toISOString(),entries:this.entries}}
  apply(text,{from,to,domain='general'}={}){
    const matches=this.list({sourceLanguage:from,targetLanguage:to}).filter(x=>x.domain==='general'||x.domain===domain).sort((a,b)=>b.source.length-a.source.length);
    let out=String(text),used=[];
    for(const e of matches){const flags=e.caseSensitive?'g':'gi',pattern=new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeRegex(e.source)})(?=$|[^\\p{L}\\p{N}_])`,flags+'u'),replacement=e.preserve?e.source:e.target;let hit=false;out=out.replace(pattern,(m,prefix)=>{hit=true;return prefix+replacement});if(hit)used.push(e.id)}
    return{text:out,used};
  }
  analyze(text,{targetLanguage='same',domain}={}){
    const base=Phase1.analyze(text,{targetLanguage:'same'}),to=targetLanguage==='same'?base.language:targetLanguage,resolvedDomain=domain||base.context.domain;
    const glossaryResult=this.apply(base.source,{from:base.language,to,domain:resolvedDomain});
    const translated=to===base.language?glossaryResult.text:Phase1.translate(glossaryResult.text,base.language,to);
    return{...base,targetLanguage:to,translated,glossary:{domain:resolvedDomain,usedEntryIds:glossaryResult.used,usedCount:glossaryResult.used.length,totalEntries:this.entries.length}};
  }
}
function escapeRegex(v){return String(v).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}
