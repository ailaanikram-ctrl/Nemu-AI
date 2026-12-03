// Nemu's own wording about wellbeing must never diagnose, advise on medication, blame, or imply causation (blueprint 12.3, 12.6, 19).
// The fixed disclaimer is exempt because it is the one place causation is explicitly denied.
export const INSIGHT_DISCLAIMER = 'This is an observation, not a diagnosis. It does not show that one thing caused another.';
const RULES: [RegExp, string][] = [
  [/\b(diagnos\w*|disorder|syndrome|clinical\w*|you (have|are suffering from|seem to have))\b/i, 'diagnosis'],
  [/\b(depress(ed|ion)|bipolar|adhd|ptsd|anxiety disorder|burn-?out syndrome)\b/i, 'condition_label'],
  [/\b(start|stop|increase|decrease|skip|change|double|reduce)\b[^.]{0,30}\b(medication|medicine|dose|dosage|pills?|tablets?)\b/i, 'medication_advice'],
  [/\b(caused|causes|because of|due to|leads? to|made you|resulted in)\b/i, 'causation'],
  [/\b(failed|lazy|procrastinat\w*|pathetic|weak|should have|your fault|behind schedule)\b/i, 'judgment'],
  [/\b(productiv\w+ (shows|proves|means|indicates)|performance (rating|score)|rank(ing)? (employees|your team))\b/i, 'performance_or_health_claim'],
  [/\b(you are|you're) safe\b/i, 'safety_claim'],
];
export function findViolations(text: string): string[] {
  const t = text.split(INSIGHT_DISCLAIMER).join(' ');
  return RULES.filter(([re]) => re.test(t)).map(([, code]) => code);
}
export const isCalm = (text: string): boolean => findViolations(text).length === 0;
