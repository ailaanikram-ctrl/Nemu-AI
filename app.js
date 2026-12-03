'use strict';
/* Nemu 3 — Tell it once. Start when it matters. Offline-first, no build step.
   AI_URL is optional: point it at your own server function that returns {task,taskBrief,due,taskLink}. Empty = offline reader. */
const AI_URL='',AI_KEY='';
/* Background reminders: fill these three after you set up Supabase (see README). */
const SB_URL='',SB_KEY='',VAPID='';
const K='nemu-v3',$=s=>document.querySelector(s),today=()=>new Date().toLocaleDateString('en-CA');
let S={};try{S=JSON.parse(localStorage.getItem(K))||{}}catch(e){}
S=Object.assign({tasks:[],name:'',energy:'Medium',theme:'auto',events:[],remTime:'09:00',push:false,day:today(),water:0,meals:[],move:0},S);
if(S.day!==today())Object.assign(S,{day:today(),water:0,meals:[],move:0});
const save=()=>{try{localStorage.setItem(K,JSON.stringify(S))}catch(e){}syncRem()};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let tab='today',draft='',P=null,F=null,iv=null,busy=false;
const toast=m=>{const t=$('#toast');t.textContent=m;t.style.display='block';clearTimeout(toast.h);toast.h=setTimeout(()=>t.style.display='none',2600)};

