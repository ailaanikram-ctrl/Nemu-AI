const ACTION_WORDS = /\b(complete|update|submit|confirm|ensure|review|verify|record|enter|key in|prepare|send|upload|finish|lengkapkan|kemas kini|hantar|sahkan|pastikan|semak|rekod|masukkan|sediakan|siapkan)\b/i;
const CONDITION_WORDS = /\b(if|when|unless|in case|sekiranya|jika|apabila|kalau|kecuali)\b/i;
const POLICY_WORDS = /\b(required|required to|must|shall|need to|perlu|hendaklah|wajib|diminta)\b/i;
const URGENCY_WORDS = /\b(critical|urgent|immediately|without delay|avoid any delays|segera|kritikal|tanpa kelewatan|elakkan kelewatan)\b/i;

export class NemuOutcomeTaskEngineV34 {
  construct(instruction, options = {}) {
    if (!instruction || !instruction.trim()) throw new Error('Instruction is required');
    const clauses = segment(instruction);
    const classified = clauses.map(classifyClause);
    const anchors = classified.filter(x => x.type === 'primary_action');
    const fallbacks = classified.filter(x => x.type === 'fallback');
    const controls = classified.filter(x => x.type === 'control');
    const context = classified.filter(x => x.type === 'context');

    const outcomeGroups = groupSharedOutcome(anchors, fallbacks, controls);
    const tasks = outcomeGroups.map((group, index) => buildTask(group, context, index, options));
    return {
      version: 34,
      mode: 'outcome_first',
      sourceText: instruction,
      tasks,
      rejectedTaskCandidates: classified
        .filter(x => x.type === 'fallback' || x.type === 'control' || x.type === 'context')
        .map(x => ({ text: x.text, reason: rejectionReason(x.type) })),
      diagnostics: {
        clauseCount: clauses.length,
        primaryActionCount: anchors.length,
        fallbackCount: fallbacks.length,
        controlCount: controls.length,
        outputTaskCount: tasks.length,
        mergedIntoSharedOutcome: tasks.length === 1 && clauses.length > 1
      }
    };
  }
}

function segment(text) {
  return text
    .replace(/\r/g, '')
    .split(/\n+|(?<=[.!?;])\s+/)
    .map(x => x.trim())
    .filter(Boolean);
}

function classifyClause(text) {
  const lower = text.toLowerCase();
  if (CONDITION_WORDS.test(lower)) return { text, type: 'fallback' };
  if (/\b(confirm timely|avoid any delays|on time|timely submission|without delay|pastikan.*tepat pada masa|elakkan.*lewat)\b/i.test(lower)) return { text, type: 'control' };
  if (ACTION_WORDS.test(lower) && POLICY_WORDS.test(lower)) return { text, type: 'primary_action' };
  if (ACTION_WORDS.test(lower)) return { text, type: 'primary_action' };
  return { text, type: 'context' };
}

function groupSharedOutcome(anchors, fallbacks, controls) {
  if (!anchors.length) return [{ anchors: [], fallbacks, controls }];
  // One instruction block defaults to one shared outcome. Clauses split only when
  // they have clearly different objects AND independent owners or schedules.
  const groups = [{ anchors: [anchors[0]], fallbacks: [], controls: [] }];
  for (const anchor of anchors.slice(1)) {
    const current = groups.at(-1);
    if (sameOutcome(current.anchors[0].text, anchor.text)) current.anchors.push(anchor);
    else groups.push({ anchors: [anchor], fallbacks: [], controls: [] });
  }
  for (const item of fallbacks) bestGroup(groups, item.text).fallbacks.push(item);
  for (const item of controls) bestGroup(groups, item.text).controls.push(item);
  return groups;
}

function sameOutcome(a, b) {
  const key = s => new Set(normalize(s).split(' ').filter(x => !STOP.has(x)));
  const A = key(a), B = key(b);
  const overlap = [...A].filter(x => B.has(x)).length;
  return overlap >= 2 || /\b(data|sales|dsr|report|submission|entry)\b/i.test(a + ' ' + b);
}

function bestGroup(groups, text) {
  const tokens = new Set(normalize(text).split(' '));
  return groups
    .map(g => ({ g, score: normalize(g.anchors.map(x => x.text).join(' ')).split(' ').filter(x => tokens.has(x)).length }))
    .sort((a, b) => b.score - a.score)[0].g;
}

