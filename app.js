'use strict';
import { understand, toICS, nextOccurrence, VERSION } from './interpreter.js';
import { store } from './store.js';
import { t, setLanguage, getCurrentLanguage } from './i18n.js';
import { ICON } from './icons.js';
import { openCrop } from './crop.js';
import { loadSession, getSession, signIn, signUp, signOut, persistSession, pushSnapshot, pullSnapshot } from './supabase.js';
import { sendVerificationEmail } from './brevo.js';
import { autoBackup } from './autobackup.js';

loadSession();
const icon = (name, cls='') => `<span class="ic ${cls}">${ICON[name]||''}</span>`;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (v) => String(v??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let view='capture', preview=null, editingCountdown=null;

function toast(msg){const el=document.createElement('div');el.className='toast';el.setAttribute('role','status');el.textContent=msg;document.body.append(el);setTimeout(()=>el.remove(),2800);}
const fmt=(iso,lang)=>iso?new Date(iso).toLocaleString(lang==='en'?'en-US':'ms-MY',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'';
const fmtDate=(d,lang)=>d?new Date(d+'T00:00:00').toLocaleDateString(lang==='en'?'en-US':'ms-MY',{weekday:'short',day:'numeric',month:'short'}):'';
const whenOf=(task)=>{const l=getCurrentLanguage();return task.dueAt?fmt(task.dueAt,l):task.dueDate?fmtDate(task.dueDate,l):t('task_no_date');};
const RANK={Critical:0,High:1,Medium:2,Low:3};
const byPriority=(a,b)=>(RANK[a.priority]??9)-(RANK[b.priority]??9)||(Date.parse(a.dueAt||0)||9e15)-(Date.parse(b.dueAt||0)||9e15);
function daysBetween(d1,d2){return Math.ceil((new Date(d2)-new Date(d1))/86400000);}
const SAMPLES={
  sales:`Dear MPs,\nMoving forward, please submit the daily sales update at 2:00 PM, 6:00 PM and 10:00 PM (EOD).\nPlease refer to the Daily Sales Record.`
};

function renderPreview(){
  const box=$('#preview');
  if(!preview){box.innerHTML='';return;}
  if(!preview.tasks.length){box.innerHTML=`<div class="card empty">${esc(preview.warnings[0]||t('preview_no_action'))}</div>`;return;}
  const rOpts=['Does not repeat','Daily','Weekdays','Weekly','Monthly','Yearly'];
  const aOpts=[[0,t('settings_alarm_0')],[5,t('settings_alarm_5')],[15,t('settings_alarm_15')],[30,t('settings_alarm_30')],[60,t('settings_alarm_60')],[1440,t('settings_alarm_1440')]];
  box.innerHTML=`<div class="card"><div class="row between"><h2>${t('preview_found')} ${preview.tasks.length} ${t('preview_tasks')}</h2><span class="pill ${preview.needsReview?'warn':'ok'}">${preview.needsReview?t('preview_needs_review'):t('preview_ready')}</span></div><p class="muted">${t('preview_check')}</p>${preview.objective?`<div class="note"><b>${t('preview_objective')}</b> ${esc(preview.objective)}</div>`:''}${preview.warnings.length?`<div class="note warn"><b>${t('preview_no_guess')}</b><ul>${preview.warnings.map(w=>`<li>${esc(w)}</li>`).join('')}</ul></div>`:''}${preview.tasks.map((task,i)=>`<article class="item"><label class="pick"><input type="checkbox" data-pick="${i}" checked><span class="sr">${t('preview_include')}</span></label><div class="grow"><input class="edit" data-title="${i}" value="${esc(task.title)}"><div class="tags"><span class="badge ${task.priority.toLowerCase()}">${t('priority_'+task.priority.toLowerCase())}</span>${task.owner?`<span class="tag">${icon('user')} ${esc(task.owner)}</span>`:''}<span class="tag">${esc(whenOf(task))}</span>${task.repeat!=='Does not repeat'?`<span class="tag">${icon('repeat')}</span>`:''}</div>${task.brief?`<p class="brief">${esc(task.brief)}</p>`:''}${task.warnings.length?`<p class="flag">${task.warnings.map(esc).join(' ')}</p>`:''}<details><summary>${t('preview_source')}</summary><p class="muted">${esc(task.sourceText)}</p></details></div></article>`).join('')}<div class="fields"><label>${t('preview_bulk_due')}<input type="datetime-local" id="bulkDue"></label><label>${t('preview_bulk_repeat')}<select id="bulkRepeat">${rOpts.map(r=>`<option value="${r}" ${preview.tasks[0].repeat===r?'selected':''}>${r}</option>`).join('')}</select></label><label>${t('preview_bulk_alarm')}<select id="bulkAlarm">${aOpts.map(([v,l])=>`<option value="${v}" ${v===store.settings.alarmMinutes?'selected':''}>${l}</option>`).join('')}</select></label></div><p class="muted sm">${t('preview_bulk_note')}</p><div class="actions"><button class="btn ghost" id="cancelPreview">${t('preview_cancel')}</button><button class="btn primary" id="savePreview">${icon('check')} ${t('preview_save')}</button></div></div>`;
  $('#cancelPreview').onclick=()=>{preview=null;renderPreview();};
  $('#savePreview').onclick=savePreview;
}

function savePreview(){
  try {
    const bulkDueValue = $('#bulkDue').value;
    let bulkDue = null;

    if (bulkDueValue) {
      try {
        bulkDue = new Date(bulkDueValue).toISOString();
        console.log('[app.js] savePreview: bulkDue created:', bulkDue);
      } catch (dateError) {
        console.error('[app.js] savePreview: Date creation failed for bulkDue', dateError);
        toast(getCurrentLanguage()==='ms'?'Tarikh tidak sah.':'Invalid date.');
        return;
      }
    }

    const repeat=$('#bulkRepeat').value,alarmMinutes=Number($('#bulkAlarm').value);
    const chosen=preview.tasks.map((task,i)=>({task,i})).filter(({i})=>$(`[data-pick="${i}"]`)?.checked).map(({task,i})=>{
      const title=$(`[data-title="${i}"]`).value.trim()||task.title,dueAt=task.dueAt||bulkDue;
      return {...task,title,dueAt,dueDate:task.dueDate||(bulkDue?bulkDue.slice(0,10):null),repeat,alarmMinutes,dateOrigin:task.dueAt?task.dateOrigin:bulkDue?'confirmed':task.dateOrigin,warnings:dueAt?task.warnings.filter(w=>!/tarikh|masa|date|time/i.test(w)):task.warnings,checklistDone:[]};});
    if(!chosen.length){toast(getCurrentLanguage()==='ms'?'Pilih sekurang-kurangnya satu tugasan.':'Select at least one task.');return;}
    store.add(chosen);store.saveSettings({alarmMinutes});preview=null;$('#input').value='';renderPreview();switchView('tasks');toast(t('toast_saved'));
  } catch (error) {
    console.error('[app.js] savePreview failed:', error);
    console.error('[app.js] Error name:', error.name);
    console.error('[app.js] Error message:', error.message);
    console.error('[app.js] Error stack:', error.stack);
    toast(getCurrentLanguage()==='ms'?'Ralat menyimpan.':'Error saving.');
  }
}

function taskCard(task){
  const done=task.status==='done',overdue=!done&&task.dueAt&&Date.parse(task.dueAt)<Date.now();
  const checked=(task.checklistDone||[]).filter(Boolean).length;
  return `<article class="card task ${done?'done':''}"><div class="item"><label class="pick"><input type="checkbox" data-done="${task.id}" ${done?'checked':''}><span class="sr">${t('task_mark_done')}</span></label><div class="grow"><h3>${esc(task.title)}</h3><div class="tags"><span class="badge ${task.priority.toLowerCase()}">${t('priority_'+task.priority.toLowerCase())}</span><span class="tag ${overdue?'late':''}">${overdue?icon('alert')+' ':''} ${esc(whenOf(task))}</span>${task.owner?`<span class="tag">${icon('user')} ${esc(task.owner)}</span>`:''}${task.repeat!=='Does not repeat'?`<span class="tag">${icon('repeat')}</span>`:''}${task.checklist.length?`<span class="tag">${icon('check')} ${checked}/${task.checklist.length}</span>`:''}</div>${task.brief?`<p class="brief">${esc(task.brief)}</p>`:''}${task.warnings.length?`<p class="flag">${task.warnings.map(esc).join(' ')}</p>`:''}${task.checklist.length?`<ul class="check">${task.checklist.map((c,i)=>`<li><label><input type="checkbox" data-step="${task.id}" data-index="${i}" ${task.checklistDone?.[i]?'checked':''}>${esc(c)}</label></li>`).join('')}</ul>`:''}${task.sourceText?`<details><summary>${t('preview_source')}</summary><p class="muted">${esc(task.sourceText)}</p></details>`:''}<div class="actions sm">${task.dueAt?`<button class="btn ghost sm" data-ics="${task.id}">${icon('download')} ${t('task_download_ics')}</button>`:''}<button class="btn danger sm" data-del="${task.id}">${icon('trash')} ${t('task_delete')}</button></div></div></div></article>`;
}

function renderTasks(){
  const query=($('#search')?.value||'').toLowerCase(),filter=$('#filter')?.value||'open',all=store.tasks;
  const shown=all.filter(task=>filter==='all'?true:filter==='done'?task.status==='done':task.status!=='done').filter(task=>!query||`${task.title} ${task.brief||''} ${task.owner||''}`.toLowerCase().includes(query)).sort(byPriority);
  const open=all.filter(t=>t.status!=='done').length,today=all.filter(t=>t.dueDate&&t.status!=='done'&&t.dueDate===new Date().toISOString().slice(0,10)).length,overdue=all.filter(t=>t.status!=='done'&&t.dueAt&&Date.parse(t.dueAt)<Date.now()).length;
  $('#counts').innerHTML=['total','open','done','today','overdue'].map((k,i)=>`<div class="metric"><div class="metric-value">${[all.length,open,all.length-open,today,overdue][i]}</div><div class="metric-label">${t('metric_'+k)}</div></div>`).join('');
  $('#taskList').innerHTML=shown.length?shown.map(taskCard).join(''):`<div class="empty-state"><div class="empty-state-icon">${icon('tasks')}</div><h3>${filter==='done'?t('tasks_empty_done'):query?t('tasks_empty_search'):t('tasks_empty_open')}</h3></div>`;
  bindTaskEvents();
}

function bindTaskEvents(){
  $$('[data-done]').forEach(box=>{box.onchange=()=>{
    try {
      const id=box.dataset.done,task=store.tasks.find(t=>t.id===id);
      if(!task)return;
      if(box.checked&&task.repeat!=='Does not repeat'&&task.dueAt){
        console.log('[app.js] bindTaskEvents: Calculating next occurrence for task', id);
        const next=nextOccurrence(task.dueAt,task.repeat);
        if (!next) {
          console.error('[app.js] bindTaskEvents: nextOccurrence returned null');
          toast(getCurrentLanguage()==='ms'?'Ralat mengira tarikh seterusnya.':'Error calculating next date.');
          box.checked = false;
          return;
        }
        console.log('[app.js] bindTaskEvents: Next occurrence:', next);
        let lastCompletedAt;
        try {
          lastCompletedAt = new Date().toISOString();
        } catch (dateError) {
          console.error('[app.js] bindTaskEvents: Date creation failed', dateError);
          lastCompletedAt = null;
        }
        store.update(id,{status:'open',dueAt:next,dueDate:next.slice(0,10),checklistDone:[],lastCompletedAt});
        toast(getCurrentLanguage()==='ms'?'Siap. Dialih ke tarikh berikutnya.':'Done. Moved to next occurrence.');
      }else store.update(id,{status:box.checked?'done':'open'});
    } catch (error) {
      console.error('[app.js] bindTaskEvents data-done failed:', error);
      console.error('[app.js] Error name:', error.name);
      console.error('[app.js] Error message:', error.message);
      console.error('[app.js] Error stack:', error.stack);
      toast(getCurrentLanguage()==='ms'?'Ralat mengemaskini tugasan.':'Error updating task.');
    }
  };});
  $$('[data-step]').forEach(box=>{box.onchange=()=>{const task=store.tasks.find(t=>t.id===box.dataset.step);if(!task)return;const list=[...(task.checklistDone||[])];list[Number(box.dataset.index)]=box.checked;store.update(task.id,{checklistDone:list});};});
  $$('[data-ics]').forEach(btn=>{btn.onclick=()=>{const task=store.tasks.find(t=>t.id===btn.dataset.ics);if(!task)return;const ics=toICS(task,store.settings);if(!ics){toast(getCurrentLanguage()==='ms'?'Perlu tarikh dan masa.':'Needs date and time.');return;}const a=Object.assign(document.createElement('a'),{href:URL.createObjectURL(new Blob([ics],{type:'text/calendar'})),download:`${task.title.slice(0,30)}.ics`});a.click();URL.revokeObjectURL(a.href);};});
  $$('[data-del]').forEach(btn=>{btn.onclick=()=>{if(confirm(getCurrentLanguage()==='ms'?'Padam tugasan ini?':'Delete this task?')){store.remove(btn.dataset.del);toast(t('toast_deleted'));}};});
}

function renderToday(){
  const now=new Date(),today=now.toISOString().slice(0,10),all=store.tasks.filter(t=>t.status!=='done');
  const overdue=all.filter(t=>t.dueAt&&Date.parse(t.dueAt)<now).sort(byPriority),todayTasks=all.filter(t=>t.dueDate===today).sort(byPriority),upcoming=all.filter(t=>t.dueDate&&t.dueDate>today).sort(byPriority).slice(0,5);
  const lang=getCurrentLanguage();let html='';
  if(overdue.length)html+=`<div class="card group-overdue"><h3 class="group-title">${icon('alert')} ${lang==='ms'?'Lewat':'Overdue'} (${overdue.length})</h3>${overdue.slice(0,3).map(taskCard).join('')}</div>`;
  if(todayTasks.length)html+=`<h2 class="section-title">${t('today_next_action')}</h2>${todayTasks.map(taskCard).join('')}`;
  if(upcoming.length)html+=`<h2 class="section-title">${t('today_upcoming')}</h2>${upcoming.map(taskCard).join('')}`;
  if(!html)html=`<div class="empty-state"><div class="empty-state-icon">${icon('today')}</div><h3>${t('today_empty')}</h3></div>`;
  $('#todayList').innerHTML=html;bindTaskEvents();
}

const COUNTDOWN_GRADIENTS=['linear-gradient(135deg,#a78bfa 0%,#6ee7b7 100%)','linear-gradient(135deg,#8b5cf6 0%,#a78bfa 100%)','linear-gradient(135deg,#34d399 0%,#a78bfa 100%)','linear-gradient(135deg,#0a0812 0%,#8b5cf6 100%)','linear-gradient(135deg,#1a1628 0%,#34d399 100%)','linear-gradient(135deg,#c4b5fd 0%,#f0abfc 100%)','linear-gradient(135deg,#5b21b6 0%,#ec4899 100%)','linear-gradient(135deg,#fef3c7 0%,#a78bfa 100%)','linear-gradient(135deg,#0ea5e9 0%,#a78bfa 100%)','linear-gradient(135deg,#fb7185 0%,#8b5cf6 100%)','linear-gradient(135deg,#64748b 0%,#0a0812 100%)','linear-gradient(135deg,#6ee7b7 0%,#0a0812 100%)'];
const CAT_ICON={birthday:'cake',anniversary:'heart',deadline:'flag',holiday:'gift',event:'pin',other:'star'};
const SIZES=[{id:'s',label:'S'},{id:'m',label:'M'},{id:'l',label:'L'},{id:'xl',label:'XL'}];
const POSITIONS=[{id:'top-left',x:'0%',y:'0%'},{id:'top',x:'50%',y:'0%'},{id:'top-right',x:'100%',y:'0%'},{id:'left',x:'0%',y:'50%'},{id:'center',x:'50%',y:'50%'},{id:'right',x:'100%',y:'50%'},{id:'bottom-left',x:'0%',y:'100%'},{id:'bottom',x:'50%',y:'100%'},{id:'bottom-right',x:'100%',y:'100%'}];
function timeRemaining(dateStr){const d=new Date(dateStr+'T00:00:00')-new Date();return{days:Math.floor(d/86400000),hours:Math.floor((d%86400000)/3600000),minutes:Math.floor((d%3600000)/60000)};}

function renderCountdowns(){
  const countdowns=store.countdowns.slice().sort((a,b)=>daysBetween(new Date(),a.date)-daysBetween(new Date(),b.date));
  const lang=getCurrentLanguage();let html='';
  if(countdowns.length){
    html='<div class="cd-list">';
    html+=countdowns.map(cd=>{
      const{days,hours,minutes}=timeRemaining(cd.date),isToday=days===0,isOverdue=days<0,size=cd.size||'m';
      const dateStr=new Date(cd.date+'T00:00:00').toLocaleDateString(lang==='ms'?'ms-MY':'en-US',{day:'numeric',month:'short',year:'numeric'});
      let daysDisplay,timeDisplay='',cardClass=`size-${size} cd-size-${size}`;
      if(isToday){daysDisplay=lang==='ms'?'Hari Ini!':'Today!';cardClass+=' today';}
      else if(isOverdue){daysDisplay=`${Math.abs(days)} ${lang==='ms'?'hari lepas':'days ago'}`;cardClass+=' overdue';}
      else{daysDisplay=`${days} ${lang==='ms'?'hari':days===1?'day':'days'}`;if(size!=='s')timeDisplay=`${hours} ${lang==='ms'?'jam':'hrs'}, ${minutes} ${lang==='ms'?'minit':'min'}`;}
      const pos=POSITIONS.find(p=>p.id===(cd.photoPos||'center'))||POSITIONS[4];
      const bg=cd.photo?`<div class="cd-bg" style="background-image:url('${esc(cd.photo)}');background-position:${pos.x} ${pos.y};background-size:${cd.photoZoom||100}% auto"></div>`:`<div class="cd-gradient-bg" style="background:${cd.gradient||COUNTDOWN_GRADIENTS[0]}"></div>`;
      const catName=t('countdown_category_'+cd.category).replace(/^[^\s]+\s/,'');
      return `<div class="cd-card ${cardClass}" data-cd-id="${esc(cd.id)}">${bg}<div class="cd-overlay"></div><div class="cd-actions"><button type="button" class="cd-icon-btn" data-edit-cd="${esc(cd.id)}" aria-label="${esc(t('countdown_edit'))}">${icon('edit')}</button><button type="button" class="cd-icon-btn danger" data-del-cd="${esc(cd.id)}" aria-label="${esc(t('countdown_delete'))}">${icon('trash')}</button></div><div class="cd-content"><div><h3 class="cd-title">${esc(cd.title)}</h3><div class="cd-meta-badges">${cd.repeat?`<span class="cd-badge repeating">${icon('repeat')} ${lang==='ms'?'Berulang':'Repeating'}</span>`:''}<span class="cd-badge">${icon(CAT_ICON[cd.category]||'star')} ${esc(catName)}</span></div></div><div class="cd-bottom"><div class="cd-days">${daysDisplay}</div>${timeDisplay?`<div class="cd-time">${timeDisplay}</div>`:''}<div class="cd-date-text">${dateStr}${cd.repeat?(lang==='ms'?' · Setiap tahun':' · Every year'):''}</div></div></div></div>`;
    }).join('');
    html+='</div>';
  } else html=`<div class="empty-state"><div class="empty-state-icon">${icon('countdown')}</div><h3>${t('countdown_empty')}</h3></div>`;
  html+=`<button class="cd-add-btn" id="addCountdown">${icon('plus','ic-lg')} ${t('countdown_add')}</button>`;
  $('#countdownList').innerHTML=html;bindCountdownEvents();
}

function bindCountdownEvents(){
  $('#addCountdown')?.addEventListener('click',e=>{e.stopPropagation();editingCountdown=null;openCountdownModal(null);});
  $$('[data-edit-cd]').forEach(btn=>{btn.onclick=e=>{e.stopPropagation();const cd=store.countdowns.find(c=>c.id===btn.dataset.editCd);if(cd){editingCountdown=cd;openCountdownModal(cd);}};});
  $$('[data-del-cd]').forEach(btn=>{btn.onclick=e=>{e.stopPropagation();if(confirm(getCurrentLanguage()==='ms'?'Padam?':'Delete?')){store.removeCountdown(btn.dataset.delCd);toast(t('toast_deleted'));}};});
  $$('.cd-card').forEach(card=>{card.onclick=e=>{if(e.target.closest('.cd-actions'))return;const cd=store.countdowns.find(c=>c.id===card.dataset.cdId);if(cd){editingCountdown=cd;openCountdownModal(cd);}};});
}

let modalState={photo:null,gradient:null,category:'birthday',repeat:false,size:'m',photoPos:'center',photoZoom:100};

function openCountdownModal(cd){
  modalState={photo:cd?.photo||null,gradient:cd?.gradient||COUNTDOWN_GRADIENTS[0],category:cd?.category||'birthday',repeat:cd?.repeat||false,size:cd?.size||'m',photoPos:cd?.photoPos||'center',photoZoom:cd?.photoZoom||100};
  const lang=getCurrentLanguage(),categories=['birthday','anniversary','deadline','holiday','event','other'];
  const modal=document.createElement('div');modal.className='cd-modal';modal.id='cdModal';
  modal.innerHTML=`<div class="cd-form" id="cdFormInner"><div class="cd-form-header"><div><h2>${cd?t('countdown_edit'):t('countdown_add')}</h2><p class="cd-form-sub">${lang==='ms'?'Tetapkan tarikh istimewa anda':'Set up your important date'}</p></div><button type="button" class="cd-form-close" id="closeCdModal" aria-label="${lang==='ms'?'Tutup':'Close'}">${icon('close')}</button></div><div class="cd-preview" id="cdPreview"></div><label>${t('countdown_title_label')}<input type="text" id="cdTitle" value="${cd?esc(cd.title):''}" placeholder="${esc(t('countdown_title_placeholder'))}" autofocus></label><label>${t('countdown_date_label')}<input type="date" id="cdDate" value="${cd?esc(cd.date):''}"></label><label>${lang==='ms'?'Saiz kad':'Card size'}<div class="size-row">${SIZES.map(s=>`<button type="button" class="size-btn ${s.id===modalState.size?'selected':''}" data-size="${s.id}"><span class="size-preview"></span>${s.label}</button>`).join('')}</div></label><label>${lang==='ms'?'Foto latar':'Background photo'}<label class="photo-upload" for="cdPhoto">${icon('camera','ic-lg')}<div id="photoLabel">${modalState.photo?(lang==='ms'?'✓ Foto dipilih':'✓ Photo selected'):(lang==='ms'?'Tap untuk pilih foto':'Tap to choose photo')}</div><input type="file" id="cdPhoto" accept="image/*"></label></label><div id="photoTools" style="${modalState.photo?'':'display:none'}"><div class="photo-tools"><h4>${lang==='ms'?'Kedudukan':'Position'}</h4><div class="position-grid" id="posGrid">${POSITIONS.map(p=>`<button type="button" class="pos-btn ${p.id===(modalState.photoPos||'center')?'selected':''}" data-pos="${p.id}"><span class="dot"></span></button>`).join('')}</div><div class="zoom-row"><label>ZOOM</label><input type="range" id="zoomRange" min="100" max="250" step="5" value="${modalState.photoZoom}"><span id="zoomVal" class="zoom-val">${modalState.photoZoom}%</span></div><button type="button" class="btn ghost sm btn-block" id="removePhoto">${icon('trash')} ${lang==='ms'?'Buang foto':'Remove photo'}</button></div></div><label id="gradientLabel" style="${modalState.photo?'display:none':''}">${lang==='ms'?'Atau pilih warna':'Or choose a color'}<div class="gradient-grid" id="gradientGrid">${COUNTDOWN_GRADIENTS.map(g=>`<button type="button" class="gradient-btn ${g===modalState.gradient?'selected':''}" data-gradient="${esc(g)}" style="background:${g}"></button>`).join('')}</div></label><label>${t('countdown_category_label')}<div class="category-grid">${categories.map(cat=>`<button type="button" class="category-btn ${cat===modalState.category?'selected':''}" data-category="${cat}">${icon(CAT_ICON[cat])}<span>${esc(t('countdown_category_'+cat).replace(/^[^\s]+\s/,''))}</span></button>`).join('')}</div></label><div class="toggle-row"><div class="toggle-row-text"><span class="toggle-row-label" id="cdRepeatLabel">${t('countdown_repeat_label')}</span><span class="toggle-row-hint">${lang==='ms'?'Sambung setiap tahun':'Repeat every year'}</span></div><button type="button" class="toggle-switch ${modalState.repeat?'on':''}" id="cdRepeatToggle" role="switch" aria-checked="${modalState.repeat}" aria-labelledby="cdRepeatLabel"></button></div><div class="cd-form-actions"><button class="btn ghost" id="cancelCdModal">${t('countdown_cancel')}</button><button class="btn primary" id="saveCdModal">${icon('check')} ${t('countdown_save')}</button></div></div>`;
  document.body.appendChild(modal);$('#cdFormInner').onclick=e=>e.stopPropagation();modal.onclick=closeCountdownModal;
  const updatePreview=()=>{
    const title=$('#cdTitle').value||(lang==='ms'?'Hari Jadi Isteri':'Wife Birthday'),date=$('#cdDate').value;
    let daysDisplay='81',timeDisplay='9 hrs, 2 min';
    if(date){const{days,hours,minutes}=timeRemaining(date);if(days===0){daysDisplay=lang==='ms'?'Hari Ini!':'Today!';timeDisplay='';}else if(days<0){daysDisplay=`${Math.abs(days)} ${lang==='ms'?'hari lepas':'days ago'}`;timeDisplay='';}else{daysDisplay=`${days} ${lang==='ms'?'hari':'days'}`;timeDisplay=`${hours} ${lang==='ms'?'jam':'hrs'}, ${minutes} ${lang==='ms'?'minit':'min'}`;}}
    const pos=POSITIONS.find(p=>p.id===modalState.photoPos)||POSITIONS[4];
    const bgHtml=modalState.photo?`<div class="cd-bg" style="background-image:url('${modalState.photo}');background-position:${pos.x} ${pos.y};background-size:${modalState.photoZoom}% auto"></div>`:`<div class="cd-gradient-bg" style="background:${modalState.gradient}"></div>`;
    $('#cdPreview').innerHTML=`${bgHtml}<div class="cd-overlay"></div><div class="cd-content"><div><h3 class="cd-title">${esc(title)}</h3><div class="cd-meta-badges">${modalState.repeat?`<span class="cd-badge repeating">${icon('repeat')} ${lang==='ms'?'Berulang':'Repeating'}</span>`:''}<span class="cd-badge">${icon(CAT_ICON[modalState.category])} ${esc(t('countdown_category_'+modalState.category).replace(/^[^\s]+\s/,''))}</span></div></div><div class="cd-bottom"><div class="cd-days">${daysDisplay}</div>${timeDisplay?`<div class="cd-time">${timeDisplay}</div>`:''}</div></div>`;
  };
  updatePreview();$('#cdTitle').addEventListener('input',updatePreview);$('#cdDate').addEventListener('change',updatePreview);
  $('#cdPhoto').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;if(file.size>5*1024*1024){toast(lang==='ms'?'Foto terlalu besar. Max 5MB.':'Photo too large. Max 5MB.');return;}const prevEl=$('#cdPreview'),ratio=(prevEl?.clientWidth||16)/(prevEl?.clientHeight||9);const cropped=await openCrop(file,ratio);if(!cropped)return;modalState.photo=cropped;$('#photoLabel').textContent=lang==='ms'?'✓ Foto dipilih':'✓ Photo selected';$('#photoTools').style.display='';$('#gradientLabel').style.display='none';updatePreview();});
  $('#removePhoto').onclick=()=>{modalState.photo=null;$('#photoLabel').textContent=lang==='ms'?'Tap untuk pilih foto':'Tap to choose photo';$('#photoTools').style.display='none';$('#gradientLabel').style.display='';$('#cdPhoto').value='';updatePreview();};
  $$('#posGrid .pos-btn').forEach(btn=>{btn.onclick=()=>{modalState.photoPos=btn.dataset.pos;$$('#posGrid .pos-btn').forEach(b=>b.classList.remove('selected'));btn.classList.add('selected');updatePreview();};});
  $('#zoomRange').addEventListener('input',e=>{modalState.photoZoom=Number(e.target.value);$('#zoomVal').textContent=`${modalState.photoZoom}%`;updatePreview();});
  $$('#gradientGrid .gradient-btn').forEach(btn=>{btn.onclick=()=>{modalState.gradient=btn.dataset.gradient;$$('#gradientGrid .gradient-btn').forEach(b=>b.classList.remove('selected'));btn.classList.add('selected');updatePreview();};});
  $$('.size-btn').forEach(btn=>{btn.onclick=()=>{modalState.size=btn.dataset.size;$$('.size-btn').forEach(b=>b.classList.remove('selected'));btn.classList.add('selected');};});
  $$('.category-btn').forEach(btn=>{btn.onclick=()=>{modalState.category=btn.dataset.category;$$('.category-btn').forEach(b=>b.classList.remove('selected'));btn.classList.add('selected');updatePreview();};});
  $('#cdRepeatToggle').onclick=()=>{modalState.repeat=!modalState.repeat;const sw=$('#cdRepeatToggle');sw.classList.toggle('on',modalState.repeat);sw.setAttribute('aria-checked',String(modalState.repeat));updatePreview();};
  $('#closeCdModal').onclick=closeCountdownModal;$('#cancelCdModal').onclick=closeCountdownModal;$('#saveCdModal').onclick=saveCountdownForm;
}

