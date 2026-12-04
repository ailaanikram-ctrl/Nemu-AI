/*
 * Nemu Smart Task Interpreter v1.1
 * Focus: produce a clear Task + Task Brief + Due + Task Link from natural text.
 * AI/provider independent fallback for Nemu PWA.
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'nemu_tasks_v2';
  const DEFAULT_HOUR = 9;
  const pad = n => String(n).padStart(2, '0');
  const isoLocal = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  const clean = v => String(v || '').replace(/\s+/g, ' ').trim();
  const clone = x => JSON.parse(JSON.stringify(x));

  function safeUrl(raw) {
    if (!raw) return null;
    try { const u = new URL(raw); return ['https:','http:'].includes(u.protocol) ? u.href : null; }
    catch { return null; }
  }

  function urlsFrom(text) {
    return (text.match(/https?:\/\/[^\s<>()]+/gi) || [])
      .map(x => x.replace(/[.,;!?]+$/, '')).filter(safeUrl);
  }

  function parseClock(text) {
    const m = text.match(/\b(?:at|before|by)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
    if (!m) return null;
    let h = Number(m[1]), min = Number(m[2] || 0);
    if (h === 12) h = 0;
    if (m[3].toLowerCase() === 'pm') h += 12;
    return h < 24 && min < 60 ? {hour:h, minute:min, raw:clean(m[0])} : null;
  }

  function parseDue(text, now = new Date()) {
    const lower = text.toLowerCase();
    const d = new Date(now); d.setSeconds(0,0);
    const time = parseClock(text);
    let found=false, raw=null, precision='none';

    if (/\btoday\b/.test(lower)) { found=true; raw='today'; precision='day'; }
    else if (/\btomorrow\b/.test(lower)) { d.setDate(d.getDate()+1); found=true; raw='tomorrow'; precision='day'; }
    else {
      const days=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
      const idx=days.findIndex(x => new RegExp(`\\b${x}\\b`,'i').test(text));
      if (idx>=0) { let diff=(idx-d.getDay()+7)%7 || 7; d.setDate(d.getDate()+diff); found=true; raw=days[idx]; precision='day'; }
    }

    const date=text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (date) { d.setFullYear(+date[1],+date[2]-1,+date[3]); found=true; raw=date[0]; precision='day'; }

    if (time) { d.setHours(time.hour,time.minute,0,0); precision='exact'; raw=[raw,time.raw].filter(Boolean).join(' '); }
    else if (/\bmorning\b/i.test(text)) { d.setHours(9,0,0,0); precision='part_of_day'; raw=[raw,'morning'].filter(Boolean).join(' '); found=true; }
    else if (/\bafternoon\b/i.test(text)) { d.setHours(14,0,0,0); precision='part_of_day'; raw=[raw,'afternoon'].filter(Boolean).join(' '); found=true; }
    else if (/\bevening\b/i.test(text)) { d.setHours(18,0,0,0); precision='part_of_day'; raw=[raw,'evening'].filter(Boolean).join(' '); found=true; }
    else if (/\btonight\b|\bnight\b/i.test(text)) { d.setHours(20,0,0,0); precision='part_of_day'; raw=raw||'tonight'; found=true; }
    else if (found) d.setHours(DEFAULT_HOUR,0,0,0);

    return {due:(found||time)?isoLocal(d):null, rawDue:clean(raw), precision, inferredTime:Boolean(found&&!time&&precision==='day')};
  }

  function stripMeta(text, urls) {
    let s=text;
    urls.forEach(u => s=s.replace(u,' '));
    return clean(s
      .replace(/\b(?:please\s+)?(?:remind me|remember to|don't forget to|dont forget to|i need to|i have to|need to)\b/gi,' ')
      .replace(/\b(today|tonight|tomorrow|morning|afternoon|evening|night|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi,' ')
      .replace(/\b(?:at|before|by)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi,' ')
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g,' '));
  }

  // Separate the main action from instructions/context. This is the key Task Brief upgrade.
  function actionAndBrief(text, urls) {
    let source=clean(text);
    urls.forEach(u => source=source.replace(u,' '));
    source=clean(source);

    // Remove reminder/date language only for determining the action.
    const actionSource=stripMeta(source, []);

    // Strong brief markers: everything after one of these often explains HOW/WHAT ELSE is required.
    const marker=/\b(make sure|ensure|include|check that|so that|because|if|after|once|when|using|with|and report|and update|and send|and attach|and confirm|and compare)\b/i;
    const match=actionSource.match(marker);
    let action=actionSource, brief=null;
    if (match && match.index > 2) {
      action=clean(actionSource.slice(0,match.index).replace(/[,:;-]+$/,''));
      brief=clean(actionSource.slice(match.index));
    }

    // If the user gave multiple sentences, use later sentences as supporting instructions.
    const sentences=source.split(/[.!?]+/).map(clean).filter(Boolean);
    if (!brief && sentences.length>1) {
      const support=sentences.slice(1).map(s=>stripMeta(s,[])).filter(Boolean).join('. ');
      if (support && support.toLowerCase() !== action.toLowerCase()) brief=support;
    }

    // Keep title concise. Overflow becomes useful brief rather than a huge task title.
    const words=action.split(' ');
    if (words.length>14) {
      const overflow=words.slice(14).join(' ');
      action=words.slice(0,14).join(' ');
      brief=clean([overflow,brief].filter(Boolean).join('. '));
    }

    action=clean(action.replace(/^[-,:;]+|[-,:;]+$/g,''));
    if (action) action=action[0].toUpperCase()+action.slice(1);

    if (brief) {
      brief=clean(brief.replace(/^and\s+/i,'').replace(/^make sure\s+/i,'Make sure '));
      if (brief.length>500) brief=brief.slice(0,497).trim()+'...';
      if (brief && /[a-z0-9]$/i.test(brief)) brief+='.';
      brief=brief[0].toUpperCase()+brief.slice(1);
    }
    return {task:action||'Untitled task', taskBrief:brief||null};
  }

  function interpret(input, options={}) {
    const source=clean(input);
    if (!source) return {interpretation:'not_actionable',items:[],uncertainties:['Enter a task or note.'],sourceText:''};
    const urls=urlsFrom(source);
    const due=parseDue(source,options.now||new Date());
    const content=actionAndBrief(source,urls);
    const item={
      id:crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random().toString(16).slice(2)}`,
      type:options.type==='note'?'note':'task',
      task:content.task,
      taskBrief:content.taskBrief,
      due:options.type==='note'?null:due.due,
      rawDue:options.type==='note'?null:due.rawDue,
      duePrecision:options.type==='note'?'none':due.precision,
      taskLink:urls[0]||null,
      reminderEnabled:options.type!=='note'&&Boolean(due.due),
      status:'pending',createdAt:new Date().toISOString(),sourceText:source,confidence:0.9
    };
    const uncertainties=[];
    if (due.inferredTime) uncertainties.push('A date was detected without an exact time. Ask the user to choose a reminder time before scheduling a notification.');
    if (!due.due&&options.type!=='note') uncertainties.push('No due date was provided.');
    return {interpretation:'single_task',items:[item],uncertainties,sourceText:source};
  }

  function formatPreview(item) {
    return {Task:item.task,'Task Brief':item.taskBrief||'Not provided',Due:item.rawDue||item.due||'No due date','Task Link':item.taskLink||'Not provided'};
  }

  function load(){try{return JSON.parse(localStorage.getItem(STORAGE_KEY)||'[]')}catch{return[]}}
  function save(item){const list=load(),x=clone(item);if(!clean(x.task))throw new Error('Task title is required.');x.task=clean(x.task);x.taskBrief=clean(x.taskBrief)||null;x.taskLink=safeUrl(x.taskLink);list.unshift(x);localStorage.setItem(STORAGE_KEY,JSON.stringify(list));window.dispatchEvent(new CustomEvent('nemu:task-saved',{detail:clone(x)}));return x;}
  function update(id,patch){const list=load(),i=list.findIndex(x=>x.id===id);if(i<0)throw new Error('Task not found.');list[i]={...list[i],...clone(patch),updatedAt:new Date().toISOString()};if(patch.taskLink!==undefined)list[i].taskLink=safeUrl(patch.taskLink);localStorage.setItem(STORAGE_KEY,JSON.stringify(list));return clone(list[i]);}

  async function enableNotifications(){if(!('Notification'in window))return'unsupported';return Notification.requestPermission();}
  async function notify(item){if(!('serviceWorker'in navigator)||Notification.permission!=='granted')return false;const r=await navigator.serviceWorker.ready;await r.showNotification(item.task,{body:item.taskBrief||(item.rawDue?`Due ${item.rawDue}`:'Ready when you are.'),icon:'./icon.svg',badge:'./icon.svg',tag:`nemu-${item.id}`,data:{id:item.id,url:item.taskLink||'./'}});return true;}
  function improveNote(input){const body=clean(input);const first=body.split(/[.!?]/)[0];return{title:(first.split(' ').slice(0,8).join(' ')||'Untitled note'),body,tags:[...new Set((body.match(/#[\p{L}\p{N}_-]+/gu)||[]).map(x=>x.slice(1).toLowerCase()))],createdAt:new Date().toISOString()};}

  window.NemuSmartInput=Object.freeze({interpret,formatPreview,improveNote,load,save,update,enableNotifications,notify,version:'1.1.0'});
})();