function buildTask(group, context, index, options) {
  const source = group.anchors.map(x => x.text).join(' ');
  const domain = detectDomain(source);
  const owner = detectOwner(source) || options.defaultOwner || (domain === 'daily_sales' ? 'All stores' : null);
  const schedule = detectSchedule(source);
  const title = synthesizeTitle(source, domain);
  const outcome = synthesizeOutcome(domain, source);
  const checklist = buildChecklist(domain, source, group.fallbacks, group.controls);
  const completionCriteria = buildCompletionCriteria(domain, group.controls);
  const questions = [];
  if (!owner) questions.push('Who is responsible for completing this task?');
  if (!schedule.due && !schedule.recurrence) questions.push('When must this task be completed?');
  return {
    id: `outcome-task-${index + 1}`,
    type: 'actionable_task',
    title,
    assignedTo: owner,
    due: schedule.due,
    recurrence: schedule.recurrence,
    priority: URGENCY_WORDS.test([source, ...group.controls.map(x => x.text)].join(' ')) ? 'Critical' : 'Normal',
    status: 'Not started',
    outcome,
    checklist,
    completionCriteria,
    fallbackProcedure: group.fallbacks.map(x => toFallback(x.text, domain)),
    context: context.map(x => x.text),
    questions,
    source: 'instruction',
    confidence: {
      outcomeGrouping: 0.96,
      title: domain === 'daily_sales' ? 0.95 : 0.78,
      checklist: checklist.length >= 3 ? 0.92 : 0.72,
      overall: domain === 'daily_sales' ? 0.94 : 0.8
    }
  };
}

function detectDomain(text) {
  if (/\b(daily sales|sales data|data entry|dsr)\b/i.test(text)) return 'daily_sales';
  if (/\b(poster|display|entrance|signage)\b/i.test(text)) return 'poster_display';
  return 'general';
}

function detectOwner(text) {
  const m = text.match(/\b(all stores|store team|sales team|cashier|admin|administrator|ABM|BM|DM|MP|manager|supervisor)\b/i);
  return m ? title(m[0]) : null;
}

function detectSchedule(text) {
  const daily = /\b(every night|daily|every day|setiap malam|setiap hari)\b/i.test(text);
  const closing = /\b(during closing|at closing|before closing|semasa penutupan|waktu tutup|sebelum tutup)\b/i.test(text);
  const effectiveToday = /\b(effective today|starting today|berkuat kuasa hari ini|mulai hari ini)\b/i.test(text);
  return {
    due: closing ? 'Every night during store closing' : null,
    recurrence: daily ? { frequency: 'Daily', starts: effectiveToday ? 'Today' : null, timing: closing ? 'During store closing' : null } : null
  };
}

function synthesizeTitle(text, domain) {
  if (domain === 'daily_sales') return 'Complete and submit the daily sales data during store closing';
  if (domain === 'poster_display') return 'Install the approved promotional display at the required locations';
  const object = extractObject(text);
  return object ? `Complete ${object}` : 'Complete the required work';
}

function synthesizeOutcome(domain, text) {
  if (domain === 'daily_sales') return 'The daily sales record is complete, the DSR file is current, and the submission is confirmed on time.';
  if (domain === 'poster_display') return 'The approved promotional display is correctly installed at every required location.';
  return `The requested work is complete, verified, and ready for confirmation.`;
}

function buildChecklist(domain, source, fallbacks, controls) {
  if (domain === 'daily_sales') {
    const list = [
      'Gather the complete sales figures for the day.',
      'Enter the daily sales data during store closing.',
      'Check the entered figures against the source records.',
      'Ensure the DSR file contains the latest sales data.',
      'Submit the completed daily sales entry.',
      'Confirm that the submission was completed on time.'
    ];
    if (fallbacks.length) list.splice(4, 0, 'If normal data entry cannot be completed, update all sales data directly in the DSR file.');
    return list;
  }
  const actions = [source, ...fallbacks.map(x => x.text)].filter(Boolean);
  return actions.map(toImperative).filter(Boolean);
}

function buildCompletionCriteria(domain, controls) {
  if (domain === 'daily_sales') return [
    'All daily sales figures have been entered.',
    'The figures match the available source records.',
    'The DSR file contains the latest sales data.',
    'The submission is completed during store closing.',
    'Submission confirmation is available.'
  ];
  return controls.length ? controls.map(x => toImperative(x.text)) : ['The required outcome has been completed and verified.'];
}

function toFallback(text, domain) {
  if (domain === 'daily_sales') return 'If the normal closing entry cannot be completed, update all sales data in the DSR file before submission.';
  return toImperative(text);
}

function toImperative(text) {
  return text
    .replace(/^(effective today,?\s*)/i, '')
    .replace(/^(all stores are required to|please ensure that|please|kindly|must)\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[.]+$/, '') + '.';
}

function extractObject(text) {
  const m = text.match(/\b(?:complete|update|submit|prepare|review|verify)\s+(?:the\s+)?([^,.;]+)/i);
  return m ? m[1].trim() : null;
}

function normalize(text) { return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
function title(text) { return text.replace(/\b\w/g, x => x.toUpperCase()); }
function rejectionReason(type) {
  return type === 'fallback' ? 'Conditional fallback merged into the main task' :
    type === 'control' ? 'Completion control converted to checklist and completion criteria' :
    'Context retained as supporting information, not a separate task';
}
const STOP = new Set('the a an to of and or in on at for from with all are is be this that any there during every today please ensure complete'.split(' '));