function closeCountdownModal(){const m=$('#cdModal');if(m)m.remove();editingCountdown=null;}
function saveCountdownForm(){
  const title=$('#cdTitle').value.trim(),date=$('#cdDate').value;
  if(!title||!date){toast(getCurrentLanguage()==='ms'?'Sila isi tajuk dan tarikh.':'Please fill in title and date.');return;}
  const data={title,date,category:modalState.category,repeat:modalState.repeat,size:modalState.size,photo:modalState.photo||null,photoPos:modalState.photoPos,photoZoom:modalState.photoZoom,gradient:modalState.photo?null:modalState.gradient};
  const wasEditing=editingCountdown;closeCountdownModal();
  if(wasEditing)store.updateCountdown(wasEditing.id,data);else store.addCountdown(data);
  renderCountdowns();toast(t('toast_saved'));
}

function renderSettings(){
  const s=store.settings,lang=getCurrentLanguage();
  $('#settingsBody').innerHTML=`<div class="settings-section"><h3>${lang==='ms'?'Keutamaan':'Preferences'}</h3><div class="settings-group"><div class="settings-row"><div class="settings-row-left"><div class="settings-row-icon">${icon('globe')}</div><div class="settings-row-text"><p class="settings-row-title">${t('settings_language')}</p><p class="settings-row-sub">${lang==='ms'?'Bahasa antara muka':'Interface language'}</p></div></div><div class="settings-row-right"><select id="langSelect"><option value="ms" ${s.language==='ms'?'selected':''}>Bahasa Melayu</option><option value="en" ${s.language==='en'?'selected':''}>English</option></select></div></div><div class="settings-row"><div class="settings-row-left"><div class="settings-row-icon">${icon('moon')}</div><div class="settings-row-text"><p class="settings-row-title">${t('settings_theme')}</p><p class="settings-row-sub">${lang==='ms'?'Rupa aplikasi':'App appearance'}</p></div></div><div class="settings-row-right"><select id="themeSelect"><option value="auto" ${s.theme==='auto'?'selected':''}>${lang==='ms'?'Automatik':'Auto'}</option><option value="light" ${s.theme==='light'?'selected':''}>${lang==='ms'?'Cerah':'Light'}</option><option value="dark" ${s.theme==='dark'?'selected':''}>${lang==='ms'?'Gelap':'Dark'}</option></select></div></div><div class="settings-row"><div class="settings-row-left"><div class="settings-row-icon">${icon('user')}</div><div class="settings-row-text"><p class="settings-row-title">${t('settings_name')}</p><p class="settings-row-sub">${lang==='ms'?'Untuk sapaan':'For greetings'}</p></div></div><div class="settings-row-right"><input type="text" id="nameInput" value="${esc(s.name||'')}" placeholder="${t('settings_name_placeholder')}"></div></div></div></div><div class="settings-section"><h3>Data</h3><div class="settings-group"><div class="settings-row" id="autoBackupRow"><div class="settings-row-left"><div class="settings-row-icon ok">${icon('repeat')}</div><div class="settings-row-text"><p class="settings-row-title">${t('settings_autobackup')} <span class="pill" id="abPill"></span></p><p class="settings-row-sub" id="abSub"></p></div></div><div class="settings-row-right"><button type="button" class="btn ghost sm" id="downloadBackupBtn">${icon('download')} ${t('settings_autobackup_download')}</button></div></div><div class="settings-row is-action" role="button" tabindex="0" id="backupRow"><div class="settings-row-left"><div class="settings-row-icon">${icon('download')}</div><div class="settings-row-text"><p class="settings-row-title">${t('settings_backup')}</p><p class="settings-row-sub">${lang==='ms'?'Muat turun fail .json':'Download .json file'}</p></div></div></div><div class="settings-row is-action" role="button" tabindex="0" id="restoreRow"><div class="settings-row-left"><div class="settings-row-icon">${icon('upload')}</div><div class="settings-row-text"><p class="settings-row-title">${t('settings_restore')}</p><p class="settings-row-sub">${lang==='ms'?'Pulihkan dari sandaran':'Restore from backup'}</p></div></div></div><div class="settings-row is-action" role="button" tabindex="0" id="clearDoneRow"><div class="settings-row-left"><div class="settings-row-icon danger">${icon('trash')}</div><div class="settings-row-text"><p class="settings-row-title danger">${t('settings_clear_done')}</p></div></div></div><input type="file" id="restoreFile" accept=".json" style="display:none"></div></div><div class="settings-section"><h3>${lang==='ms'?'Sync Supabase':'Supabase Sync'}</h3><div class="settings-group">${getSession()?`<div class="settings-row"><div class="settings-row-left"><div class="settings-row-icon ok">${icon('database')}</div><div class="settings-row-text"><p class="settings-row-title">${getSession().user?.email||'Logged in'}</p><p class="settings-row-sub">${lang==='ms'?'Disambungkan':'Connected'}</p></div></div></div><div class="settings-row is-action" role="button" tabindex="0" id="pushRow"><div class="settings-row-left"><div class="settings-row-icon">${icon('upload')}</div><div class="settings-row-text"><p class="settings-row-title">${lang==='ms'?'Tolak ke Supabase':'Push to Supabase'}</p><p class="settings-row-sub">${lang==='ms'?'Simpan data ke awan':'Save data to cloud'}</p></div></div></div><div class="settings-row is-action" role="button" tabindex="0" id="pullRow"><div class="settings-row-left"><div class="settings-row-icon">${icon('download')}</div><div class="settings-row-text"><p class="settings-row-title">${lang==='ms'?'Tarik dari Supabase':'Pull from Supabase'}</p><p class="settings-row-sub">${lang==='ms'?'Muatkan data dari awan':'Load data from cloud'}</p></div></div></div><div class="settings-row is-action" role="button" tabindex="0" id="signOutRow"><div class="settings-row-left"><div class="settings-row-icon danger">${icon('close')}</div><div class="settings-row-text"><p class="settings-row-title danger">${lang==='ms'?'Log Keluar':'Sign Out'}</p></div></div></div>`:`<div class="settings-row"><div class="settings-row-left settings-signin"><div class="settings-row-text"><p class="settings-row-title">${lang==='ms'?'Log masuk untuk sync':'Sign in to sync'}</p><p class="settings-row-sub">${lang==='ms'?'Simpan data merentas peranti':'Save data across devices'}</p></div><input type="email" id="sbEmail" placeholder="email@example.com" autocomplete="email" aria-label="Email"><input type="password" id="sbPass" placeholder="${lang==='ms'?'Kata laluan':'Password'}" autocomplete="current-password" aria-label="${lang==='ms'?'Kata laluan':'Password'}"><div class="settings-signin-actions"><button type="button" class="btn primary sm" id="sbSignIn">${lang==='ms'?'Log Masuk':'Sign In'}</button><button type="button" class="btn ghost sm" id="sbSignUp">${lang==='ms'?'Daftar':'Sign Up'}</button></div></div></div>`}</div></div><div class="settings-section"><h3>${lang==='ms'?'Tentang':'About'}</h3><div class="settings-group"><div class="settings-row"><div class="settings-row-left"><div class="settings-row-icon">${icon('info')}</div><div class="settings-row-text"><p class="settings-row-title">${t('settings_version')}</p><p class="settings-row-sub">Nemu ${VERSION}</p></div></div></div><div class="settings-row"><div class="settings-row-left"><div class="settings-row-icon">${icon('database')}</div><div class="settings-row-text"><p class="settings-row-title">${lang==='ms'?'Privasi':'Privacy'}</p><p class="settings-row-sub">${t('settings_privacy')}</p></div></div></div></div></div>`;
  bindSettingsEvents();
}

