import { stage } from './contracts.js';

const ACTION = /\b(complete|submit|send|prepare|review|check|buy|pay|book|call|email|update|finish|renew|collect|deliver|upload|print|sign|apply|attend|clean|repair|order|confirm|record|report|calculate|monitor|hantar|sediakan|semak|beli|bayar|tempah|hubungi|kemas kini|siapkan|perbaharui|ambil|muat naik|cetak|tandatangan|mohon|hadir|bersihkan|baiki|pesan|sahkan|rekod|lapor|kira|pantau)\b/i;
const COMMITMENT = /\b(must|need to|needs to|have to|required|should|required to|mesti|perlu|kena|hendaklah|wajib)\b/i;
const DEADLINE = /\b(today|tonight|tomorrow|by\s+\d|before|after|during closing|daily|every\s+(day|night|week|month)|hari ini|malam ini|esok|sebelum|selepas|setiap)\b/i;
const CONSEQUENCE = /\b(delay|late|penalty|blocked|cannot|can't|miss|expire|overdue|avoid|risk|lewat|denda|terlepas|tamat tempoh|elakkan|risiko)\b/i;
const CONTEXT_ONLY = /\b(remember that|note that|for your information|fyi|is open|is closed|closes at|opens at|ingat bahawa|untuk makluman|tutup pukul|buka pukul)\b/i;

export class TaskWorthinessEngine {
  run(ctx) {
    const decisions = [];
    const worthyGroups = [];
    const ignoredGroups = [];

    for (const group of ctx.outcomeGroups || []) {
      const decision = evaluate(group);
      decisions.push(decision);
      if (decision.decision === 'CREATE' || decision.decision === 'CLARIFY') worthyGroups.push(group);
      else ignoredGroups.push({ group, decision });
    }

    return stage(ctx, 'worthiness_assessed', {
      taskWorthiness: decisions,
      worthyOutcomeGroups: worthyGroups,
      ignoredOutcomeGroups: ignoredGroups
    });
  }
}

function evaluate(group) {
  const primary = (group.primary || []).map(x => x.text).join(' ').trim();
  const control = (group.control || []).map(x => x.text).join(' ');
  const fallback = (group.fallback || []).map(x => x.text).join(' ');
  const all = `${primary} ${control} ${fallback}`.trim();
  const reasons = [];
  let score = 0;

  if (ACTION.test(primary)) { score += 3; reasons.push('explicit_action'); }
  if (COMMITMENT.test(primary)) { score += 2; reasons.push('commitment'); }
  if (DEADLINE.test(all)) { score += 2; reasons.push('time_or_deadline'); }
  if (CONSEQUENCE.test(all)) { score += 2; reasons.push('consequence_of_inaction'); }
  if ((group.control || []).length) { score += 1; reasons.push('completion_control'); }
  if ((group.fallback || []).length) { score += 1; reasons.push('fallback_dependency'); }

  if (!primary) { score -= 5; reasons.push('no_primary_action'); }
  if (CONTEXT_ONLY.test(primary) && !ACTION.test(primary)) { score -= 5; reasons.push('context_not_task'); }

  let decision = 'IGNORE';
  if (score >= 3 && primary) decision = 'CREATE';
  else if (score >= 1 && primary) decision = 'CLARIFY';

  return {
    groupId: group.id,
    decision,
    score,
    reasons,
    source: primary
  };
}
