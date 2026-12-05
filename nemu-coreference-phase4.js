import { NemuClauseEngine } from './nemu-clause-engine-phase3.js';

const PRONOUNS={
 actor:new Set(['he','she','they','him','her','them','his','their','dia','mereka','beliau','-nya']),
 object:new Set(['it','this','that','these','those','them','itself','this one','that one','ini','itu','tersebut','semua ini','kedua-duanya']),
 plural:new Set(['they','them','their','these','those','mereka','kedua-duanya'])
};
const ROLE_RE=/\b(DM|BM|ABM|MP|manager|staff|team|supplier|customer|pengurus|kakitangan|pasukan|pembekal|pelanggan)\b/gi;
const NOUN_PHRASE_RE=/\b(?:the|a|an|both|all|this|that|these|those|kedua-dua|semua|ini|itu)?\s*([A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z][A-Za-z0-9-]*){0,4})\b/g;
const STOP=new Set('the a an and or but then next also to for with from in on at by of is are was were be been being must should need needs please kindly yang dan atau tetapi kemudian serta untuk dengan daripada dalam pada oleh ialah adalah mesti perlu sila'.split(' '));

export class NemuCoreferenceEngine {
 constructor({clauseEngine=new NemuClauseEngine()}={}){this.clauseEngine=clauseEngine}
 mentionsFromText(text,sentenceIndex){
  const mentions=[];for(const m of text.matchAll(ROLE_RE))mentions.push(this.mention(m[0],sentenceIndex,m.index,'role',true));
  for(const m of text.matchAll(NOUN_PHRASE_RE)){const raw=m[0].trim(),words=raw.toLowerCase().split(/\s+/);if(words.every(x=>STOP.has(x))||raw.length<3||/^(after|before|when|if|unless|selepas|sebelum|apabila|jika)$/i.test(raw))continue;const isPronoun=[...PRONOUNS.actor,...PRONOUNS.object].includes(raw.toLowerCase());mentions.push(this.mention(raw,sentenceIndex,m.index,isPronoun?'pronoun':'nominal',false))}
  return uniqueMentions(mentions)
 }
 mention(text,sentenceIndex,start,type,role){const lower=text.toLowerCase(),plural=PRONOUNS.plural.has(lower)||/\b(and|dan|both|kedua-dua|all|semua|staff|team|pasukan|kakitangan)\b/i.test(text);return{id:`m${sentenceIndex+1}_${start}`,text,start,sentenceIndex,type,role,plural,head:headWord(text),normalized:normalizeMention(text)}}
 score(candidate,mention,history){
  let score=0,reasons=[];const distance=mention.sentenceIndex-candidate.sentenceIndex;if(distance<0)return{score:-Infinity,reasons:['future mention']};score+=Math.max(0,30-distance*8);reasons.push(`distance ${distance}`);
  if(mention.plural===candidate.plural){score+=18;reasons.push('number match')}else if(mention.plural){score-=22;reasons.push('number mismatch')}
  if(candidate.role){score+=14;reasons.push('role mention')}
  if(candidate.normalized===mention.normalized){score+=60;reasons.push('exact nominal match')}
  if(candidate.head===mention.head){score+=28;reasons.push('head match')}
  if(/^(it|this|that|ini|itu|tersebut)$/i.test(mention.text)&&candidate.role){score-=18;reasons.push('object pronoun avoids role')}
  if(/^(he|she|they|him|her|them|dia|mereka|beliau)$/i.test(mention.text)&&candidate.role){score+=24;reasons.push('actor pronoun favors role')}
  const repeated=history.filter(x=>x.antecedentId===candidate.id).length;if(repeated){score+=Math.min(15,repeated*5);reasons.push('discourse continuity')}
  return{score,reasons}
 }
 resolve(text,options={}){
  const parsed=this.clauseEngine.parse(text,options),mentions=parsed.sentences.flatMap((s,i)=>this.mentionsFromText(s,i)),links=[],unresolved=[];
  for(let i=0;i<mentions.length;i++){const m=mentions[i];if(m.type!=='pronoun'&&!/^(the|this|that|these|those|both|all|the same|ini|itu|tersebut|kedua-dua|semua)/i.test(m.text))continue;const candidates=mentions.slice(0,i).filter(x=>x.type!=='pronoun'),ranked=candidates.map(c=>({candidate:c,...this.score(c,m,links)})).sort((a,b)=>b.score-a.score),best=ranked[0],second=ranked[1];if(best&&best.score>=28&&(best.score-(second?.score??-Infinity)>=8||best.score>=70)){links.push({mentionId:m.id,mention:m.text,antecedentId:best.candidate.id,antecedent:best.candidate.text,confidence:confidence(best.score,second?.score),reasons:best.reasons})}else unresolved.push({mentionId:m.id,mention:m.text,sentenceIndex:m.sentenceIndex,candidates:ranked.slice(0,3).map(x=>({text:x.candidate.text,score:x.score}))})}
  const map=new Map(links.map(x=>[x.mentionId,x])),resolvedSentences=parsed.sentences.map((sentence,si)=>{const sentenceMentions=mentions.filter(x=>x.sentenceIndex===si).sort((a,b)=>b.start-a.start);let out=sentence;for(const m of sentenceMentions){const link=map.get(m.id);if(!link)continue;out=out.slice(0,m.start)+link.antecedent+out.slice(m.start+m.text.length)}return out});
  const enrichedActions=parsed.actions.map(a=>({...a,resolvedActor:this.resolveField(a.actor,mentions,links,a.id),resolvedObject:this.resolveField(a.object,mentions,links,a.id)}));
  return{...parsed,mentions,coreferenceLinks:links,unresolvedReferences:unresolved,resolvedText:resolvedSentences.join(' '),actions:enrichedActions,coreference:{mentionCount:mentions.length,resolvedCount:links.length,unresolvedCount:unresolved.length,coverage:mentions.length?round(links.length/mentions.filter(x=>x.type==='pronoun'||/^(the|this|that|ini|itu|tersebut)/i.test(x.text)).length||0):0},needsClarification:[...parsed.needsClarification,...unresolved.map(x=>`What does “${x.mention}” refer to?`)]}
 }
 resolveField(value,mentions,links){if(!value)return value;let out=value;for(const link of links){const mention=mentions.find(x=>x.id===link.mentionId);if(mention&&new RegExp(`\\b${escapeRegex(mention.text)}\\b`,'i').test(out))out=out.replace(new RegExp(`\\b${escapeRegex(mention.text)}\\b`,'gi'),link.antecedent)}return out}
}
function headWord(v){return normalizeMention(v).split(/\s+/).filter(Boolean).at(-1)||''}function normalizeMention(v){return String(v).toLowerCase().replace(/\b(the|a|an|both|all|this|that|these|those|kedua-dua|semua|ini|itu)\b/g,'').replace(/[^\p{L}\p{N}\s-]/gu,'').replace(/\s+/g,' ').trim()}function uniqueMentions(rows){const seen=new Set();return rows.filter(x=>{const k=`${x.sentenceIndex}:${x.start}:${x.text}`;if(seen.has(k))return false;seen.add(k);return true})}function confidence(score,second){const margin=score-(second??0);return Math.max(.35,Math.min(.98,round((score+margin)/140)))}function round(v){return Math.round(v*100)/100}function escapeRegex(v){return String(v).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}