function paintAutoBackup(){
  const pill=$('#abPill'),sub=$('#abSub');if(!pill||!sub)return;
  const st=autoBackup.getStatus();
  pill.className=`pill ${st.isRunning?'ok':'off'}`;
  pill.textContent=st.isRunning?t('settings_autobackup_on'):t('settings_autobackup_off');
  sub.textContent=st.full?t('settings_autobackup_full'):t('settings_autobackup_sub').replace('{n}',st.backupCount);
}

function bindSettingsEvents(){
  const lang=getCurrentLanguage();
  $('#langSelect')?.addEventListener('change',e=>{setLanguage(e.target.value);store.saveSettings({language:e.target.value});refreshUI();});
  $('#themeSelect')?.addEventListener('change',e=>{store.saveSettings({theme:e.target.value});applyTheme(e.target.value);});
  $('#nameInput')?.addEventListener('blur',e=>store.saveSettings({name:e.target.value.trim()}));
  $('#backupRow')?.addEventListener('click',()=>{
    try {
      let filename;
      try {
        filename = `nemu-backup-${new Date().toISOString().slice(0,10)}.json`;
      } catch (dateError) {
        console.error('[app.js] backup: Date creation failed', dateError);
        filename = `nemu-backup-${Date.now()}.json`;
      }

      const a=Object.assign(document.createElement('a'),{
        href:URL.createObjectURL(new Blob([JSON.stringify(store.snapshot(),null,2)],{type:'application/json'})),
        download:filename
      });
      a.click();
      URL.revokeObjectURL(a.href);
      toast(t('toast_backup_downloaded'));
    } catch (error) {
      console.error('[app.js] backup failed:', error);
      console.error('[app.js] Error name:', error.name);
      console.error('[app.js] Error message:', error.message);
      console.error('[app.js] Error stack:', error.stack);
      toast(getCurrentLanguage()==='ms'?'Ralat membuat sandaran.':'Error creating backup.');
    }
  });
  $('#restoreRow')?.addEventListener('click',()=>$('#restoreFile').click());
  $('#restoreFile')?.addEventListener('change',e=>{const file=e.target.files[0];if(!file)return;const reader=new FileReader();reader.onload=evt=>{try{store.replaceAll(JSON.parse(evt.target.result));toast(t('toast_restored'));refreshUI();}catch{toast(t('toast_error'));}};reader.readAsText(file);});
  $('#clearDoneRow')?.addEventListener('click',()=>{if(confirm(lang==='ms'?'Padam semua tugasan siap?':'Clear all completed tasks?')){store.clearDone();toast(t('toast_cleared'));}});
  paintAutoBackup();
  $('#downloadBackupBtn')?.addEventListener('click',()=>{try{autoBackup.downloadBackup();toast(t('toast_backup_downloaded'));}catch(error){console.error('[app.js] auto-backup download failed:',error);toast(t('toast_error'));}});
  $$('#settingsBody .settings-row[role="button"]').forEach(row=>row.addEventListener('keydown',e=>{if(e.target===row&&(e.key==='Enter'||e.key===' ')){e.preventDefault();row.click();}}));
  const pullOnLogin=async()=>{
    try {
      console.log('[app.js] pullOnLogin: Starting');
      const row=await pullSnapshot();
      console.log('[app.js] pullOnLogin: pullSnapshot returned', row ? 'data' : 'null');
      if(row?.data){
        console.log('[app.js] pullOnLogin: Calling store.replaceAll');
        store.replaceAll(row.data);
        refreshUI();
        console.log('[app.js] pullOnLogin: Complete');
      }
    } catch(error) {
      console.error('[app.js] pullOnLogin failed:', error);
      console.error('[app.js] Error name:', error.name);
      console.error('[app.js] Error message:', error.message);
      console.error('[app.js] Error stack:', error.stack);
      throw error;
    }
  };
  const sbAction=async(fn,label,afterFn)=>{
    try{
      console.log('[app.js] sbAction: Starting', label);
      await fn();
      persistSession();
      if(afterFn) {
        console.log('[app.js] sbAction: Running afterFn');
        await afterFn().catch((e)=>{
          console.error('[app.js] sbAction afterFn error:', e);
        });
      }
      renderSettings();
      toast(label);
      console.log('[app.js] sbAction: Complete', label);
    }catch(e){
      console.error('[app.js] sbAction failed:', e);
      console.error('[app.js] Error name:', e.name);
      console.error('[app.js] Error message:', e.message);
      console.error('[app.js] Error stack:', e.stack);
      toast(e.message||t('toast_error'));
    }
  };
  $('#sbSignIn')?.addEventListener('click',()=>{const em=$('#sbEmail')?.value.trim(),pw=$('#sbPass')?.value;if(!em||!pw)return;sbAction(()=>signIn(em,pw),lang==='ms'?'Log masuk berjaya':'Signed in',pullOnLogin);});
  $('#sbSignUp')?.addEventListener('click',()=>{const em=$('#sbEmail')?.value.trim(),pw=$('#sbPass')?.value;if(!em||!pw)return;sbAction(()=>signUp(em,pw),lang==='ms'?'Akaun dicipta':'Account created',async()=>{await pullOnLogin().catch(()=>{});sendVerificationEmail(em,window.location.origin).catch(()=>{});});});
  $('#signOutRow')?.addEventListener('click',()=>sbAction(signOut,lang==='ms'?'Log keluar':'Signed out'));
  $('#pushRow')?.addEventListener('click',async()=>{
    try{
      console.log('[app.js] Manual Push: Starting');
      const snapshot = store.snapshot();
      console.log('[app.js] Manual Push: Snapshot keys:', Object.keys(snapshot || {}));
      await pushSnapshot(snapshot);
      toast(lang==='ms'?'Data ditolak ke awan':'Pushed to cloud');
      console.log('[app.js] Manual Push: Complete');
    }catch(e){
      console.error('[app.js] Manual Push failed:', e);
      console.error('[app.js] Error name:', e.name);
      console.error('[app.js] Error message:', e.message);
      console.error('[app.js] Error stack:', e.stack);
      toast(e.message);
    }
  });
  $('#pullRow')?.addEventListener('click',async()=>{
    try{
      console.log('[app.js] Manual Pull: Starting');
      const row=await pullSnapshot();
      console.log('[app.js] Manual Pull: pullSnapshot returned', row ? 'data' : 'null');
      if(!row){
        toast(lang==='ms'?'Tiada data di awan.':'No cloud data found.');
        return;
      }
      console.log('[app.js] Manual Pull: Calling store.replaceAll');
      store.replaceAll(row.data);
      toast(lang==='ms'?'Data ditarik dari awan':'Pulled from cloud');
      refreshUI();
      console.log('[app.js] Manual Pull: Complete');
    }catch(e){
      console.error('[app.js] Manual Pull failed:', e);
      console.error('[app.js] Error name:', e.name);
      console.error('[app.js] Error message:', e.message);
      console.error('[app.js] Error stack:', e.stack);
      toast(e.message);
    }
  });
}