/* ---- offline reader: never invents a date, time or link ---- */
const FULL=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
function one(x,l){
  const n=new Date();let base=null,tm=false,d=null;
  const m=x.match(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/i);
  if(/\btomorrow\b/i.test(x)){base=new Date(n);base.setDate(n.getDate()+1)}
  else if(/\b(today|tonight)\b/i.test(x))base=new Date(n);
  else{const i=FULL.findIndex(f=>new RegExp('\\b('+f+'|'+f.slice(0,3)+')\\b','i').test(x));if(i>=0){base=new Date(n);base.setDate(n.getDate()+((i-n.getDay()+7)%7||7))}}
  let rec=null;if(/\bevery\s+(day|morning|night|evening)\b|\bdaily\b/i.test(x))rec=1;else if(/\bevery\s+(sun|mon|tue|wed|thu|fri|sat)|\bweekly\b|\bevery week\b/i.test(x))rec=7;
  if(rec&&!base)base=new Date(n);
  if(base){base.setHours(0,0,0,0);if(m){base.setHours(+m[1]%12+(/pm/i.test(m[3])?12:0),+(m[2]||0));tm=true}d=base.getTime()}
  const s=x.split(/(?<=[.!?])\s+/);
  return{t:(s[0]||'Open link').replace(/[.!?]$/,'').slice(0,120),b:s.slice(1).join(' ').slice(0,240)||null,l,d,tm,rec}
}
function parse(x){
  x=x.trim();const l=(x.match(/https?:\/\/\S+/)||[])[0]||null;if(l)x=x.replace(l,'').trim();
  const parts=x.split(/,|;|\band\b/i).map(s=>s.trim()).filter(s=>s.length>2);
  return{all:[one(x,l)],split:parts.length>=3&&!/[.!?]\s/.test(x)?parts.map(p=>one(p,null)):null,mode:'one'}
}
async function interpret(x){
  if(AI_URL){try{const r=await fetch(AI_URL,{method:'POST',headers:{'Content-Type':'application/json',...(AI_KEY?{apikey:AI_KEY,Authorization:'Bearer '+AI_KEY}:{})},body:JSON.stringify({text:x})});
    if(r.ok){const j=await r.json();if(j&&typeof j.task==='string'&&j.task.trim()){const p=parse(x);
      p.all=[{t:j.task.slice(0,120),b:j.taskBrief?String(j.taskBrief).slice(0,240):null,l:/^https?:\/\//.test(j.taskLink||'')?j.taskLink:p.all[0].l,d:j.due&&!isNaN(Date.parse(j.due))?Date.parse(j.due):null,tm:!!j.due,rec:p.all[0].rec}];return p}}}catch(e){}
    toast('AI is unavailable. Used the offline reader.')}
  return parse(x)
}
const fmt=t=>(t.d?fmt0(t):'')+(t.rec?' ↻ repeats':'');const fmt0=t=>t.d?new Date(t.d).toLocaleString('en-MY',t.tm?{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}:{weekday:'short',day:'numeric',month:'short'}):'';
const open=()=>S.tasks.filter(t=>!t.done).sort((a,b)=>(a.d??1e15)-(b.d??1e15)||a.id-b.id);
const add=i=>S.tasks.push({id:Date.now()+Math.random(),t:i.t,b:i.b||null,l:i.l||null,d:i.d||null,tm:!!i.tm,rec:i.rec||null,done:false});
const hello=()=>{const h=new Date().getHours();return(h<12?'Selamat pagi':h<15?'Selamat tengah hari':h<19?'Selamat petang':'Selamat malam')+(S.name?', '+esc(S.name):'')};
const link=t=>t.l?`<p><a href="${esc(t.l)}" target="_blank" rel="noopener">Open link ↗</a></p>`:'';

/* ---- views ---- */
function composer(){return `<div class="card"><div class="cw"><textarea id="c" rows="1" placeholder="Tell Nemu once. e.g. Pay bills Friday 5pm">${esc(draft)}</textarea><button class="send" data-a="send" aria-label="Preview task">↑</button></div></div>`}
function preview(){
  if(!P)return'';const sp=P.mode==='split'&&P.split,L=sp?P.split:P.all;
  return `<div class="card"><p class="mute sm">Check before it is saved</p>`+L.map((t,i)=>`<p><b>${esc(t.t)}</b>${t.d?`<br><span class="mute sm">${fmt(t)}</span>`:''}${t.b?`<br><span class="mute sm">${esc(t.b)}</span>`:''}${t.l?'<br><span class="mute sm">Link found</span>':''}${clash(t)?'<br><span class="sm"><b>Clashes with '+esc(clash(t).t)+'</b></span>':''}</p>`).join('')+
  `<div class="row"><button class="btn p" data-a="create">${sp?'Create '+L.length+' tasks':'Create task'}</button>`+(P.split?`<button class="btn" data-a="mode">${sp?'Keep as one':'Split into '+P.split.length}</button>`:'')+`<button class="btn g" data-a="cancel">Cancel</button></div></div>`}
function nowCard(){
  const o=open(),t=o[0];
  if(!t)return `<div class="card"><h1>Nothing is waiting.</h1><p class="mute">Type one thing above. Nemu will hold it until it matters.</p></div>`;
  return `<div class="now"><p class="mute sm">Now</p><h1>${esc(t.t)}</h1>${t.d?`<p>${fmt(t)}</p>`:''}${t.b?`<p class="mute">${esc(t.b)}</p>`:''}${t.small?`<p><b>First step:</b> open it and look at it for 2 minutes. That counts.</p>`:''}${S.energy==='Low'&&!t.small?`<p class="mute sm">Low energy today. Try the smaller version.</p>`:''}${link(t)}
  <div class="row"><button class="btn p" data-a="focus" data-i="${t.id}">Start</button><button class="btn" data-a="small" data-i="${t.id}">Make it smaller</button><button class="btn" data-a="done" data-i="${t.id}">Done</button><button class="btn g" data-a="later" data-i="${t.id}">Later</button></div></div>`}
function strip(){return `<div class="strip"><button data-a="go" data-i="well"><b>${S.water}/8</b><span class="mute sm">glasses of water</span></button><button data-a="go" data-i="well"><b>${S.meals.length}/4</b><span class="mute sm">meals logged</span></button><button data-a="go" data-i="well"><b>${S.move}</b><span class="mute sm">minutes moving</span></button></div>`}
function vToday(){const o=open().slice(1,4);
  return `<h1>${hello()}</h1><p class="mute">How is your energy?</p><div class="chips">${['Low','Medium','High'].map(e=>`<button aria-pressed="${S.energy===e}" data-a="energy" data-i="${e}">${e}</button>`).join('')}</div>${composer()}${preview()}${nowCard()}`+
  (o.length?`<h2>Next</h2>`+o.map(t=>`<div class="card tr"><div><b>${esc(t.t)}</b><span class="mute sm">${fmt(t)}</span></div></div>`).join(''):'')+`${agenda()}<h2>Today's body check</h2>${strip()}`}
function vTasks(){const o=open(),d=S.tasks.filter(t=>t.done&&!t.deleted);
  return `<h1>Tasks</h1>`+(o.length?o.map(t=>`<div class="card tr"><div><b>${esc(t.t)}</b><span class="mute sm">${fmt(t)}${t.b?' · '+esc(t.b):''}</span>${link(t)}</div><div class="row" style="margin:0"><button class="btn" data-a="done" data-i="${t.id}">Done</button><button class="btn g" data-a="del" data-i="${t.id}">Delete</button></div></div>`).join(''):`<p class="mute">No open tasks. Add one from Today.</p>`)+
  (d.length?`<h2>Done (${d.length})</h2>`+d.slice(-8).reverse().map(t=>`<p class="mute">✓ ${esc(t.t)}</p>`).join('')+`<button class="btn g" data-a="clear">Clear done</button>`:'')}
function vWell(){
  return `<h1>Wellbeing</h1><p class="mute">Simple counts. No streaks, no guilt. Resets each morning.</p>
  <div class="card"><b>Water</b><div class="drops">${Array.from({length:8},(_,i)=>`<i class="${i<S.water?'on':''}"></i>`).join('')}</div><div class="row"><button class="btn p" data-a="water" data-i="1">+ A glass</button><button class="btn" data-a="water" data-i="-1">Undo</button></div></div>
  <div class="card"><b>Meals today</b><div class="chips">${['Breakfast','Lunch','Dinner','Snack'].map(m=>`<button aria-pressed="${S.meals.includes(m)}" data-a="meal" data-i="${m}">${m}</button>`).join('')}</div><p class="mute sm">Nemu does not count calories yet. It only notes that you ate.</p></div>
  <div class="card"><b>Movement</b><p class="big">${S.move}<span class="mute sm"> min</span></p><div class="row"><button class="btn p" data-a="move" data-i="5">+ 5 min</button><button class="btn" data-a="move" data-i="10">+ 10 min</button><button class="btn g" data-a="move" data-i="-5">Undo</button></div></div>
  <div class="card"><b>Plan a meal</b><p class="mute sm">Turns into a normal Nemu task.</p><input type="text" id="dish" placeholder="e.g. Nasi lemak for dinner"><div class="row"><button class="btn p" data-a="dish">Make it a task</button></div></div>`}
function vYou(){
  return `<h1>You</h1><div class="card"><b>Your name</b><input type="text" id="nm" value="${esc(S.name)}" placeholder="Optional"><div class="row"><button class="btn p" data-a="name">Save name</button></div></div>
  <div class="card"><b>Theme</b><div class="chips">${['auto','light','dark'].map(x=>`<button aria-pressed="${S.theme===x}" data-a="theme" data-i="${x}">${x}</button>`).join('')}</div></div>
  <div class="card"><b>Calendar</b><p class="mute sm">Import an .ics file from Google, Outlook or Apple Calendar. Nemu only reads it and warns about clashes. Repeating events show only their first date.</p><input type="file" id="ics" accept=".ics,text/calendar"><p class="mute sm">${S.events.length} events saved</p>${S.events.length?'<button class="btn g" data-a="clrcal">Clear calendar</button>':''}</div>
  <div class="card"><b>Reminders when the app is closed</b><p class="mute sm">${S.push?'On for this device.':'Off.'} Tasks with a date but no time remind you at:</p><input type="time" id="rt" value="${S.remTime}"><div class="row"><button class="btn p" data-a="push">${S.push?'Turn on again':'Turn on reminders'}</button></div><p class="mute sm">On iPhone, add Nemu to the Home Screen first.</p></div>
  <div class="card"><b>Your data</b><p class="mute sm">Everything stays on this device. Nothing is sent anywhere unless you set an AI server.</p><div class="row"><button class="btn" data-a="export">Download a copy</button></div></div>`}
function nav(){const T=[['today','Today'],['tasks','Tasks'],['plus','+'],['well','Wellbeing'],['you','You']];
  $('#nav').innerHTML=T.map(([k,l])=>k==='plus'?`<button class="plus" data-a="plus" aria-label="New task">+</button>`:`<button data-a="go" data-i="${k}" ${tab===k?'aria-current="page"':''}>${l}</button>`).join('')}
function render(){document.documentElement.dataset.theme=S.theme==='auto'?'':S.theme;
  $('#view').innerHTML={today:vToday,tasks:vTasks,well:vWell,you:vYou}[tab]();nav()}

/* ---- focus: a 2-minute "just start" ---- */
function fshow(){const t=S.tasks.find(x=>x.id===F.id);if(!t)return;
  $('#sheet').innerHTML=`<div><h1>${esc(t.t)}</h1>${link(t)}<p class="mute">Two minutes. Just begin.</p><div class="bar"><i id="fb" style="width:${(120-F.left)/1.2}%"></i></div><p class="big" id="ft">${Math.floor(F.left/60)}:${String(F.left%60).padStart(2,'0')}</p>
  <div class="row"><button class="btn p" data-a="fgo">${F.run?'Pause':'Start'}</button><button class="btn" data-a="fdone">I'm done</button><button class="btn g" data-a="fx">Close</button></div></div>`;$('#sheet').className='on'}
function tick(){F.left--;if(F.left<=0){F.left=0;F.run=false;clearInterval(iv);toast('Two minutes done. Keep going or stop. Both are fine.');fshow();return}
  $('#ft').textContent=Math.floor(F.left/60)+':'+String(F.left%60).padStart(2,'0');$('#fb').style.width=(120-F.left)/1.2+'%'}
const fclose=()=>{clearInterval(iv);F=null;$('#sheet').className=''};

/* ---- calendar (.ics) ---- */
const clash=t=>t.tm&&S.events.find(e=>e.tm&&t.d>=e.s&&t.d<e.e);
const agenda=()=>{const a=new Date();a.setHours(0,0,0,0);const s=a.getTime(),L=S.events.filter(v=>v.e>s&&v.s<s+864e5).sort((x,y)=>x.s-y.s);
  return L.length?`<h2>Calendar today</h2>`+L.map(v=>`<div class="card tr"><div><b>${esc(v.t)}</b><span class="mute sm">${v.tm?new Date(v.s).toLocaleTimeString('en-MY',{hour:'numeric',minute:'2-digit'}):'All day'}</span></div></div>`).join(''):''};
function ics(txt){const out=[];txt.replace(/\r?\n[ \t]/g,'').split(/BEGIN:VEVENT/).slice(1).forEach(b=>{b=b.split('END:VEVENT')[0];
  const g=k=>{const m=b.match(new RegExp('^'+k+'[^:\\n]*:(.*)$','mi'));return m?m[1].trim().replace(/\\,/g,',').replace(/\\n/gi,' '):''};
  const pt=k=>{const m=b.match(new RegExp('^'+k+'[^:\\n]*:(\\d{4})(\\d\\d)(\\d\\d)(?:T(\\d\\d)(\\d\\d)(\\d\\d)?(Z)?)?','mi'));if(!m)return null;const[,y,mo,d,h,mi,,z]=m;
    if(h===undefined)return{ts:new Date(+y,mo-1,+d).getTime(),tm:false};
    return{ts:z?Date.UTC(+y,mo-1,+d,+h,+mi):new Date(+y,mo-1,+d,+h,+mi).getTime(),tm:true}};
  const s=pt('DTSTART'),e=pt('DTEND');if(!s)return;
  out.push({id:g('UID')||String(s.ts),t:(g('SUMMARY')||'Event').slice(0,80),s:s.ts,e:e?e.ts:s.ts+(s.tm?36e5:864e5),tm:s.tm,rr:/^RRULE/m.test(b)})});return out}
async function importIcs(f){const L=ics(await f.text()),keep=L.filter(v=>v.e>Date.now()-864e5).slice(0,500),ids=new Set(keep.map(v=>v.id));
  S.events=[...S.events.filter(v=>!ids.has(v.id)),...keep];save();render();toast(keep.length?keep.length+' events imported':'No events found in that file')}

/* ---- reminders when closed: Supabase anonymous user + Web Push ---- */
const sbOn=()=>!!(SB_URL&&SB_KEY);
async function auth(){let a=JSON.parse(localStorage.getItem(K+'-auth')||'null');const now=Date.now()/1000;if(a&&a.exp>now+60)return a;
  const tries=[...(a?[['/auth/v1/token?grant_type=refresh_token',{refresh_token:a.rt}]]:[]),['/auth/v1/signup',{}]];
  for(const[u,b]of tries){const r=await fetch(SB_URL+u,{method:'POST',headers:{apikey:SB_KEY,'Content-Type':'application/json'},body:JSON.stringify(b)});
    if(r.ok){const j=await r.json();a={tok:j.access_token,uid:j.user.id,exp:j.expires_at,rt:j.refresh_token};localStorage.setItem(K+'-auth',JSON.stringify(a));return a}}
  throw new Error('sign-in failed (turn on Anonymous sign-ins in Supabase)')}
async function db(path,mk){const a=await auth(),r=await fetch(SB_URL+'/rest/v1/'+path,{method:'POST',headers:{apikey:SB_KEY,Authorization:'Bearer '+a.tok,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(mk(a.uid))});
  if(!r.ok)throw new Error('database '+r.status)}
let st=null;
function syncRem(){clearTimeout(st);if(!S.push||!sbOn())return;st=setTimeout(async()=>{try{
  const rows=S.tasks.filter(t=>t.d).slice(-300).map(t=>{let at=t.d;if(!t.tm){const[h,m]=S.remTime.split(':'),d=new Date(t.d);d.setHours(+h,+m,0,0);at=d.getTime()}
    return{client_id:String(t.id),title:t.t,link:t.l,remind_at:new Date(at).toISOString(),done:!!t.done}});
  if(rows.length)await db('reminders',u=>rows.map(r=>({...r,user_id:u})))}catch(e){}},1500)}
const u8=b=>{const r=atob((b+'='.repeat((4-b.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(r,c=>c.charCodeAt(0))};
async function enablePush(){
  if(!sbOn()||!VAPID)return toast('Fill SB_URL, SB_KEY and VAPID in app.js first');
  if(!('serviceWorker' in navigator&&'PushManager' in window))return toast('This browser cannot do background reminders. On iPhone, add Nemu to the Home Screen first.');
  if(await Notification.requestPermission()!=='granted')return toast('Notifications are blocked. Allow them in browser settings.');
  try{const reg=await navigator.serviceWorker.ready,sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:u8(VAPID)});
    await db('push_subscriptions',uid=>({endpoint:sub.endpoint,user_id:uid,sub:sub.toJSON()}));S.push=true;save();render();toast('Background reminders are on')}catch(e){toast('Could not turn on reminders: '+e.message)}}

/* ---- actions ---- */
const finish=id=>{const t=S.tasks.find(x=>x.id==id);if(t){t.done=true;if(t.rec){const d=new Date(t.d||Date.now());do d.setDate(d.getDate()+t.rec);while(d<=new Date());add({...t,d:d.getTime()})}toast('Done. Nice.')}};
const A={
  go:i=>{tab=i;render()},plus:()=>{tab='today';render();$('#c').focus()},
  energy:i=>{S.energy=i;save();render()},
  async send(){if(busy||!draft.trim())return;busy=true;P=await interpret(draft);busy=false;render()},
  create(){(P.mode==='split'&&P.split?P.split:P.all).forEach(add);P=null;draft='';save();render();toast('Saved')},
  mode(){P.mode=P.mode==='split'?'one':'split';render()},cancel(){P=null;render()},
  done:i=>{finish(i);save();render()},del:i=>{const t=S.tasks.find(x=>x.id==i);if(t){t.done=true;t.deleted=true}save();render()},clear(){S.tasks=S.tasks.filter(t=>!t.done);save();render()},
  small:i=>{const t=S.tasks.find(x=>x.id==i);t.small=true;save();render()},
  later:i=>{const t=S.tasks.find(x=>x.id==i),d=new Date();d.setDate(d.getDate()+1);d.setHours(0,0,0,0);t.d=d.getTime();t.tm=false;save();render();toast('Moved to tomorrow')},
  focus:i=>{F={id:+i,left:120,run:false};fshow()},
  fgo(){F.run=!F.run;clearInterval(iv);if(F.run)iv=setInterval(tick,1000);fshow()},
  fdone(){finish(F.id);fclose();save();render()},fx:fclose,
  water:i=>{S.water=Math.max(0,Math.min(8,S.water+ +i));save();render()},
  meal:i=>{S.meals=S.meals.includes(i)?S.meals.filter(m=>m!==i):[...S.meals,i];save();render()},
  move:i=>{S.move=Math.max(0,S.move+ +i);save();render()},
  dish(){const v=$('#dish').value.trim();if(!v)return;add({t:v.slice(0,120),b:'Meal plan from Wellbeing'});save();tab='tasks';render();toast('Added to Tasks')},
  push:enablePush,clrcal(){S.events=[];save();render()},name(){S.name=$('#nm').value.trim().slice(0,40);save();toast('Saved')},theme:i=>{S.theme=i;save();render()},
  export(){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(S,null,1)],{type:'application/json'}));a.download='nemu-data.json';a.click()}
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(b&&A[b.dataset.a])A[b.dataset.a](b.dataset.i)});
document.addEventListener('input',e=>{if(e.target.id==='c')draft=e.target.value});
document.addEventListener('change',e=>{if(e.target.id==='ics'&&e.target.files[0])importIcs(e.target.files[0]);if(e.target.id==='rt'){S.remTime=e.target.value||'09:00';save()}});
document.addEventListener('keydown',e=>{if(e.target.id==='c'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();A.send()}});
render();
if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
