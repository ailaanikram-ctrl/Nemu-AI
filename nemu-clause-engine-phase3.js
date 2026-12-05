import { NemuLanguageEngine as Phase1 } from './nemu-language-engine-phase1.js';
import { NemuGlossaryManager } from './nemu-glossary-phase2.js';

const VERBS=[
 'follow up','kemas kini','muat naik','beri taklimat','take','submit','send','prepare','review','check','confirm','calculate','record','brief','display','call','buy','pay','book','print','laminate','explain','guide','train','approve','schedule','verify','install','create','draft','publish','open','collect','deliver','hantar','sediakan','semak','sahkan','kira','rekod','taklimat','pamer','hubungi','beli','bayar','tempah','cetak','lamina','terangkan','bimbing','latih','luluskan','jadualkan','pastikan','pasang','cipta','draf','terbitkan','buka','ambil','serah'
].sort((a,b)=>b.length-a.length);
const VERB_RE=new RegExp(`\\b(${VERBS.map(escapeRegex).join('|')})\\b`,'i');
const VERB_GLOBAL=new RegExp(`\\b(${VERBS.map(escapeRegex).join('|')})\\b`,'gi');
const CONDITIONS=[
 ['if','if'],['unless','unless'],['when','when'],['before','before'],['after','after'],['until','until'],['only if','only_if'],
 ['jika','if'],['sekiranya','if'],['kecuali','unless'],['apabila','when'],['sebelum','before'],['selepas','after'],['sehingga','until'],['hanya jika','only_if']
].sort((a,b)=>b[0].length-a[0].length);
const CONNECTORS=/\s*(?:;|\n|\.(?=\s|$))\s*/;

export class NemuClauseEngine {
 constructor({glossary=new NemuGlossaryManager()}={}){this.glossary=glossary}
 normalize(text){return String(text||'').replace(/\r/g,'').replace(/[‐‑‒–—−]/g,'-').replace(/\t+/g,' ').replace(/\n{3,}/g,'\n\n').trim()}
 segmentSentences(text){
  const normalized=this.normalize(text),out=[];let start=0,quote=null,depth=0;
  for(let i=0;i<normalized.length;i++){
   const c=normalized[i];if(c==='"'||c==="'"){quote=quote===c?null:quote||c}else if(!quote){if(c==='('||c==='[')depth++;if(c===')'||c===']')depth=Math.max(0,depth-1)}
   const boundary=!quote&&!depth&&(c==='\n'||(/[.!?]/.test(c)&&(/\s|$/.test(normalized[i+1]||''))));
   if(boundary){const v=normalized.slice(start,i+(c==='\n'?0:1)).trim();if(v)out.push(v.replace(/^[-*•\d.)\s]+/,''));start=i+1}
  }
  const tail=normalized.slice(start).trim();if(tail)out.push(tail.replace(/^[-*•\d.)\s]+/,''));return out
 }
 detectCondition(sentence){
  const lower=sentence.toLowerCase();for(const [phrase,type] of CONDITIONS){const re=new RegExp(`\\b${escapeRegex(phrase)}\\b`,'i'),m=lower.match(re);if(m){const index=m.index,rest=sentence.slice(index+m[0].length).trim(),split=rest.split(/,|\bthen\b|\bkemudian\b/i),condition=split[0].trim(),main=split.slice(1).join(' ').trim()||sentence.slice(0,index).trim();return{type,signal:m[0],condition,main}}}return null
 }
 verbPositions(text){return [...text.matchAll(VERB_GLOBAL)].map(m=>({index:m.index,verb:m[1],end:m.index+m[0].length}))}
 splitCoordinatedActions(sentence){
  const condition=this.detectCondition(sentence),working=(condition?.main||sentence).trim(),verbs=this.verbPositions(working);if(verbs.length<2)return[working];
  const starts=[verbs[0].index];for(let i=1;i<verbs.length;i++){
   const between=working.slice(verbs[i-1].end,verbs[i].index);
   if(/(?:,\s*|;\s*|\b(?:and|then|next|also|dan|kemudian|seterusnya|serta)\s+)$/i.test(between))starts.push(verbs[i].index)
  }
  if(starts.length<2)return[working];const pieces=[];for(let i=0;i<starts.length;i++){let p=working.slice(starts[i],starts[i+1]||working.length).replace(/^[,;\s]+|[,;\s]+$/g,'').trim();if(p)pieces.push(p)}return pieces
 }
 parseClause(text,{sentenceIndex=0,clauseIndex=0,condition=null}={}){
  const clean=text.replace(/^(?:and|then|next|also|dan|kemudian|seterusnya|serta)\s+/i,'').trim(),m=clean.match(VERB_RE),verb=m?.[1]||'',before=m?clean.slice(0,m.index).trim():'',after=m?clean.slice(m.index+m[0].length).trim():clean;
  const actor=before.replace(/\b(?:must|should|needs? to|perlu|mesti|hendaklah)\b/gi,'').trim();
  const temporal=extractTemporal(after),purpose=extractPurpose(after),object=after.replace(temporal.text||'','').replace(purpose.text||'','').replace(/^[,:;\s]+|[,:;\s]+$/g,'').trim();
  return{id:`s${sentenceIndex+1}c${clauseIndex+1}`,text:clean,verb:verb.toLowerCase(),actor,object,temporal:temporal.value,purpose:purpose.value,condition,actionable:Boolean(verb),confidence:verb?0.9:0.45}
 }
 parse(text,{targetLanguage='same',domain}={}){
  const base=this.glossary.analyze(text,{targetLanguage,domain}),sentences=this.segmentSentences(text),clauses=[];
  sentences.forEach((sentence,si)=>{const condition=this.detectCondition(sentence),parts=sentence.split(CONNECTORS).flatMap(x=>this.splitCoordinatedActions(x));parts.forEach((part,ci)=>clauses.push(this.parseClause(part,{sentenceIndex:si,clauseIndex:ci,condition}))) });
  const actions=clauses.filter(x=>x.actionable),context=clauses.filter(x=>!x.actionable),dependencies=[];
  actions.forEach((a,i)=>{if(!a.condition)return;if(['after','when'].includes(a.condition.type)&&i)dependencies.push({from:actions[i-1].id,to:a.id,type:'blocks'});if(a.condition.type==='before'&&i)dependencies.push({from:a.id,to:actions[i-1].id,type:'blocks'})});
  return{...base,sentences,clauses,actions,nonActionContext:context,dependencies,comprehension:{sentenceCount:sentences.length,clauseCount:clauses.length,actionCount:actions.length,actorCoverage:ratio(actions.filter(x=>x.actor).length,actions.length),objectCoverage:ratio(actions.filter(x=>x.object).length,actions.length),averageConfidence:actions.length?round(actions.reduce((n,x)=>n+x.confidence,0)/actions.length):0},needsClarification:[...base.needsClarification,...actions.filter(x=>!x.object).map(x=>`Missing object for: ${x.verb}`)]}
 }
}
function extractTemporal(v){const m=v.match(/\b(?:today|tomorrow|tonight|daily|weekly|monthly|at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|hari ini|esok|malam ini|harian|mingguan|bulanan|pukul\s+\d{1,2}(?::\d{2})?)\b/i);return{text:m?.[0]||'',value:m?.[0]||null}}
function extractPurpose(v){const m=v.match(/\b(?:to ensure|so that|in order to|untuk memastikan|supaya)\s+(.+)$/i);return{text:m?.[0]||'',value:m?.[1]?.trim()||null}}
function ratio(a,b){return b?round(a/b):0}function round(v){return Math.round(v*100)/100}function escapeRegex(v){return String(v).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}