const VIEWS={capture:{render:()=>{},title:'nav_capture',icon:'capture'},today:{render:renderToday,title:'nav_today',icon:'today'},tasks:{render:renderTasks,title:'nav_tasks',icon:'tasks'},countdown:{render:renderCountdowns,title:'nav_countdown',icon:'countdown'},settings:{render:renderSettings,title:'nav_settings',icon:'settings'}};
function buildNav(){const keys=Object.keys(VIEWS);const side=$('#sideNav'),mob=$('#mobileNav');if(side)side.innerHTML=keys.map(k=>`<button data-view="${k}">${icon(VIEWS[k].icon)}<span>${t(VIEWS[k].title)}</span></button>`).join('');if(mob)mob.innerHTML=keys.map(k=>`<button data-view="${k}">${icon(VIEWS[k].icon,'ic-lg')}<span>${t(VIEWS[k].title)}</span></button>`).join('');}
function switchView(newView){view=newView;$$('.view').forEach(el=>el.classList.remove('active'));$$('.nav button,.mobilebar button').forEach(btn=>btn.classList.remove('active'));$(`#${newView}`)?.classList.add('active');$$(`[data-view="${newView}"]`).forEach(btn=>btn.classList.add('active'));$('#pageTitle').textContent=t(VIEWS[newView].title);VIEWS[newView].render();}
function applyTheme(theme){if(theme==='auto')document.documentElement.removeAttribute('data-theme');else document.documentElement.setAttribute('data-theme',theme);}
function refreshUI(){updateStaticText();switchView(view);}

