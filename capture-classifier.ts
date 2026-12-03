// Deterministic English + Malay classification. "Never convert every thought into a task" (blueprint 7).
import type { CandidateType } from './types.ts';

const REFLECT = /\b(worried|anxious|anxiety|scared|afraid|overwhelmed|risau|bimbang|takut|cemas)\b/i;
const FORGET = /\b(?:forget|forgetting|lupa|terlupa)\s+(to\s+|untuk\s+)?(?:my\s+|the\s+|saya\s+)?(.+?)[.!?]*$/i;
const WAITING = /^(?:i(?:'m| am)\s+)?(?:waiting\s+(?:for|on)|wait\s+for|tunggu)\s+(.+?)[.!?]*$/i;
const QUESTION = /\?\s*$|^(who|what|when|where|why|how|which|bila|apa|bagaimana|macam mana|siapa|kenapa|mengapa|di mana|berapa)\b/i;
const WELLBEING = /^(i\s+(feel|felt|slept|drank|ate|walked|exercised|am\s+(tired|sleepy|stressed))|i'm\s+(tired|stressed|sleepy)|saya\s+(rasa|tidur|minum)|rasa\s+(penat|letih|stres|sedih|gembira)|tidur\b|minum air)/i;
const TEAM = /^(team update|update for (the )?team|kemaskini pasukan)\b[:\s-]*/i;
const IDEA = /^(idea|maybe|what if|mungkin|cadangan)\b[:\s-]*/i;
const EVENT_WORDS = /\b(meeting|appointment|interview|class|lecture|call|dinner|lunch|mesyuarat|temu janji|temuduga|kelas|jumpa|bertemu)\b/i;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface Classification { type: CandidateType; waitingFor?: string; suggestedTitle?: string }
export function classify(text: string, o: { hasLink: boolean; hasExplicitTime: boolean; hasDate: boolean }): Classification {
  const t = text.trim();
  if (t.length < 2) return { type: 'unknown' };
  if (REFLECT.test(t)) {
    const f = FORGET.exec(t);
    // The worry itself is a private reflection. The commitment is only a SUGGESTION and needs confirmation.
    if (f) return { type: 'private_reflection', suggestedTitle: cap(f[1] ? f[2] : /^(lupa|terlupa)/i.test(f[0]) ? f[2] : `Prepare ${f[2]}`).slice(0, 120) };
    return { type: 'private_reflection' };
  }
  const w = WAITING.exec(t); if (w) return { type: 'waiting_item', waitingFor: w[1].slice(0, 200) };
  if (QUESTION.test(t)) return { type: 'question' };
  if (WELLBEING.test(t)) return { type: 'wellbeing_entry' };
  if (TEAM.test(t)) return { type: 'team_update' };
  if (IDEA.test(t)) return { type: 'idea' };
  if (o.hasLink && !o.hasDate && t.split(/\s+/).length <= 3) return { type: 'reference' };
  if (o.hasExplicitTime && EVENT_WORDS.test(t)) return { type: 'event' };
  return { type: 'commitment' };
}
