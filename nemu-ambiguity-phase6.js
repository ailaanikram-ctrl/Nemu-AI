import { NemuCoreferenceEngine } from './nemu-coreference-phase4.js';

const VAGUE_OBJECTS=/\b(it|this|that|thing|stuff|issue|problem|request|item|document|file|report|update|ini|itu|benda|hal|isu|masalah|permintaan|dokumen|fail|laporan|kemas kini)\b/i;
const VAGUE_TIME=/\b(later|soon|sometime|next time|end of day|after lunch|before closing|kemudian|nanti|secepat mungkin|bila lapang|hujung hari|selepas makan|sebelum tutup)\b/i;
const VAGUE_ACTOR=/\b(someone|somebody|they|them|team|management|staff|seseorang|mereka|pasukan|pengurusan|kakitangan)\b/i;
const ALTERNATIVE=/\b(or|either|atau|sama ada)\b/i;
const HIGH_IMPACT=/\b(delete|cancel|pay|purchase|send|submit|publish|approve|reject|remove|padam|batal|bayar|beli|hantar|terbitkan|luluskan|tolak|buang)\b/i;

export class NemuAmbiguityEngine {
 constructor({coreference=new NemuCoreferenceEngine(),maxQuestions=2}={}){this.coreference=coreference;this.maxQuestions=maxQuestions}
 inspect(text,options={}){
  const parsed=this.coreference.resolve(text,options),issues=[];
  for(const u of parsed.unresolvedReferences)issues.push(issue('reference','high',`“${u.mention}” has no reliable reference.`,{mention:u.mention,candidates:u.candidates}));
  for(const a of parsed.actions){
   if(!a.resolvedObject||a.resolvedObject.length<2)issues.push(issue('missing_object','high',`The action “${a.verb}” has no clear object.`,{actionId:a.id,verb:a.verb}));
   else if(isVagueObject(a.resolvedObject))issues.push(issue('vague_object',/^(it|this|that|them|ini|itu)\b/i.test(a.resolvedObject.trim())?'high':'medium',`“${a.resolvedObject}” may be too vague to execute.`,{actionId:a.id,value:a.resolvedObject}));
   if(!a.resolvedActor&&VAGUE_ACTOR.test(a.text))issues.push(issue('actor','medium','The responsible person or role is unclear.',{actionId:a.id}));
  }
  if(VAGUE_ACTOR.test(text)&&!issues.some(x=>x.type==='actor'))issues.push(issue('actor','medium','The responsible person or role is unclear.',{}));
  if(VAGUE_TIME.test(text)&&!parsed.actions.some(x=>x.temporal&&/\d/.test(x.temporal)))issues.push(issue('time','medium','The timing is relative or imprecise.',{matched:text.match(VAGUE_TIME)?.[0]}));
  if(ALTERNATIVE.test(text))issues.push(issue('choice','medium','The instruction contains alternatives without a selected option.',{}));
  if(parsed.actions.length>1&&new Set(parsed.actions.map(x=>normalizeObject(x.resolvedObject||x.object))).size===parsed.actions.length&&/\b(and also|separately|unrelated|dan juga|berasingan)\b/i.test(text))issues.push(issue('grouping','medium','These actions may not belong to one major outcome.',{}));
  const highImpact=HIGH_IMPACT.test(text),risk=scoreRisk(issues,highImpact),questions=this.questions(issues,parsed).slice(0,options.maxQuestions||this.maxQuestions),readiness=issues.some(x=>x.severity==='high')?'needs_answer':issues.length?'review':'ready';
  return{...parsed,ambiguities:dedupe(issues),clarifyingQuestions:questions,risk,readiness,canProceed:readiness!=='needs_answer',assumptions:readiness==='review'?questions.map(q=>q.defaultAssumption).filter(Boolean):[]}
 }
 questions(issues,parsed){const out=[];for(const x of dedupe(issues).sort(prioritySort)){
  if(x.type==='reference')out.push(question(x,'reference',`What does “${x.data.mention}” refer to?`,optionsFromCandidates(x.data.candidates),null));
  if(x.type==='missing_object')out.push(question(x,'object',`What should Nemu ${x.data.verb}?`,[],null));
  if(x.type==='vague_object')out.push(question(x,'object',`Which ${x.data.value} do you mean?`,[],null));
  if(x.type==='actor')out.push(question(x,'actor','Who is responsible for this action?',actorOptions(parsed),null));
  if(x.type==='time')out.push(question(x,'time',`What exact date or time should replace “${x.data.matched}”?`,['Today','Tomorrow','Choose date and time'],'Leave unscheduled'));
  if(x.type==='choice')out.push(question(x,'choice','Which option should Nemu use?',extractAlternatives(parsed.source),null));
  if(x.type==='grouping')out.push(question(x,'grouping','Should these actions remain under one major task?',['Keep together','Create separate major tasks'],'Keep together'));
  }
  return out
 }
 applyAnswers(result,answers={}){const resolved=structuredClone(result);resolved.clarifyingQuestions=resolved.clarifyingQuestions.map(q=>({...q,answer:answers[q.id]??q.answer??null}));resolved.unanswered=resolved.clarifyingQuestions.filter(q=>!q.answer);resolved.readiness=resolved.unanswered.some(q=>q.required)?'needs_answer':'ready';resolved.canProceed=resolved.readiness==='ready';resolved.audit={answered:resolved.clarifyingQuestions.filter(q=>q.answer).map(q=>({id:q.id,answer:q.answer})),updatedAt:new Date().toISOString()};return resolved}
}
function isVagueObject(v){const x=String(v||'').trim().toLowerCase().replace(/^(?:the|a|an)\s+/,'');return /^(it|this|that|them|thing|stuff|issue|problem|request|item|document|file|report|update|ini|itu|benda|hal|isu|masalah|permintaan|dokumen|fail|laporan|kemas kini)(?:\s+(?:later|soon|nanti|kemudian))?$/.test(x)}
function issue(type,severity,message,data){return{id:`${type}-${hash(message)}`,type,severity,message,data}}
function question(issue,type,prompt,options,defaultAssumption){return{id:`q-${issue.id}`,ambiguityId:issue.id,type,prompt,options:[...new Set(options.filter(Boolean))].slice(0,5),allowOther:true,required:issue.severity==='high',defaultAssumption}}
function optionsFromCandidates(c=[]){return c.filter(x=>x.score>=20).map(x=>x.text)}function actorOptions(parsed){return [...new Set(parsed.mentions.filter(x=>x.role).map(x=>x.text))]}function extractAlternatives(text){const m=text.match(/([^.;]+?)\s+(?:or|atau)\s+([^.;]+)/i);return m?[m[1].trim(),m[2].trim()]:[]}
function scoreRisk(issues,highImpact){let score=issues.reduce((n,x)=>n+(x.severity==='high'?30:15),0)+(highImpact?20:0);return{score:Math.min(100,score),level:score>=60?'high':score>=30?'medium':'low',highImpact}}
function prioritySort(a,b){return weight(b.severity)-weight(a.severity)}function weight(v){return v==='high'?3:v==='medium'?2:1}function dedupe(rows){return [...new Map(rows.map(x=>[`${x.type}:${x.message}`,x])).values()]}function normalizeObject(v){return String(v||'').toLowerCase().replace(/\b(the|a|an|this|that|ini|itu)\b/g,'').trim()}function hash(v){let h=0;for(const c of v)h=(h*31+c.charCodeAt(0))>>>0;return h.toString(36)}