function updateStaticText(){
  const set=(sel,prop,val)=>{const el=$(sel);if(el)el[prop]=val;};
  set('#pageTitle','textContent',t(VIEWS[view].title));
  set('#captureH1','innerHTML',`${t('capture_title')}<br><span class="accent">${t('capture_subtitle')}</span>`);
  set('#captureDesc','textContent',t('capture_desc'));set('#captureLabel','textContent',t('capture_label'));
  set('#input','placeholder',t('capture_placeholder'));set('#clear','innerHTML',`${icon('close')} ${t('capture_clear')}`);
  set('#understand','innerHTML',`${icon('sparkles')} ${t('capture_understand')}`);
  set('#todayH1','textContent',t('today_title'));set('#todayDesc','textContent',t('today_subtitle'));
  set('#tasksH1','textContent',t('tasks_title'));set('#countdownH1','textContent',t('countdown_title'));
  set('#countdownDesc','textContent',t('countdown_subtitle'));set('#settingsH1','textContent',t('settings_title'));
  const sl=$('#searchLabel');if(sl){sl.childNodes[0].nodeValue=t('tasks_search');const si=$('#search');if(si)si.placeholder=t('tasks_search_placeholder');}
  const fl=$('#filterLabel');if(fl)fl.childNodes[0].nodeValue=t('tasks_filter');
  const fs=$('#filter');if(fs){fs.options[0].textContent=t('tasks_filter_open');fs.options[1].textContent=t('tasks_filter_done');fs.options[2].textContent=t('tasks_filter_all');}
  const sb=$('#sampleBtns');if(sb){sb.innerHTML=Object.keys(SAMPLES).map(s=>`<button type="button" class="btn ghost sm sample-btn" data-sample="${s}">${t('sample_'+s)}</button>`).join('');$$('[data-sample]').forEach(btn=>{btn.onclick=()=>{const inp=$('#input');if(inp)inp.value=SAMPLES[btn.dataset.sample];};});}
  const pill=$('#statusPill');if(pill)pill.innerHTML=`${icon('check')} ${t('status_offline_ready')}`;
  buildNav();$$('[data-view]').forEach(btn=>{btn.onclick=()=>switchView(btn.dataset.view);});$$(`[data-view="${view}"]`).forEach(b=>b.classList.add('active'));
}

