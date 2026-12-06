import {api,taskAPI} from './api.mjs';
import {TaskSync} from './sync.mjs';
import {dateKey,monthDays,dayInfo,moveTask} from './model.mjs';
const $=s=>document.querySelector(s);
const icons={check:'<path d="m5 12 4 4L19 6"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',left:'<path d="m14 6-6 6 6 6"/>',right:'<path d="m10 6 6 6-6 6"/>',plus:'<path d="M12 5v14M5 12h14"/>',edit:'<path d="m15 4 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14z"/>',flower:'<path d="M12 7c-7-10-12 1-5 5-10 7 1 12 5 5 7 10 12-1 5-5 10-7-1-12-5-5Z"/><circle cx="12" cy="12" r="2"/>',leaf:'<path d="M19 3C4 2 2 10 6 16s15 3 13-13ZM4 21l11-13"/>',lock:'<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'};
const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]||icons.sun}</svg>`;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='daily-wins:v1';
let now=new Date(),today=dateKey(now),selected=today,year=now.getFullYear(),month=now.getMonth(),tasks=[];
let editId=null,movingId=null,adding=false,drafts={},saveTimer,toastTimer,undo=null,celebrate=false;
let signedIn=false,loadedRanges=[],loadSequence=0,sync=null,accountId=null;
const workspaces=new Map();
$('#brand-icon').innerHTML=icon('sun');$('#prev').innerHTML=icon('left');$('#next').innerHTML=icon('right');$('#privacy').innerHTML=icon('lock')+'记录仅属于你的账号 · 云端保存';

// 登录过期后仍保留草稿，但只有回到原账号才会继续发送待保存请求。
function selectAccount(nextId){
 if(accountId===nextId)return;
 clearTimeout(saveTimer);
 clearTimeout(toastTimer);
 $('#toast').classList.remove('visible');
 editId=movingId=undo=null;
 celebrate=false;
 accountId=nextId;
 let workspace=workspaces.get(nextId);
 if(nextId!==null&&!workspace){
  const queue=new TaskSync((action,payload)=>taskAPI(action,payload,nextId),()=>{
   if(signedIn&&sync===queue)updateSaveState();
  });
  workspace={queue,drafts:{},ranges:[]};
  workspaces.set(nextId,workspace);
 }
 sync=workspace?.queue??null;
 tasks=sync?.tasks??[];
 drafts=workspace?.drafts??{};
 loadedRanges=workspace?.ranges??[];
 now=new Date();
 today=selected=dateKey(now);
 year=now.getFullYear();
 month=now.getMonth();
 adding=!!drafts[selected];
}
function status(text,error=false){$('#save-state').textContent=text;$('#save-state').classList.toggle('error',error);$('#retry').hidden=!error;}
function updateSaveState(){
 if(sync.error){status(sync.error.message,true);if(sync.error.status===401)showLogin('请登录原账号继续保存，当前输入已保留。');}
 else if(sync.running||sync.dirty)status('正在保存…');else status('✓ 已保存到云端');
 $('#recover').hidden=sync.error?.status!==409;
}
function validateLocal(){return tasks.every(t=>t.name.trim()&&[...t.name].length<=200&&[...t.note].length<=4000);}
async function persist(){clearTimeout(saveTimer);saveTimer=null;if(!signedIn)return;if(!validateLocal()){status('名称须为 1–200 字，备注最多 4000 字；输入已保留',true);return;}sync.setTasks(tasks);await sync.flush();}
function save(){sync.setTasks(tasks);status('正在保存…');clearTimeout(saveTimer);saveTimer=setTimeout(persist,450);}
$('#retry').onclick=persist;
window.addEventListener('beforeunload',e=>{if([...workspaces.values()].some(workspace=>workspace.queue.dirty||Object.keys(workspace.drafts).length)){e.preventDefault();e.returnValue='';}});
function downloadJSON(content,name){const url=URL.createObjectURL(new Blob([content],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('#recover').onclick=()=>{downloadJSON(JSON.stringify({tasks,drafts,pending:sync.pending},null,2),'daily-wins-unsaved.json');location.reload();};
function showLegacyBackup(){
 const notice=$('#legacy-notice'),download=$('#download-legacy');
 notice.hidden=true;
 download.onclick=null;
 // 旧记录没有账号标签，只能由升级前的固定账号下载。
 if(accountId!==1)return;
 try{
  const legacy=localStorage.getItem(KEY);
  if(!legacy)return;
  notice.hidden=false;
  download.hidden=false;
  download.onclick=()=>{if(signedIn&&accountId===1)downloadJSON(legacy,'daily-wins-browser-backup.json');};
 }catch{
  notice.hidden=false;
  download.hidden=true;
  $('#legacy-message').textContent='浏览器旧记录目前无法读取，未修改任何旧记录。';
 }
}
function showLogin(message=''){
 ++loadSequence;
 signedIn=false;
 $('#login').hidden=false;
 $('#login-card').hidden=false;
 $('#register-card').hidden=true;
 $('#main').hidden=true;
 $('#logout').hidden=true;
 $('#login-feedback').hidden=true;
 $('#login-error').textContent=message;
 $('#register-entry').hidden=true;
 api('/v1/public/auth/registrationStatus').then(({enabled})=>{
  $('#register-entry').hidden=enabled!==true;
 }).catch(()=>{});
}

$('#open-register').onclick=()=>{
 if($('#login-submit').disabled)return;
 $('#register-form').reset();
 $('#register-error').textContent='';
 $('#register-username').value=$('#username').value;
 $('#login-card').hidden=true;
 $('#register-card').hidden=false;
 $('#register-username').focus();
};
$('#close-register').onclick=()=>{
 $('#register-form').reset();
 $('#register-card').hidden=true;
 $('#login-card').hidden=false;
 $('#open-register').focus();
};
$('#register-form').onsubmit=async event=>{
 event.preventDefault();
 const username=$('#register-username').value.trim();
 const password=$('#register-password').value;
 const errorText=$('#register-error');
 if(!username||[...username].length>64){
  errorText.textContent='用户名须为 1–64 字。';
  $('#register-username').focus();
  return;
 }
 if(password!==$('#register-confirm').value){
  errorText.textContent='两次输入的密码不一致。';
  $('#register-confirm').focus();
  return;
 }
 if([...password].length<6||new TextEncoder().encode(password).length>72){
  errorText.textContent='密码至少 6 个字符，且不超过 72 字节。';
  $('#register-password').focus();
  return;
 }
 const submit=$('#register-submit'),back=$('#close-register');
 submit.disabled=back.disabled=true;
 submit.textContent='注册中…';
 errorText.textContent='';
 try{
  const {account}=await api('/v1/public/auth/register',{username,password});
  $('#register-form').reset();
  $('#register-card').hidden=true;
  $('#login-card').hidden=false;
  $('#login-error').textContent='';
  $('#login-feedback').textContent='账号已创建，请登录。';
  $('#login-feedback').hidden=false;
  $('#username').value=account.username;
  $('#password').value='';
  $('#password').focus();
 }catch(error){
  errorText.textContent=error.message;
 }finally{
  submit.disabled=back.disabled=false;
  submit.textContent='注册';
 }
};

async function loadMonth(){
 const seq=++loadSequence,days=monthDays(year,month),from=dateKey(days[0]),to=dateKey(days.at(-1));
 $('#load-banner').hidden=false;$('#load-message').textContent='正在读取这个月的记录…';$('#reload-month').hidden=true;
 try{let merged=false;while(!merged){const revision=sync.revision;const result=await api('/v1/user/tasks/list?'+new URLSearchParams({from,to}),undefined,accountId);if(seq!==loadSequence||!signedIn)return;merged=sync.merge(result.items||[],from,to,revision);}tasks=sync.tasks;loadedRanges.push({from,to});$('#load-banner').hidden=true;render();}
 catch(error){if(seq!==loadSequence)return;$('#load-message').textContent=error.message;$('#reload-month').hidden=false;if(error.status===401)showLogin('请先登录，当前输入仍保留。');}
}
$('#reload-month').onclick=loadMonth;
async function enter(account){
 selectAccount(account.id);
 sync.error=null;
 signedIn=true;
 $('#login').hidden=true;
 $('#main').hidden=false;
 $('#logout').hidden=false;
 showLegacyBackup();
 render();
 const queue=sync;
 await loadMonth();
 if(!signedIn||queue!==sync)return;
 if(sync.dirty)await persist();else updateSaveState();
}
$('#login-form').onsubmit=async e=>{e.preventDefault();const button=$('#login-submit');button.disabled=true;$('#login-error').textContent='';$('#login-feedback').hidden=true;try{const {account}=await api('/v1/public/auth/login',{username:$('#username').value.trim(),password:$('#password').value});$('#password').value='';await enter(account);}catch(error){$('#login-error').textContent=error.message;}finally{button.disabled=false;}};
$('#logout').onclick=async()=>{
 const button=$('#logout'),main=$('#main'),id=accountId,queue=sync;
 button.disabled=true;
 main.inert=true;
 try{
  if(queue.dirty){
   await persist();
   if(!signedIn||sync!==queue)return;
   if(queue.dirty){toast('仍有未保存内容，请先重试保存或导出草稿。');return;}
  }
  if(Object.keys(drafts).length){toast('还有未添加的草稿，请先添加或取消后再退出。');return;}
  await api('/v1/user/auth/logout',{},id);
  workspaces.delete(id);
  selectAccount(null);
  showLogin();
 }catch(error){
  if(error.status===401)showLogin(error.message);else toast(error.message);
 }finally{
  button.disabled=false;
  main.inert=false;
 }
};
async function boot(){try{const {account}=await api('/v1/user/auth/me');await enter(account);}catch(error){showLogin(error.status===401?'':error.message);}}
function toast(text,canUndo=false){clearTimeout(toastTimer);$('#toast').innerHTML=`<span>${esc(text)}</span>${canUndo?'<button id="undo">撤销</button>':''}`;$('#toast').classList.add('visible');if(canUndo)$('#undo').onclick=()=>{if(undo){tasks.splice(Math.min(undo.index,tasks.length),0,undo.task);undo=null;save();render();}$('#toast').classList.remove('visible');};toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),5000);}
function renderCalendar(){
 $('#month-label').textContent=`${year} 年 ${month+1} 月`;
 $('#month-english').textContent=new Date(year,month).toLocaleString('en',{month:'long'}).toUpperCase();
 $('#calendar').innerHTML=monthDays(year,month).map(d=>{const key=dateKey(d),info=dayInfo(tasks,key);return `<button type="button" class="day ${d.getMonth()!==month?'outside':''} ${key===selected?'selected':''} ${key===today?'is-today':''}" data-date="${key}" aria-label="${key}，${info.items.length}项任务，完成${info.completed}项${info.achieved?'，目标达成':''}" aria-pressed="${key===selected}" ${key===today?'aria-current="date"':''}><span class="day-top"><span class="day-number">${d.getDate()}</span>${key===today?'<span class="today-tag">今天</span>':''}${info.achieved?`<span class="win-icon" title="已完成至少 3 项，目标达成">${icon('flower')}</span>`:''}</span>${info.items.slice(0,3).map(t=>`<span class="mini-task ${t.done?'done':''}" title="${esc(t.name)}"><span class="mini-check">${t.done?'✓':''}</span><span>${esc(t.name)}</span></span>`).join('')}${info.extra?`<span class="more">还有 ${info.extra} 项</span>`:''}</button>`;}).join('');
}
function progress(){const info=dayInfo(tasks,selected);return `<div class="progress-card ${info.achieved?'achieved':''} ${celebrate?'celebrate':''}"><div class="progress-head"><strong>${info.achieved?'小小目标，达成了！':'收集今天的小胜利'}</strong><span><b>${info.completed}</b> / 3</span></div><div class="progress-track" aria-label="已完成 ${info.completed} 项，每日目标 3 项">${[1,2,3].map(i=>`<i class="${info.completed>=i?'filled':''}"></i>`).join('')}</div><p>${info.achieved?'每一份努力，都在让日子闪闪发光。':info.completed?`再完成 ${3-info.completed} 件小事，就能点亮这一天。`:'从一件小事开始，慢慢积攒就好。'}</p></div>`;}
function editor(t){return `<div class="editor"><label class="field">任务名称 <input data-edit="name" data-id="${t.id}" value="${esc(t.name)}" aria-label="编辑任务名称" maxlength="200" required></label><label class="field">备注（可选）<textarea data-edit="note" data-id="${t.id}" aria-label="编辑备注" maxlength="4000">${esc(t.note)}</textarea></label><div class="editor-actions"><button class="small-button" data-action="close-edit">收起</button>${!t.done?`<button class="small-button" data-action="move" data-id="${t.id}">移到其他日期</button>`:''}<button class="small-button danger" data-action="delete" data-id="${t.id}">删除</button></div>${movingId===t.id?`<form class="move-row" data-id="${t.id}"><label for="move-date">选择目标日期</label><div class="move-controls"><input id="move-date" type="date" required min="0001-01-01" max="9999-12-31" value="${selected}"><button class="small-button" type="submit">移动</button></div><div class="form-error" role="alert"></div></form>`:''}</div>`;}
function newForm(){const draft=drafts[selected]||{name:'',note:'',done:false};return `<form id="new-form" class="new-form"><h3>记下一件小事</h3><label class="field">任务名称 <input id="new-name" name="name" maxlength="200" placeholder="想做的，或已经做到的…" value="${esc(draft.name)}" required></label><label class="field">备注（可选）<textarea id="new-note" name="note" maxlength="4000" placeholder="留下一点细节或感受">${esc(draft.note)}</textarea></label><label class="check-label"><input id="new-done" type="checkbox" ${draft.done?'checked':''}>这件事已经完成了</label><div class="form-error" role="alert"></div><div class="form-actions"><button type="button" class="small-button" data-action="cancel-add">取消</button><button type="submit" class="primary">添加记录</button></div></form>`;}
function renderDetail(){const d=new Date(selected+'T12:00:00'),info=dayInfo(tasks,selected);$('#detail').innerHTML=`<div class="detail-header"><h2>${d.getMonth()+1} 月 ${d.getDate()} 日</h2><span class="date-tag">${selected===today?'今天':selected<today?'回顾这一天':'未来的小计划'}</span></div><div class="date-subtitle">${d.toLocaleDateString('zh-CN',{weekday:'long'})} <span>· ${d.getFullYear()} 年</span></div><div id="progress">${progress()}</div><div class="task-section-label"><span>这一天的小事</span><span id="task-count">${info.items.length} 项记录</span></div><div id="task-list">${info.items.map(t=>`<article class="task ${t.done?'completed':''}" data-task="${t.id}"><div class="task-main"><button class="check-button" data-action="toggle" data-id="${t.id}" role="checkbox" aria-checked="${t.done}" aria-label="${t.done?'取消完成':'完成'}：${esc(t.name)}">${t.done?icon('check'):''}</button><div class="task-copy"><div class="task-title">${esc(t.name)}</div>${t.note?`<div class="task-note">${esc(t.note)}</div>`:''}</div><button class="edit-button" data-action="edit" data-id="${t.id}" aria-label="编辑：${esc(t.name)}" aria-expanded="${editId===t.id}">${icon('edit')}</button></div>${editId===t.id?editor(t):''}</article>`).join('')||`<div class="empty">${icon('leaf')}<strong>这一天，留一点期待</strong><p>记下一个小计划，或一件已经做好的事。</p></div>`}</div>${adding?newForm():`<button class="add-button" data-action="add">${icon('plus')} 添加一件小事</button><button class="done-entry" data-action="add-done">已经做完了？直接记录完成的事 ${icon('right')}</button>`}`;celebrate=false;}
function render(){renderCalendar();renderDetail();$('#detail').inert=!loadedRanges.some(r=>selected>=r.from&&selected<=r.to);}
function select(key){selected=key;editId=null;movingId=null;adding=!!drafts[key];render();}
$('#calendar').onclick=e=>{const day=e.target.closest('[data-date]');if(day)select(day.dataset.date);};
$('#calendar').onkeydown=e=>{const cell=e.target.closest('[data-date]');if(!cell)return;const shifts={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};if(!(e.key in shifts))return;e.preventDefault();const d=new Date(cell.dataset.date+'T12:00:00');d.setDate(d.getDate()+shifts[e.key]);year=d.getFullYear();month=d.getMonth();select(dateKey(d));loadMonth();document.querySelector(`[data-date="${selected}"]`).focus();};
function changeMonth(delta){const d=new Date(year,month+delta,1);year=d.getFullYear();month=d.getMonth();renderCalendar();loadMonth();}
$('#prev').onclick=()=>changeMonth(-1);$('#next').onclick=()=>changeMonth(1);$('#today').onclick=()=>{now=new Date();today=dateKey(now);year=now.getFullYear();month=now.getMonth();select(today);loadMonth();};
$('#detail').onclick=e=>{const button=e.target.closest('[data-action]');if(!button)return;const {action,id}=button.dataset;const t=tasks.find(t=>t.id===id);const before=dayInfo(tasks,selected).achieved;
 if(action==='toggle'){t.done=!t.done;if(t.done)movingId=null;celebrate=!before&&dayInfo(tasks,selected).achieved;if(celebrate)toast('今天的 3 件小事，达成！给自己一点掌声。');save();render();document.querySelector(`[data-action="toggle"][data-id="${id}"]`)?.focus();}
 if(action==='edit'){editId=editId===id?null:id;movingId=null;renderDetail();if(editId)$('#detail input[data-edit="name"]').focus();}
 if(action==='close-edit'){const lastId=editId;editId=null;movingId=null;renderDetail();document.querySelector(`[data-action="edit"][data-id="${lastId}"]`)?.focus();}
 if(action==='delete'){undo={task:{...t},index:tasks.indexOf(t)};tasks=tasks.filter(item=>item.id!==id);editId=null;movingId=null;save();render();toast('已从面板移除，正在保存',true);$('.add-button')?.focus();}
 if(action==='move'){movingId=id;renderDetail();$('#move-date').focus();}
 if(action==='add'||action==='add-done'){adding=true;drafts[selected]??={name:'',note:'',done:action==='add-done'};renderDetail();$('#new-name').focus();}
 if(action==='cancel-add'){adding=false;delete drafts[selected];renderDetail();$('.add-button').focus();}
};
$('#detail').oninput=e=>{const el=e.target;if(el.dataset.edit){const t=tasks.find(t=>t.id===el.dataset.id);t[el.dataset.edit]=el.value;if(el.dataset.edit==='name')el.setCustomValidity(el.value.trim()?'':'任务名称不能为空');const article=el.closest('.task');article.querySelector('.task-title').textContent=t.name;let note=article.querySelector('.task-note');if(!note){note=document.createElement('div');note.className='task-note';article.querySelector('.task-copy').append(note);}note.textContent=t.note;article.querySelector('.check-button').setAttribute('aria-label',`${t.done?'取消完成':'完成'}：${t.name}`);save();renderCalendar();}else if(el.closest('#new-form')){drafts[selected]={name:$('#new-name').value,note:$('#new-note').value,done:$('#new-done').checked};}};
$('#detail').onsubmit=e=>{e.preventDefault();if(e.target.id==='new-form'){const name=$('#new-name').value.trim();if(!name){e.target.querySelector('.form-error').textContent='给这件小事起个名字吧。';$('#new-name').focus();return;}const before=dayInfo(tasks,selected).achieved;tasks.push({id:crypto.randomUUID(),date:selected,name,note:$('#new-note').value,done:$('#new-done').checked});delete drafts[selected];adding=false;celebrate=!before&&dayInfo(tasks,selected).achieved;save();render();toast(celebrate?'目标达成，今天也有好好行动！':'正在保存这件小事…');$('.add-button').focus();}else if(e.target.classList.contains('move-row')){const target=$('#move-date').value;if(target===selected){e.target.querySelector('.form-error').textContent='请选择另一个日期。';return;}try{moveTask(tasks,e.target.dataset.id,target);movingId=null;editId=null;save();render();toast(`正在保存移动到 ${target} 的记录…`);}catch(error){e.target.querySelector('.form-error').textContent=error.message;}}};
boot();