function init(){
  const savedLang=store.settings.language||'ms';setLanguage(savedLang);applyTheme(store.settings.theme||'auto');updateStaticText();
  $('#understand').onclick=()=>{const text=$('#input').value.trim();if(!text){toast(getCurrentLanguage()==='ms'?'Sila masukkan teks.':'Please enter some text.');return;}preview=understand(text);renderPreview();};
  $('#clear').onclick=()=>{$('#input').value='';preview=null;renderPreview();};
  $('#input').addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();$('#understand').click();}});
  $('#search')?.addEventListener('input',renderTasks);$('#filter')?.addEventListener('change',renderTasks);
  let _pushTimer=null;
  store.subscribe(()=>{
    if(view==='tasks')renderTasks();
    if(view==='today')renderToday();
    if(view==='countdown')renderCountdowns();
    if(getSession()){
      clearTimeout(_pushTimer);
      _pushTimer=setTimeout(()=>{
        console.log('[app.js] Auto-push: Starting (2s after change)');
        const snapshot = store.snapshot();
        console.log('[app.js] Auto-push: Snapshot keys:', Object.keys(snapshot || {}));
        pushSnapshot(snapshot).catch((e)=>{
          console.error('[app.js] Auto-push failed:', e);
          console.error('[app.js] Error name:', e.name);
          console.error('[app.js] Error message:', e.message);
          console.error('[app.js] Error stack:', e.stack);
        });
      },2000);
    }
  });
  window.addEventListener('nemu:autobackup',()=>{if(view==='settings')paintAutoBackup();});
  switchView('capture');
  if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
}

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
